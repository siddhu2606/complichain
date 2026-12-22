// In-browser stand-in for the Team A backend (Node + Express + PostgreSQL).
// Same function names and response shapes as httpApi.js, so pages never know
// which one they are talking to. State is kept in localStorage.
//
// Not included on purpose: live blockchain transactions. The backend handles those.
// blockchainStatus is stored and displayed, but nothing here registers or
// compares anything on a ledger — new uploads stay NOT_SUBMITTED.

import { buildSeed, DEMO_PASSWORD, reminderSchedule, sampleBytes } from './seed.js';
import { MAX_UPLOAD_BYTES, ALLOWED_TYPES_LABEL, sha256Hex, sniffFileType } from './hash.js';
import { can, daysUntil, expiryState, isAuditReady, toDateOnly, APPROVAL_STATUS, BLOCKCHAIN_STATUS, EXPIRY_STATE } from './status.js';

const STORE_KEY = 'complichain.mock.v1';
const TOKEN_KEY = 'complichain.token';
const PENDING_SLA_DAYS = 5;

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let state = null;
let loading = null;
const sessionFiles = new Map(); // versionId -> Blob, for files uploaded in this tab

const uuid = () => crypto.randomUUID();
const wait = (ms = 140) => new Promise((r) => setTimeout(r, ms));

function persist() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: keep working from memory */
  }
}

async function load() {
  if (state) return state;
  if (!loading) {
    loading = (async () => {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) state = JSON.parse(raw);
      } catch {
        state = null;
      }
      if (!state) state = await buildSeed();
      runReminderJob();
      persist();
      return state;
    })();
  }
  return loading;
}

// Stands in for the scheduled backend job. Idempotent: a reminder is sent once.
function runReminderJob() {
  const now = Date.now();
  state.notifications.forEach((n) => {
    if (n.status === 'SCHEDULED' && new Date(n.scheduledAt).getTime() <= now) {
      n.status = 'SENT';
      n.sentAt = new Date().toISOString();
      const v = state.versions.find((x) => x.documentId === n.documentId && x.versionNumber === n.versionNumber);
      audit(null, 'REMINDER_SENT', n.documentId, { offsetDays: n.offsetDays, expiryDate: v ? v.expiryDate : null });
    }
  });
}

function audit(actorId, action, documentId, details = {}, correlationId = uuid()) {
  state.auditEvents.push({
    id: uuid(),
    actorId,
    action,
    documentId,
    timestamp: new Date().toISOString(),
    correlationId,
    details,
  });
}

function currentUser() {
  let token = null;
  try {
    token = sessionStorage.getItem(TOKEN_KEY);
  } catch {
    token = null;
  }
  const id = token && token.startsWith('mock.') ? token.slice(5) : null;
  const user = id && state.users.find((u) => u.id === id && u.isActive);
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Your session has ended. Please sign in again.');
  return user;
}

function requireRole(user, action, message) {
  if (!can(user, action)) throw new ApiError(403, 'FORBIDDEN', message);
}

function publicUser(u) {
  const dept = state.departments.find((d) => d.id === u.departmentId);
  return { id: u.id, name: u.name, email: u.email, role: u.role, departmentId: u.departmentId, departmentName: dept ? dept.name : '' };
}

function visibleDocs(user) {
  return can(user, 'viewAllDepartments') ? state.documents : state.documents.filter((d) => d.departmentId === user.departmentId);
}

function getDocOr404(user, id) {
  const doc = visibleDocs(user).find((d) => d.id === id);
  if (!doc) throw new ApiError(404, 'NOT_FOUND', 'Document not found, or you do not have access to it.');
  return doc;
}

function view(doc) {
  const dept = state.departments.find((d) => d.id === doc.departmentId);
  const up = state.users.find((u) => u.id === doc.uploadedBy);
  return {
    ...doc,
    departmentName: dept ? dept.name : '',
    uploadedByName: up ? up.name : 'Unknown',
    expiryState: expiryState(doc.expiryDate),
    daysToExpiry: daysUntil(doc.expiryDate),
  };
}

function nameOf(userId) {
  if (!userId) return 'System';
  const u = state.users.find((x) => x.id === userId);
  return u ? u.name : 'Unknown user';
}

