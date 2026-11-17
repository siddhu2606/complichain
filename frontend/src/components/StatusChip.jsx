import { Ban, CalendarCheck, CalendarClock, CalendarX, CircleCheck, CircleDashed, CircleQuestionMark, CircleX, FilePen, Hourglass, Link2, LoaderCircle, Unlink } from 'lucide-react';
import { STATUS_SETS } from '../services/status.js';

const ICONS = {
  approval: { DRAFT: FilePen, PENDING_APPROVAL: Hourglass, APPROVED: CircleCheck, REJECTED: CircleX, REVOKED: Ban },
  blockchain: { NOT_SUBMITTED: CircleDashed, PENDING: LoaderCircle, REGISTERED: Link2, FAILED: Unlink, UNKNOWN: CircleQuestionMark },
  expiry: { VALID: CalendarCheck, EXPIRING: CalendarClock, EXPIRED: CalendarX },
};

/** kind: 'approval' | 'blockchain' | 'expiry'. Always icon + label, never colour alone. */
export default function StatusChip({ kind, value, large }) {
  const meta = STATUS_SETS[kind][value] || { label: value, tone: 'neutral' };
  const Icon = ICONS[kind][value] || CircleDashed;
  return (
    <span className={`chip ${meta.tone}${large ? ' lg' : ''}`}>
      <Icon size={large ? 14 : 12.5} strokeWidth={2.3} />
      {meta.label}
    </span>
  );
}
