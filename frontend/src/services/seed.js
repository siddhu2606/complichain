// Demo dataset for mock mode. Every date is generated relative to "now" so the
// dashboard always has something expiring, expired and pending.
// All organisations, people and documents here are sample data.

import { buildSamplePdf, sha256Hex } from './hash.js';
import { addDays, toDateOnly } from './status.js';

export const DEMO_PASSWORD = 'demo1234';
export const REMINDER_OFFSETS = [60, 30, 7, 0]; // days before expiry

const DEPTS = [
  ['qa', 'Quality Assurance'],
  ['ra', 'Regulatory Affairs'],
  ['ehs', 'Environment, Health & Safety'],
  ['it', 'IT & Information Security'],
  ['fin', 'Finance & Legal'],
  ['scm', 'Supply Chain'],
];

const USERS = [
  ['ananya', 'Ananya Rao', 'COMPLIANCE_OFFICER', 'ra'],
  ['rohan', 'Rohan Mehta', 'ADMIN', 'it'],
  ['priya', 'Priya Nair', 'DEPARTMENT_USER', 'qa'],
  ['arjun', 'Arjun Verma', 'DEPARTMENT_USER', 'ehs'],
  ['kabir', 'Kabir Shah', 'AUDITOR', 'fin'],
  ['deccan-supplier', 'Deccan Fine Chemicals Ltd.', 'SUPPLIER', 'scm', 'lab@deccanfinechem.demo'],
];

const ISSUERS = {
  meridian: 'Meridian Certification Services',
  northgate: 'Northgate Assurance Registrars',
  kestrel: 'Kestrel Quality Registrars',
  harbour: 'Harbour Audit LLP',
  statefda: 'State Food & Drug Administration',
  drugctrl: 'Central Drugs Standard Control Organisation',
  dish: 'Directorate of Industrial Safety & Health',
  spcb: 'State Pollution Control Board',
  fire: 'Municipal Fire & Emergency Services',
  boiler: 'State Boiler Inspectorate',
  callab: 'Accredited Calibration Laboratory',
  rbi: 'Reserve Bank of India',
  gst: 'GST Network',
  labour: 'Office of the Labour Commissioner',
  dgft: 'Directorate General of Foreign Trade',
  metrology: 'Controller of Legal Metrology',
  customs: 'Central Board of Indirect Taxes & Customs',
  bis: 'Bureau of Indian Standards',
  insurer: 'Coastline General Insurance',
  internal: 'Internal Audit & Compliance',
};

