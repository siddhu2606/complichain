import { Bell, CircleCheck, CircleX, CloudUpload, Download, Ban, Fingerprint, Link2, LogIn, RefreshCw, Send } from 'lucide-react';
import { titleCase } from '../services/format.js';

const ACTIONS = {
  LOGIN: { verb: 'signed in', label: 'Signed in', icon: LogIn },
  DOCUMENT_UPLOADED: { verb: 'uploaded', label: 'Document uploaded', icon: CloudUpload },
  DOCUMENT_RENEWED: { verb: 'uploaded a renewal of', label: 'Renewal uploaded', icon: RefreshCw },
  DOCUMENT_SUBMITTED: { verb: 'submitted for approval', label: 'Submitted for approval', icon: Send },
  DOCUMENT_APPROVED: { verb: 'approved', label: 'Approved', icon: CircleCheck },
  SUPPLIER_COSIGNED: { verb: 'co-signed as supplier for', label: 'Supplier Co-Signed', icon: CircleCheck },
  DOCUMENT_REJECTED: { verb: 'rejected', label: 'Rejected', icon: CircleX, tone: 'bad' },
  DOCUMENT_REVOKED: { verb: 'revoked', label: 'Revoked', icon: Ban, tone: 'dim' },
  DOCUMENT_VERIFIED: { verb: 'verified a file against', label: 'File verified', icon: Fingerprint },
  DOCUMENT_DOWNLOADED: { verb: 'downloaded', label: 'Downloaded', icon: Download },
  REMINDER_SENT: { verb: 'sent an expiry reminder for', label: 'Expiry reminder sent', icon: Bell, tone: 'warn' },
  FINGERPRINT_REGISTERED: { verb: 'registered the fingerprint of', label: 'Fingerprint registered on ledger', icon: Link2, tone: 'dim' },
};

export function actionMeta(action) {
  return ACTIONS[action] || { verb: titleCase(action).toLowerCase(), label: titleCase(action), icon: CircleCheck };
}

/** One human-readable line for the details_json of an event. */
export function detailLine(action, details = {}) {
  const bits = [];
  if (details.version) bits.push(`Version ${details.version}`);
  if (details.fileName) bits.push(details.fileName);
  if (details.reason) bits.push(`Reason: ${details.reason}`);
  if (details.comments) bits.push(`Comment: ${details.comments}`);
  if (details.hashIntegrity) bits.push(details.hashIntegrity === 'MATCH' ? 'Fingerprint matched' : details.hashIntegrity === 'MATCH_OLD_VERSION' ? 'Matched an older version' : 'Fingerprint did not match');
  if (details.offsetDays !== undefined) bits.push(details.offsetDays === 0 ? 'On the expiry date' : `${details.offsetDays} days before expiry`);
  if (details.transactionId) bits.push(`Transaction ${details.transactionId.slice(0, 16)}…`);
  return bits.join(' · ');
}