function eventView(e) {
  const doc = e.documentId ? state.documents.find((d) => d.id === e.documentId) : null;
  return { ...e, actorName: nameOf(e.actorId), documentTitle: doc ? doc.title : null };
}

function scheduleReminders(doc, version) {
  const now = Date.now();
  reminderSchedule(version.expiryDate).forEach(({ offset, at }) => {
    if (at.getTime() <= now) return; // never back-fill reminders for dates already past
    state.notifications.push({
      id: uuid(),
      documentId: doc.id,
      versionNumber: version.versionNumber,
      offsetDays: offset,
      scheduledAt: at.toISOString(),
      sentAt: null,
      status: 'SCHEDULED',
      retryCount: 0,
    });
  });
}

function cancelReminders(docId) {
  state.notifications.forEach((n) => {
    if (n.documentId === docId && n.status === 'SCHEDULED') n.status = 'CANCELLED';
  });
}

// Transparent rules instead of an opaque score: every flag carries its reasons.
function attentionFor(doc) {
  const reasons = [];
  let level = null;
  const raise = (l, text) => {
    reasons.push(text);
    const rank = { HIGH: 3, MEDIUM: 2, LOW: 1 };
    if (!level || rank[l] > rank[level]) level = l;
  };
  const d = daysUntil(doc.expiryDate);
  const live = doc.approvalStatus === 'APPROVED' || doc.approvalStatus === 'PENDING_APPROVAL';

  if (live && d !== null && d < 0) raise('HIGH', `Expired ${-d} day${d === -1 ? '' : 's'} ago and no renewal has been uploaded`);
  else if (doc.approvalStatus === 'APPROVED' && d !== null && d <= 14) raise('HIGH', `Expires ${d === 0 ? 'today' : `in ${d} day${d === 1 ? '' : 's'}`} and no renewal has been uploaded`);
  else if (doc.approvalStatus === 'APPROVED' && d !== null && d <= 30) raise('MEDIUM', `Expires in ${d} days and no renewal has been uploaded`);

  if (doc.approvalStatus === 'PENDING_APPROVAL' && doc.submittedAt) {
    const waited = Math.floor((Date.now() - new Date(doc.submittedAt).getTime()) / 86400000);
    if (waited >= PENDING_SLA_DAYS) raise('MEDIUM', `Waiting ${waited} days for an approval decision (target: ${PENDING_SLA_DAYS} days)`);
  }
  if (doc.approvalStatus === 'REJECTED') raise('MEDIUM', 'Rejected and not yet re-uploaded');
  if (doc.approvalStatus === 'APPROVED' && doc.blockchainStatus === 'FAILED') raise('MEDIUM', 'Ledger registration failed and needs a retry');
  if (doc.approvalStatus === 'APPROVED' && doc.blockchainStatus === 'UNKNOWN') raise('LOW', 'Ledger registration outcome is unknown');
  if (doc.approvalStatus === 'DRAFT') {
    const age = Math.floor((Date.now() - new Date(doc.createdAt).getTime()) / 86400000);
    if (age >= 7) raise('LOW', `Draft for ${age} days and not submitted for approval`);
  }
  return level ? { level, reasons } : null;
}

function countBy(list, keyFn, keys) {
  const out = Object.fromEntries(keys.map((k) => [k, 0]));
  list.forEach((x) => {
    out[keyFn(x)] += 1;
  });
  return out;
}

async function readFile(file) {
  if (!file) throw new ApiError(400, 'FILE_REQUIRED', 'Choose a file first.');
  if (file.size === 0) throw new ApiError(400, 'FILE_EMPTY', 'That file is empty.');
  if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE', 'Files must be 10 MB or smaller.');
  const bytes = await file.arrayBuffer();
  return bytes;
}