// issued: days ago. expires: days from now (negative = already expired). up: uploaded days ago.
const SPECS = [
  { t: 'ISO 9001:2015 Quality Management System Certificate', type: 'CERTIFICATION', dept: 'qa', issuer: 'meridian', issued: 1010, expires: 85, approval: 'APPROVED', ledger: 'REGISTERED', by: 'priya', up: 300 },
  { t: 'ISO 13485:2016 Medical Devices QMS Certificate', type: 'CERTIFICATION', dept: 'qa', issuer: 'northgate', issued: 700, expires: 395, approval: 'APPROVED', ledger: 'REGISTERED', by: 'priya', up: 280 },
  { t: 'WHO-GMP Certificate — Tablet Block B', type: 'CERTIFICATION', dept: 'qa', issuer: 'statefda', issued: 724, expires: 6, approval: 'APPROVED', ledger: 'REGISTERED', by: 'priya', up: 260 },
  { t: 'Calibration Certificate — HPLC Laboratory', type: 'CERTIFICATION', dept: 'qa', issuer: 'callab', issued: 350, expires: 15, approval: 'APPROVED', ledger: 'REGISTERED', by: 'priya', up: 348, prev: { issued: 715, expires: -350, up: 700 } },
  { t: 'BIS Product Certification Licence', type: 'LICENSE', dept: 'qa', issuer: 'bis', issued: 300, expires: 430, approval: 'APPROVED', ledger: 'REGISTERED', by: 'priya', up: 240 },

  { t: 'Drug Manufacturing Licence (Form 25)', type: 'LICENSE', dept: 'ra', issuer: 'statefda', issued: 1800, expires: 26, approval: 'APPROVED', ledger: 'REGISTERED', by: 'ananya', up: 320 },
  { t: 'Drug Manufacturing Licence (Form 28)', type: 'LICENSE', dept: 'ra', issuer: 'statefda', issued: 1500, expires: 240, approval: 'APPROVED', ledger: 'REGISTERED', by: 'ananya', up: 318 },
  { t: 'Import Registration Certificate — Finished Formulations', type: 'REGULATORY_APPROVAL', dept: 'ra', issuer: 'drugctrl', issued: 1107, expires: -12, approval: 'APPROVED', ledger: 'REGISTERED', by: 'ananya', up: 290 },
  { t: 'Schedule M Compliance Audit Report FY 2026', type: 'AUDIT_REPORT', dept: 'ra', issuer: 'internal', issued: 12, expires: 353, approval: 'PENDING_APPROVAL', ledger: 'NOT_SUBMITTED', by: 'priya', up: 6 },

  { t: 'Factory Licence', type: 'LICENSE', dept: 'ehs', issuer: 'dish', issued: 330, expires: 35, approval: 'APPROVED', ledger: 'REGISTERED', by: 'arjun', up: 326, prev: { issued: 695, expires: -330, up: 690 } },
  { t: 'Consent to Operate (Air & Water)', type: 'REGULATORY_APPROVAL', dept: 'ehs', issuer: 'spcb', issued: 1400, expires: 58, approval: 'APPROVED', ledger: 'PENDING', by: 'arjun', up: 4 },
  { t: 'Fire Safety No-Objection Certificate', type: 'REGULATORY_APPROVAL', dept: 'ehs', issuer: 'fire', issued: 369, expires: -4, approval: 'APPROVED', ledger: 'REGISTERED', by: 'arjun', up: 340, failedReminder: true },
  { t: 'ISO 14001:2015 Environmental Management Certificate', type: 'CERTIFICATION', dept: 'ehs', issuer: 'meridian', issued: 600, expires: 495, approval: 'APPROVED', ledger: 'REGISTERED', by: 'arjun', up: 270 },
  { t: 'ISO 45001:2018 Occupational Health & Safety Certificate', type: 'CERTIFICATION', dept: 'ehs', issuer: 'kestrel', issued: 505, expires: 590, approval: 'APPROVED', ledger: 'FAILED', by: 'arjun', up: 9 },
  { t: 'Boiler Inspection Certificate', type: 'CERTIFICATION', dept: 'ehs', issuer: 'boiler', issued: 2, expires: 363, approval: 'PENDING_APPROVAL', ledger: 'NOT_SUBMITTED', by: 'arjun', up: 1, prev: { issued: 351, expires: 14, up: 349 } },
  { t: 'Hazardous Waste Authorisation', type: 'REGULATORY_APPROVAL', dept: 'ehs', issuer: 'spcb', issued: 1600, expires: 150, approval: 'APPROVED', ledger: 'REGISTERED', by: 'arjun', up: 250 },

  { t: 'ISO/IEC 27001:2022 ISMS Certificate', type: 'CERTIFICATION', dept: 'it', issuer: 'northgate', issued: 400, expires: 690, approval: 'APPROVED', ledger: 'REGISTERED', by: 'rohan', up: 230 },
  { t: 'SOC 2 Type II Report', type: 'AUDIT_REPORT', dept: 'it', issuer: 'harbour', issued: 200, expires: 165, approval: 'APPROVED', ledger: 'REGISTERED', by: 'rohan', up: 190 },
  { t: 'PCI DSS Attestation of Compliance', type: 'CERTIFICATION', dept: 'it', issuer: 'harbour', issued: 300, expires: 65, approval: 'APPROVED', ledger: 'UNKNOWN', by: 'rohan', up: 14 },
  { t: 'VAPT Audit Report H2', type: 'AUDIT_REPORT', dept: 'it', issuer: 'harbour', issued: 20, expires: 160, approval: 'PENDING_APPROVAL', ledger: 'NOT_SUBMITTED', by: 'rohan', up: 2 },
  { t: 'Information Security Policy v4', type: 'POLICY', dept: 'it', issuer: 'internal', issued: 10, expires: 355, approval: 'DRAFT', ledger: 'NOT_SUBMITTED', by: 'rohan', up: 10 },

  { t: 'NBFC Certificate of Registration', type: 'LICENSE', dept: 'fin', issuer: 'rbi', issued: 2000, expires: 1200, approval: 'APPROVED', ledger: 'REGISTERED', by: 'ananya', up: 330 },
  { t: 'GST Registration Certificate', type: 'LICENSE', dept: 'fin', issuer: 'gst', issued: 2500, expires: 900, approval: 'APPROVED', ledger: 'REGISTERED', by: 'ananya', up: 328 },
  { t: 'Statutory Audit Report FY 2025-26', type: 'AUDIT_REPORT', dept: 'fin', issuer: 'harbour', issued: 150, expires: 215, approval: 'APPROVED', ledger: 'REGISTERED', by: 'ananya', up: 140 },
  { t: 'Shops & Establishment Registration', type: 'LICENSE', dept: 'fin', issuer: 'labour', issued: 1100, expires: 110, approval: 'REJECTED', ledger: 'NOT_SUBMITTED', by: 'ananya', up: 8, reason: 'Scan is illegible and page 2 is missing. Please upload the full certificate.' },

  { t: 'Importer-Exporter Code — Annual Update', type: 'REGULATORY_APPROVAL', dept: 'scm', issuer: 'dgft', issued: 250, expires: 115, approval: 'APPROVED', ledger: 'REGISTERED', by: 'ananya', up: 245 },
  { t: 'Supplier GMP Certificate — API Vendor', type: 'CERTIFICATION', dept: 'scm', issuer: 'kestrel', issued: 709, expires: 21, approval: 'APPROVED', ledger: 'REGISTERED', by: 'ananya', up: 210 },
  { t: 'Legal Metrology Packaged Commodity Registration', type: 'LICENSE', dept: 'scm', issuer: 'metrology', issued: 1000, expires: 275, approval: 'APPROVED', ledger: 'REGISTERED', by: 'ananya', up: 205 },
  { t: 'Authorised Economic Operator Certificate (Tier 1)', type: 'CERTIFICATION', dept: 'scm', issuer: 'customs', issued: 800, expires: 330, approval: 'REVOKED', ledger: 'REGISTERED', by: 'ananya', up: 200, reason: 'Superseded by the Tier 2 application; this certificate must no longer be shared.' },
  { t: 'Transport Vendor Insurance Certificate', type: 'CERTIFICATION', dept: 'scm', issuer: 'insurer', issued: 340, expires: 25, approval: 'DRAFT', ledger: 'NOT_SUBMITTED', by: 'ananya', up: 9 },
];

