import { Link, useSearchParams } from 'react-router-dom';
import { CalendarCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { can } from '../services/status.js';
import { fmtDate, fmtDateTime, relDays } from '../services/format.js';
import { Card, Empty, ErrorState, Notice, PageHead, Spinner, Tabs, useAsync } from '../components/ui.jsx';
import StatusChip from '../components/StatusChip.jsx';

const TABS = [
  { id: 'expired', label: 'Expired', test: (d) => d.daysToExpiry < 0 },
  { id: 'expiring', label: 'Expiring in 30 days', test: (d) => d.daysToExpiry >= 0 && d.daysToExpiry <= 30 },
  { id: 'soon', label: '31 to 90 days', test: (d) => d.daysToExpiry > 30 && d.daysToExpiry <= 90 },
  { id: 'later', label: 'Later', test: (d) => d.daysToExpiry > 90 },
];

function ReminderCell({ reminders }) {
  const failed = reminders.find((r) => r.status === 'FAILED');
  const sent = reminders.filter((r) => r.status === 'SENT');
  const next = reminders.find((r) => r.status === 'SCHEDULED');
  return (
    <div className="small">
      {failed && (
        <div>
          <span className="chip bad">Failed after {failed.retryCount} retries</span>
        </div>
      )}
      {next ? (
        <div>
          Next: {next.offsetDays === 0 ? 'on expiry date' : `${next.offsetDays}-day reminder`}, {fmtDateTime(next.scheduledAt).split(',')[0]}
        </div>
      ) : (
        !failed && <div>No more reminders scheduled</div>
      )}
      <div className="muted">
        {sent.length} of {reminders.filter((r) => r.status !== 'CANCELLED').length} sent
      </div>
    </div>
  );
}

export default function Renewals() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const { data, error, loading, reload } = useAsync(() => api.listRenewals(), []);

  if (!data && loading) return <Spinner />;
  if (!data && error) return <ErrorState error={error} onRetry={reload} />;

  const groups = Object.fromEntries(TABS.map((t) => [t.id, data.filter(t.test)]));
  const fallback = groups.expired.length ? 'expired' : groups.expiring.length ? 'expiring' : 'soon';
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : fallback;
  const rows = groups[tab];

  return (
    <>
      <PageHead title="Expiry & renewals" subtitle="What has lapsed, what is about to, and which reminders have gone out. Renewing adds a new version and keeps the old one on record." />

      <Tabs value={tab} onChange={(id) => setParams({ tab: id }, { replace: true })} tabs={TABS.map((t) => ({ id: t.id, label: t.label, count: groups[t.id].length }))} />

      <Card flush className={loading ? 'stale' : ''}>
        {rows.length === 0 ? (
          <Empty icon={CalendarCheck} title={tab === 'expired' ? 'Nothing has expired' : 'Nothing in this window'}>
            {tab === 'expired' ? 'Every tracked document is within its validity period.' : 'No tracked documents expire in this period.'}
          </Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Expiry date</th>
                  <th>Expiry</th>
                  <th>Approval</th>
                  <th>Reminders</th>
                  <th className="r">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id}>
                    <td style={{ maxWidth: 340 }}>
                      <Link className="doc-title" to={`/documents/${d.id}`}>
                        {d.title}
                      </Link>
                      <div className="doc-sub">
                        {d.departmentName} · v{d.versionNumber}
                      </div>
                    </td>
                    <td className="nowrap">
                      {fmtDate(d.expiryDate)}
                      <div className="doc-sub">{relDays(d.daysToExpiry)}</div>
                    </td>
                    <td>
                      <StatusChip kind="expiry" value={d.expiryState} />
                    </td>
                    <td>
                      <StatusChip kind="approval" value={d.approvalStatus} />
                      {d.renewalInReview && <div className="doc-sub">Renewal in review</div>}
                    </td>
                    <td>
                      <ReminderCell reminders={d.reminders} />
                    </td>
                    <td className="r">
                      {can(user, 'upload') && d.approvalStatus === 'APPROVED' ? (
                        <Link className={`btn sm${d.daysToExpiry <= 30 ? ' primary' : ''}`} to={`/documents/new?renew=${d.id}`}>
                          <RefreshCw size={13} /> Renew
                        </Link>
                      ) : (
                        <Link className="btn sm" to={`/documents/${d.id}`}>
                          Open
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div style={{ marginTop: 16 }}>
        <Notice>
          Reminders go out 60, 30 and 7 days before expiry and on the expiry date, to the document owner and department head. They are sent by a scheduled job on the backend, each one only once. The ledger does not send reminders.
        </Notice>
      </div>
    </>
  );
}