export const mockApi = {
  mode: 'mock',

  async login(email, password) {
    await load();
    await wait(260);
    const user = state.users.find((u) => u.email.toLowerCase() === String(email).trim().toLowerCase());
    if (!user || password !== DEMO_PASSWORD) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    const token = `mock.${user.id}`;
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* ignore */
    }
    audit(user.id, 'LOGIN', null, {});
    persist();
    return { token, user: publicUser(user) };
  },

  async me() {
    await load();
    return publicUser(currentUser());
  },

  async logout() {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },

  async demoAccounts() {
    await load();
    return state.users.map(publicUser);
  },

  async listDepartments() {
    await load();
    currentUser();
    return state.departments.map(({ id, name }) => ({ id, name }));
  },

  async listDocuments(params = {}) {
    await load();
    await wait();
    const user = currentUser();
    const { page = 1, pageSize = 10, q = '', departmentId, documentType, approvalStatus, blockchainStatus, expiryState: exp, sort = 'expiry' } = params;
    const needle = q.trim().toLowerCase();
    let items = visibleDocs(user).map(view);
    if (needle) items = items.filter((d) => `${d.title} ${d.issuerName} ${d.departmentName}`.toLowerCase().includes(needle));
    if (departmentId) items = items.filter((d) => d.departmentId === departmentId);
    if (documentType) items = items.filter((d) => d.documentType === documentType);
    if (approvalStatus) items = items.filter((d) => d.approvalStatus === approvalStatus);
    if (blockchainStatus) items = items.filter((d) => d.blockchainStatus === blockchainStatus);
    if (exp) items = items.filter((d) => d.expiryState === exp);
    const big = Number.MAX_SAFE_INTEGER;
    if (sort === 'expiry') items.sort((a, b) => (a.daysToExpiry ?? big) - (b.daysToExpiry ?? big));
    else if (sort === 'recent') items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    else if (sort === 'title') items.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === 'submitted') items.sort((a, b) => (a.submittedAt || '').localeCompare(b.submittedAt || ''));
    const total = items.length;
    return { items: items.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total };
  },

  async getDocument(id) {
    await load();
    await wait();
    const user = currentUser();
    const doc = getDocOr404(user, id);
    return {
      ...view(doc),
      attention: attentionFor(doc),
      versions: state.versions.filter((v) => v.documentId === id).sort((a, b) => b.versionNumber - a.versionNumber),
      approvals: state.approvals
        .filter((a) => a.documentId === id)
        .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))
        .map((a) => ({ ...a, approverName: nameOf(a.approverId) })),
      notifications: state.notifications.filter((n) => n.documentId === id).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    };
  },

  /** POST /documents — also used for renewals when `renewOf` is set (new version, old hash kept). */
  async uploadDocument({ file, title, documentType, departmentId, issuerOrgId, issuerName, batchId, entityAddress, issueDate, expiryDate, submit, renewOf }) {
    await load();
    const user = currentUser();
    requireRole(user, 'upload', 'Your role cannot upload documents.');
    const bytes = await readFile(file);
    const kind = sniffFileType(bytes);
    if (!kind) throw new ApiError(415, 'UNSUPPORTED_FILE', `The file's contents are not ${ALLOWED_TYPES_LABEL}. Renaming a file does not change its type.`);
    if (!issueDate || !expiryDate) throw new ApiError(400, 'DATES_REQUIRED', 'Issue date and expiry date are required.');
    if (expiryDate <= issueDate) throw new ApiError(400, 'DATE_ORDER', 'Expiry date must be after the issue date.');
    await wait(420);
    const sha256Hash = await sha256Hex(bytes);
    const correlationId = uuid();
    const now = new Date().toISOString();

    let doc;
    let versionNumber = 1;
    let previousVersionId = null;
    if (renewOf) {
      doc = getDocOr404(user, renewOf);
      if (doc.approvalStatus === 'REVOKED') throw new ApiError(409, 'REVOKED', 'A revoked document cannot be renewed. Upload it as a new document instead.');
      if (state.versions.some((v) => v.documentId === doc.id && v.sha256Hash === sha256Hash)) {
        throw new ApiError(409, 'DUPLICATE_FILE', 'This exact file is already stored as a version of this document. Upload the renewed certificate.');
      }
      previousVersionId = doc.currentVersionId;
      versionNumber = doc.versionNumber + 1;
      cancelReminders(doc.id);
    } else {
      if (!title || !title.trim()) throw new ApiError(400, 'TITLE_REQUIRED', 'Give the document a title.');
      const dept = can(user, 'viewAllDepartments') ? departmentId : user.departmentId;
      if (!state.departments.some((d) => d.id === dept)) throw new ApiError(400, 'DEPARTMENT_REQUIRED', 'Choose a department.');
      doc = {
        id: uuid(),
        title: title.trim(),
        documentType,
        departmentId: dept,
        issuerOrgId: issuerOrgId || `org-${(issuerName || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        issuerName: (issuerName || '').trim(),
        batchId: (batchId || '').trim(),
        entityAddress: (entityAddress || '').trim(),
        uploadedBy: user.id,
        createdAt: now,
      };
      state.documents.push(doc);
    }

    const version = {
      id: uuid(),
      documentId: doc.id,
      versionNumber,
      sha256Hash,
      storageKey: `documents/${doc.id}/v${versionNumber}`,
      previousVersionId,
      createdAt: now,
      issueDate,
      expiryDate,
      fileName: file.name,
      fileSize: file.size,
      sample: false,
    };
    state.versions.push(version);
    sessionFiles.set(version.id, new Blob([bytes], { type: file.type || 'application/octet-stream' }));

    const toApproval = renewOf ? true : !!submit;
    Object.assign(doc, {
      currentVersionId: version.id,
      versionNumber,
      sha256Hash,
      storageKey: version.storageKey,
      issueDate,
      expiryDate,
      fileName: file.name,
      fileSize: file.size,
      entityAddress: (entityAddress || doc.entityAddress || '').trim(),
      batchId: (batchId || doc.batchId || '').trim(),
      approvalStatus: toApproval ? 'PENDING_APPROVAL' : 'DRAFT',
      blockchainStatus: 'NOT_SUBMITTED', // mock uploads do not write to the MST registry
      submittedAt: toApproval ? now : null,
    });
    audit(user.id, renewOf ? 'DOCUMENT_RENEWED' : 'DOCUMENT_UPLOADED', doc.id, { version: versionNumber, fileName: file.name, fileType: kind, sha256: sha256Hash }, correlationId);
    if (toApproval) {
      audit(user.id, 'DOCUMENT_SUBMITTED', doc.id, { version: versionNumber }, correlationId);
      scheduleReminders(doc, version);
    }
    persist();
    return view(doc);
  },

  async submitDocument(id) {
    await load();
    await wait();
    const user = currentUser();
    requireRole(user, 'upload', 'Your role cannot submit documents.');
    const doc = getDocOr404(user, id);
    if (!['DRAFT', 'REJECTED'].includes(doc.approvalStatus)) throw new ApiError(409, 'INVALID_STATE', 'Only drafts and rejected documents can be submitted.');
    doc.approvalStatus = 'PENDING_APPROVAL';
    doc.submittedAt = new Date().toISOString();
    audit(user.id, 'DOCUMENT_SUBMITTED', id, { version: doc.versionNumber });
    cancelReminders(id);
    scheduleReminders(doc, state.versions.find((v) => v.id === doc.currentVersionId));
    persist();
    return view(doc);
  },

  async approveDocument(id, signature = {}) {
    await load();
    await wait(220);
    const user = currentUser();
    requireRole(user, 'decide', 'Only compliance officers and administrators can approve documents.');
    const { reason = '', confirmPassword = '' } = typeof signature === 'string' ? { reason: signature } : signature;
    if (!confirmPassword || confirmPassword !== DEMO_PASSWORD) {
      throw new ApiError(401, 'REAUTHENTICATION_FAILED', 'Re-enter the correct password to sign this decision.');
    }
    const doc = getDocOr404(user, id);
    if (doc.approvalStatus !== 'PENDING_APPROVAL') throw new ApiError(409, 'INVALID_STATE', 'This document is no longer waiting for approval.');
    if (doc.uploadedBy === user.id) throw new ApiError(403, 'SELF_APPROVAL', 'You uploaded this document, so someone else has to approve it.');
    if (!reason.trim()) throw new ApiError(400, 'REASON_REQUIRED', 'A reason or approval basis is required when approving.');
    doc.approvalStatus = 'APPROVED';
    state.approvals.push({ id: uuid(), documentId: id, versionNumber: doc.versionNumber, approverId: user.id, decision: 'APPROVED', comments: reason.trim(), decidedAt: new Date().toISOString() });
    audit(user.id, 'DOCUMENT_APPROVED', id, { version: doc.versionNumber });
    persist();
    return view(doc);
  },

  async rejectDocument(id, signature = {}) {
    await load();
    await wait(220);
    const user = currentUser();
    requireRole(user, 'decide', 'Only compliance officers and administrators can reject documents.');
    const { reason = '', confirmPassword = '' } = typeof signature === 'string' ? { reason: signature } : signature;
    if (!confirmPassword || confirmPassword !== DEMO_PASSWORD) {
      throw new ApiError(401, 'REAUTHENTICATION_FAILED', 'Re-enter the correct password to sign this decision.');
    }
    const doc = getDocOr404(user, id);
    if (doc.approvalStatus !== 'PENDING_APPROVAL') throw new ApiError(409, 'INVALID_STATE', 'This document is no longer waiting for approval.');
    if (!reason || !reason.trim()) throw new ApiError(400, 'REASON_REQUIRED', 'A reason is required when rejecting.');
    doc.approvalStatus = 'REJECTED';
    state.approvals.push({ id: uuid(), documentId: id, versionNumber: doc.versionNumber, approverId: user.id, decision: 'REJECTED', comments: reason.trim(), decidedAt: new Date().toISOString() });
    audit(user.id, 'DOCUMENT_REJECTED', id, { version: doc.versionNumber, reason: reason.trim() });
    cancelReminders(id);
    persist();
    return view(doc);
  },

  async revokeDocument(id, signature = {}) {
    await load();
    await wait(220);
    const user = currentUser();
    requireRole(user, 'revoke', 'Only compliance officers and administrators can revoke documents.');
    const { reason = '', confirmPassword = '' } = typeof signature === 'string' ? { reason: signature } : signature;
    if (!confirmPassword || confirmPassword !== DEMO_PASSWORD) {
      throw new ApiError(401, 'REAUTHENTICATION_FAILED', 'Re-enter the correct password to sign this decision.');
    }
    const doc = getDocOr404(user, id);
    if (doc.approvalStatus !== 'APPROVED') throw new ApiError(409, 'INVALID_STATE', 'Only approved documents can be revoked.');
    if (!reason || !reason.trim()) throw new ApiError(400, 'REASON_REQUIRED', 'A reason is required when revoking.');
    doc.approvalStatus = 'REVOKED';
    state.approvals.push({ id: uuid(), documentId: id, versionNumber: doc.versionNumber, approverId: user.id, decision: 'REVOKED', comments: reason.trim(), decidedAt: new Date().toISOString() });
    audit(user.id, 'DOCUMENT_REVOKED', id, { version: doc.versionNumber, reason: reason.trim() });
    cancelReminders(id);
    persist();
    return view(doc);
  },

  /** POST /documents/:id/verify — each check is reported separately (rulebook section 10, step 8). */
  async verifyDocument(id, file) {
    await load();
    const user = currentUser();
    const doc = getDocOr404(user, id);
    const bytes = await readFile(file);
    await wait(520);
    const supplied = await sha256Hex(bytes);
    const versions = state.versions.filter((v) => v.documentId === id);
    const hit = versions.find((v) => v.sha256Hash === supplied);
    const revocation = state.approvals.find((a) => a.documentId === id && a.decision === 'REVOKED');
    const result = {
      documentId: id,
      documentTitle: doc.title,
      checkedAt: new Date().toISOString(),
      fileName: file.name,
      suppliedSha256: supplied,
      hashIntegrity: {
        result: hit && hit.versionNumber === doc.versionNumber ? 'MATCH' : hit ? 'MATCH_OLD_VERSION' : 'MISMATCH',
        matchedVersion: hit ? hit.versionNumber : null,
        currentVersion: doc.versionNumber,
        recordedSha256: doc.sha256Hash,
      },
      approvalStatus: doc.approvalStatus,
      expiryState: expiryState(doc.expiryDate),
      expiryDate: doc.expiryDate,
      daysToExpiry: daysUntil(doc.expiryDate),
      revocation: revocation
        ? { revoked: true, reason: revocation.comments, at: revocation.decidedAt, by: nameOf(revocation.approverId) }
        : { revoked: false },
      // Filled in by the backend once Team B's adapter is connected.
      ledger: { compared: false, reason: 'ADAPTER_NOT_CONNECTED', blockchainStatus: doc.blockchainStatus },
    };
    audit(user.id, 'DOCUMENT_VERIFIED', id, { hashIntegrity: result.hashIntegrity.result, version: doc.versionNumber, suppliedSha256: supplied });
    persist();
    return result;
  },

  /** GET /documents/:id/history — application and ledger entries, each labelled with its source. */
  async getHistory(id) {
    await load();
    await wait();
    const user = currentUser();
    getDocOr404(user, id);
    const app = state.auditEvents
      .filter((e) => e.documentId === id)
      .map((e) => ({ id: e.id, source: 'APPLICATION', action: e.action, timestamp: e.timestamp, actorName: nameOf(e.actorId), details: e.details }));
    const ledger = state.ledgerEvents
      .filter((e) => e.documentId === id)
      .map((e) => ({ id: e.id, source: 'LEDGER', action: e.action, timestamp: e.timestamp, actorName: 'Blockchain adapter', details: { transactionId: e.transactionId, version: e.version }, sample: true }));
    return { items: [...app, ...ledger].sort((a, b) => b.timestamp.localeCompare(a.timestamp)), ledgerConnected: false };
  },

  async downloadDocument(id, versionId) {
    await load();
    const user = currentUser();
    const doc = getDocOr404(user, id);
    const version = state.versions.find((v) => v.id === (versionId || doc.currentVersionId) && v.documentId === id);
    if (!version) throw new ApiError(404, 'NOT_FOUND', 'That version does not exist.');
    let blob = null;
    if (version.sample) blob = new Blob([sampleBytes(doc, version)], { type: 'application/pdf' });
    else blob = sessionFiles.get(version.id) || null;
    if (!blob) throw new ApiError(410, 'FILE_NOT_KEPT', 'Demo mode does not keep uploaded files after the page reloads. The fingerprint is still on record.');
    audit(user.id, 'DOCUMENT_DOWNLOADED', id, { version: version.versionNumber });
    persist();
    return { blob, fileName: version.fileName };
  },

  /** GET /dashboard */
  async getDashboard({ departmentId, documentType } = {}) {
    await load();
    await wait();
    const user = currentUser();
    let docs = visibleDocs(user);
    if (departmentId) docs = docs.filter((d) => d.departmentId === departmentId);
    if (documentType) docs = docs.filter((d) => d.documentType === documentType);
    const ids = new Set(docs.map((d) => d.id));
    const now = new Date();

    const months = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      months.push({ month: toDateOnly(d).slice(0, 7), count: 0, documents: [] });
    }
    docs.forEach((d) => {
      if (!d.expiryDate || ['REVOKED', 'REJECTED'].includes(d.approvalStatus)) return;
      const days = daysUntil(d.expiryDate);
      if (days < 0) return;
      const slot = months.find((m) => m.month === d.expiryDate.slice(0, 7));
      if (slot) {
        slot.count += 1;
        slot.documents.push({ id: d.id, title: d.title, expiryDate: d.expiryDate, daysToExpiry: days });
      }
    });
    months.forEach((m) => m.documents.sort((a, b) => a.daysToExpiry - b.daysToExpiry));

    const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    const attention = docs
      .map((d) => ({ doc: d, flag: attentionFor(d) }))
      .filter((x) => x.flag)
      .map(({ doc, flag }) => ({ documentId: doc.id, title: doc.title, departmentName: view(doc).departmentName, daysToExpiry: daysUntil(doc.expiryDate), ...flag }))
      .sort((a, b) => rank[a.level] - rank[b.level] || (a.daysToExpiry ?? 9999) - (b.daysToExpiry ?? 9999));

    const scopedDepts = state.departments.filter((dep) => (departmentId ? dep.id === departmentId : docs.some((d) => d.departmentId === dep.id)));
    const departments = scopedDepts.map((dep) => {
      const list = docs.filter((d) => d.departmentId === dep.id);
      return {
        id: dep.id,
        name: dep.name,
        total: list.length,
        auditReady: list.filter((d) => isAuditReady(d)).length,
        pending: list.filter((d) => d.approvalStatus === 'PENDING_APPROVAL').length,
        expiring: list.filter((d) => expiryState(d.expiryDate) === 'EXPIRING').length,
        expired: list.filter((d) => expiryState(d.expiryDate) === 'EXPIRED').length,
      };
    });

    const upcomingReminders = state.notifications
      .filter((n) => ids.has(n.documentId) && n.status === 'SCHEDULED')
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .slice(0, 5)
      .map((n) => ({ ...n, documentTitle: state.documents.find((d) => d.id === n.documentId).title }));

    const recentEvents = state.auditEvents
      .filter((e) => e.documentId && ids.has(e.documentId))
      .slice(-80)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 7)
      .map(eventView);

    return {
      generatedAt: now.toISOString(),
      totals: { documents: docs.length, auditReady: docs.filter((d) => isAuditReady(d)).length },
      approval: countBy(docs, (d) => d.approvalStatus, Object.keys(APPROVAL_STATUS)),
      blockchain: countBy(docs, (d) => d.blockchainStatus, Object.keys(BLOCKCHAIN_STATUS)),
      expiry: countBy(docs, (d) => expiryState(d.expiryDate), Object.keys(EXPIRY_STATE)),
      expiryByMonth: months,
      departments,
      attention,
      upcomingReminders,
      recentEvents,
    };
  },

  async getNavCounts() {
    await load();
    const user = currentUser();
    const docs = visibleDocs(user);
    return {
      pendingApprovals: docs.filter((d) => d.approvalStatus === 'PENDING_APPROVAL').length,
      renewalsDue: docs.filter((d) => d.approvalStatus === 'APPROVED' && expiryState(d.expiryDate) !== 'VALID').length,
    };
  },

  /** Documents with their reminder schedule, for the Expiry & renewals page. */
  async listRenewals() {
    await load();
    await wait();
    const user = currentUser();
    return visibleDocs(user)
      .filter((d) => d.expiryDate && !['REVOKED', 'REJECTED', 'DRAFT'].includes(d.approvalStatus))
      .map((d) => {
        const reminders = state.notifications.filter((n) => n.documentId === d.id && n.versionNumber === d.versionNumber).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
        return { ...view(d), reminders, renewalInReview: d.approvalStatus === 'PENDING_APPROVAL' && d.versionNumber > 1 };
      })
      .sort((a, b) => a.daysToExpiry - b.daysToExpiry);
  },

  /** GET /audit-events */
  async listAuditEvents({ page = 1, pageSize = 15, action, actorId, q = '' } = {}) {
    await load();
    await wait();
    const user = currentUser();
    requireRole(user, 'viewAudit', 'Your role cannot view the audit trail.');
    const needle = q.trim().toLowerCase();
    let items = state.auditEvents.map(eventView);
    if (action) items = items.filter((e) => e.action === action);
    if (actorId) items = items.filter((e) => (actorId === 'system' ? !e.actorId : e.actorId === actorId));
    if (needle) items = items.filter((e) => `${e.documentTitle || ''} ${e.actorName} ${e.correlationId} ${e.action}`.toLowerCase().includes(needle));
    items.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    const total = items.length;
    return {
      items: items.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total,
      actions: [...new Set(state.auditEvents.map((e) => e.action))].sort(),
      actors: state.users.map((u) => ({ id: u.id, name: u.name })),
    };
  },

  async resetDemoData() {
    try {
      localStorage.removeItem(STORE_KEY);
    } catch {
      /* ignore */
    }
    const keepUser = (() => {
      try {
        return state && currentUser().email;
      } catch {
        return null;
      }
    })();
    state = null;
    loading = null;
    sessionFiles.clear();
    await load();
    const again = keepUser && state.users.find((u) => u.email === keepUser);
    if (again) {
      try {
        sessionStorage.setItem(TOKEN_KEY, `mock.${again.id}`);
      } catch {
        /* ignore */
      }
    }
    return again ? publicUser(again) : null;
  },
};
