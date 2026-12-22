// Status vocabulary from the Team A rulebook (section 6).
// The three statuses are kept separate everywhere in the UI — never merged into one.

export const EXPIRING_WINDOW_DAYS = 30;

export const APPROVAL_STATUS = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  PENDING_APPROVAL: { label: 'Pending approval', tone: 'warn' },
  APPROVED: { label: 'Approved', tone: 'good' },
  REJECTED: { label: 'Rejected', tone: 'bad' },
  REVOKED: { label: 'Revoked', tone: 'dim' },
};

// The client displays the MST registry status returned by the backend.
export const BLOCKCHAIN_STATUS = {
  NOT_SUBMITTED: { label: 'Not submitted', tone: 'neutral' },
  PENDING: { label: 'Pending', tone: 'warn' },
  REGISTERED: { label: 'Registered', tone: 'good' },
  FAILED: { label: 'Failed', tone: 'bad' },
  UNKNOWN: { label: 'Unknown', tone: 'dim' },
};

// Derived from expiry_date, never stored.
export const EXPIRY_STATE = {
  VALID: { label: 'Valid', tone: 'good' },
  EXPIRING: { label: 'Expiring', tone: 'warn' },
  EXPIRED: { label: 'Expired', tone: 'bad' },
};

export const STATUS_SETS = {
  approval: APPROVAL_STATUS,
  blockchain: BLOCKCHAIN_STATUS,
  expiry: EXPIRY_STATE,
};

export const DOCUMENT_TYPES = {
  CERTIFICATION: 'Certification',
  LICENSE: 'Licence',
  AUDIT_REPORT: 'Audit report',
  REGULATORY_APPROVAL: 'Regulatory approval',
  POLICY: 'Policy',
  COA: 'Certificate of Analysis (CoA)',
  GMP: 'GMP certificate or license',
  SOP: 'Standard Operating Procedure (SOP)',
  CAPA: 'Corrective and Preventive Action (CAPA)',
};

export const ROLES = {
  ADMIN: 'Administrator',
  COMPLIANCE_OFFICER: 'Compliance officer',
  DEPARTMENT_USER: 'Department user',
  AUDITOR: 'Auditor',
  SUPPLIER: 'External supplier / laboratory',
};

// UI-side permission map. The backend is the real gate (rulebook section 12);
// this only decides which buttons to show.
const PERMISSIONS = {
  upload: ['ADMIN', 'COMPLIANCE_OFFICER', 'DEPARTMENT_USER', 'SUPPLIER'],
  decide: ['ADMIN', 'COMPLIANCE_OFFICER'],
  revoke: ['ADMIN', 'COMPLIANCE_OFFICER'],
  viewAudit: ['ADMIN', 'COMPLIANCE_OFFICER', 'AUDITOR'],
  viewAllDepartments: ['ADMIN', 'COMPLIANCE_OFFICER', 'AUDITOR'],
};

export function can(user, action) {
  return !!user && (PERMISSIONS[action] || []).includes(user.role);
}

const DAY = 86400000;

function dateOnlyToUtc(s) {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function todayUtc(now = new Date()) {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Whole days from today to a YYYY-MM-DD date. Negative = in the past. null if no date. */
export function daysUntil(dateStr, now = new Date()) {
  if (!dateStr) return null;
  return Math.round((dateOnlyToUtc(dateStr) - todayUtc(now)) / DAY);
}

export function expiryState(expiryDate, now = new Date()) {
  const d = daysUntil(expiryDate, now);
  if (d === null) return 'VALID';
  if (d < 0) return 'EXPIRED';
  if (d <= EXPIRING_WINDOW_DAYS) return 'EXPIRING';
  return 'VALID';
}

/** "Audit-ready" is deliberately simple so it can be explained to an auditor. */
export function isAuditReady(doc, now = new Date()) {
  return doc.approvalStatus === 'APPROVED' && expiryState(doc.expiryDate, now) !== 'EXPIRED';
}

export function addDays(dateOrMs, n) {
  const base = typeof dateOrMs === 'number' ? dateOrMs : dateOrMs.getTime();
  return new Date(base + n * DAY);
}

export function toDateOnly(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