export function sampleFileName(title, versionNumber) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `${slug}-v${versionNumber}.pdf`;
}

/** Bytes of a seeded demo file. Rebuilt on demand so nothing large sits in localStorage. */
export function sampleBytes(doc, version) {
  return buildSamplePdf([
    'CompliChain demo document',
    `Title: ${doc.title}`,
    `Document ID: ${doc.id}`,
    `Version: ${version.versionNumber}`,
    `Issuer: ${doc.issuerName}`,
    `Issue date: ${version.issueDate}`,
    `Expiry date: ${version.expiryDate}`,
    'Sample file generated for demonstration. Not a real certificate.',
  ]);
}

export function reminderSchedule(expiryDate) {
  const [y, m, d] = expiryDate.split('-').map(Number);
  const base = Date.UTC(y, m - 1, d, 3, 30, 0); // 09:00 IST
  return REMINDER_OFFSETS.map((offset) => ({ offset, at: new Date(base - offset * 86400000) }));
}

export async function buildSeed(now = new Date()) {
  const uuid = () => crypto.randomUUID();
  const dateIn = (days) => toDateOnly(addDays(now, days));
  const at = (daysAgo, hour = 10, minute = 0) => {
    const d = addDays(now, -daysAgo);
    d.setHours(hour, minute, (daysAgo * 7) % 60, 0);
    return new Date(Math.min(d.getTime(), now.getTime() - 60000));
  };
  const plus = (date, minutes) => new Date(Math.min(date.getTime() + minutes * 60000, now.getTime() - 30000));

  const departments = DEPTS.map(([key, name]) => ({ id: uuid(), key, name }));
  const deptId = (key) => departments.find((d) => d.key === key).id;

  const users = USERS.map(([key, name, role, dept, email]) => ({
    id: uuid(),
    key,
    name,
    email: email || `${name.toLowerCase().replace(' ', '.')}@complichain.demo`,
    role,
    departmentId: deptId(dept),
    isActive: true,
    createdAt: at(400).toISOString(),
  }));
  const userId = (key) => users.find((u) => u.key === key).id;

  const documents = [];
  const versions = [];
  const approvals = [];
  const notifications = [];
  const auditEvents = [];
  const ledgerEvents = [];

  const ev = (actorKey, action, documentId, date, details = {}) =>
    auditEvents.push({
      id: uuid(),
      actorId: actorKey ? userId(actorKey) : null,
      action,
      documentId,
      timestamp: date.toISOString(),
      correlationId: uuid(),
      details,
    });

  const addVersion = async (doc, n, issueDate, expiryDate, createdAt, previousVersionId) => {
    const v = {
      id: uuid(),
      documentId: doc.id,
      versionNumber: n,
      sha256Hash: '',
      storageKey: `documents/${doc.id}/v${n}`,
      previousVersionId,
      createdAt: createdAt.toISOString(),
      issueDate,
      expiryDate,
      fileName: sampleFileName(doc.title, n),
      fileSize: 0,
      sample: true,
    };
    const bytes = sampleBytes(doc, v);
    v.sha256Hash = await sha256Hex(bytes);
    v.fileSize = bytes.length;
    versions.push(v);
    return v;
  };

  const addReminders = (doc, v, opts = {}) => {
    reminderSchedule(v.expiryDate).forEach(({ offset, at: when }) => {
      if (when.getTime() < new Date(v.createdAt).getTime()) return;
      const due = when.getTime() <= now.getTime();
      const failed = due && opts.failed && offset === 0;
      const n = {
        id: uuid(),
        documentId: doc.id,
        versionNumber: v.versionNumber,
        offsetDays: offset,
        scheduledAt: when.toISOString(),
        sentAt: due && !failed ? new Date(when.getTime() + 42000).toISOString() : null,
        status: opts.cancelled ? 'CANCELLED' : failed ? 'FAILED' : due ? 'SENT' : 'SCHEDULED',
        retryCount: failed ? 3 : due && offset === 30 && opts.retried ? 1 : 0,
      };
      if (opts.cancelled && !due) n.sentAt = null;
      if (opts.cancelled && due) n.status = 'SENT';
      notifications.push(n);
      if (n.status === 'SENT') {
        ev(null, 'REMINDER_SENT', doc.id, new Date(n.sentAt), {
          offsetDays: offset,
          expiryDate: v.expiryDate,
          recipients: 'document owner, department head',
        });
      }
    });
  };

  const registerOnLedger = async (doc, v, date) => {
    ledgerEvents.push({
      id: uuid(),
      documentId: doc.id,
      action: 'FINGERPRINT_REGISTERED',
      timestamp: date.toISOString(),
      transactionId: await sha256Hex(new TextEncoder().encode(`tx:${v.id}`)),
      version: v.versionNumber,
      sample: true,
    });
  };

  for (let i = 0; i < SPECS.length; i++) {
    const s = SPECS[i];
    const decider = i % 4 === 3 ? 'rohan' : 'ananya';
    const doc = {
      id: uuid(),
      title: s.t,
      documentType: s.type,
      departmentId: deptId(s.dept),
      issuerOrgId: `org-${s.issuer}`,
      issuerName: ISSUERS[s.issuer],
      uploadedBy: userId(s.by),
      approvalStatus: s.approval,
      blockchainStatus: s.ledger,
      createdAt: at(s.prev ? s.prev.up : s.up, 9 + (i % 7), 5 + i).toISOString(),
      submittedAt: null,
    };

    let prevId = null;
    let n = 1;
    if (s.prev) {
      const created = new Date(doc.createdAt);
      const v1 = await addVersion(doc, 1, dateIn(-s.prev.issued), dateIn(s.prev.expires), created, null);
      ev(s.by, 'DOCUMENT_UPLOADED', doc.id, created, { version: 1, fileName: v1.fileName, sha256: v1.sha256Hash });
      ev(s.by, 'DOCUMENT_SUBMITTED', doc.id, plus(created, 12), { version: 1 });
      const decided = plus(created, 60 * 26);
      approvals.push({ id: uuid(), documentId: doc.id, versionNumber: 1, approverId: userId(decider), decision: 'APPROVED', comments: '', decidedAt: decided.toISOString() });
      ev(decider, 'DOCUMENT_APPROVED', doc.id, decided, { version: 1 });
      await registerOnLedger(doc, v1, plus(decided, 2));
      addReminders(doc, v1, { cancelled: true });
      prevId = v1.id;
      n = 2;
    }

    const created = n === 1 ? new Date(doc.createdAt) : at(s.up, 9 + (i % 7), 20 + i);
    const v = await addVersion(doc, n, dateIn(-s.issued), dateIn(s.expires), created, prevId);
    Object.assign(doc, {
      currentVersionId: v.id,
      versionNumber: n,
      sha256Hash: v.sha256Hash,
      storageKey: v.storageKey,
      issueDate: v.issueDate,
      expiryDate: v.expiryDate,
      fileName: v.fileName,
      fileSize: v.fileSize,
    });
    ev(s.by, n === 1 ? 'DOCUMENT_UPLOADED' : 'DOCUMENT_RENEWED', doc.id, created, {
      version: n,
      fileName: v.fileName,
      sha256: v.sha256Hash,
    });

    if (s.approval !== 'DRAFT') {
      const submitted = plus(created, 15);
      doc.submittedAt = submitted.toISOString();
      ev(s.by, 'DOCUMENT_SUBMITTED', doc.id, submitted, { version: n });
    }
    if (['APPROVED', 'REVOKED', 'REJECTED'].includes(s.approval)) {
      const decided = plus(created, 60 * (20 + (i % 9)));
      const rejected = s.approval === 'REJECTED';
      approvals.push({
        id: uuid(),
        documentId: doc.id,
        versionNumber: n,
        approverId: userId(decider),
        decision: rejected ? 'REJECTED' : 'APPROVED',
        comments: rejected ? s.reason : '',
        decidedAt: decided.toISOString(),
      });
      ev(decider, rejected ? 'DOCUMENT_REJECTED' : 'DOCUMENT_APPROVED', doc.id, decided, rejected ? { version: n, reason: s.reason } : { version: n });
      if (s.ledger === 'REGISTERED') await registerOnLedger(doc, v, plus(decided, 2));
      if (s.approval === 'REVOKED') {
        const revoked = at(18, 15, 30);
        approvals.push({ id: uuid(), documentId: doc.id, versionNumber: n, approverId: userId('ananya'), decision: 'REVOKED', comments: s.reason, decidedAt: revoked.toISOString() });
        ev('ananya', 'DOCUMENT_REVOKED', doc.id, revoked, { version: n, reason: s.reason });
      }
    }
    if (['APPROVED', 'PENDING_APPROVAL'].includes(s.approval)) {
      addReminders(doc, v, { failed: s.failedReminder, retried: i % 5 === 0 });
    }
    documents.push(doc);
  }

  const docByTitle = (start) => documents.find((d) => d.title.startsWith(start));
  const verified = (actor, start, daysAgo, hour, result) => {
    const d = docByTitle(start);
    ev(actor, 'DOCUMENT_VERIFIED', d.id, at(daysAgo, hour, 12), { hashIntegrity: result, version: d.versionNumber });
  };
  verified('ananya', 'Drug Manufacturing Licence (Form 25)', 8, 11, 'MATCH');
  verified('kabir', 'ISO 9001', 3, 14, 'MATCH');
  verified('kabir', 'SOC 2', 3, 15, 'MATCH');
  verified('kabir', 'Supplier GMP', 2, 12, 'MISMATCH');
  ev('kabir', 'DOCUMENT_DOWNLOADED', docByTitle('Statutory Audit').id, at(2, 16, 4), { version: 1 });
  ev('ananya', 'LOGIN', null, at(1, 9, 2), {});
  ev('kabir', 'LOGIN', null, at(2, 11, 48), {});
  ev('arjun', 'LOGIN', null, at(1, 8, 40), {});

  auditEvents.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  return {
    seededAt: now.toISOString(),
    departments,
    users,
    documents,
    versions,
    approvals,
    notifications,
    auditEvents,
    ledgerEvents,
  };
}
