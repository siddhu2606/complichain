import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell, CalendarClock, CalendarX, ChartColumn, CircleCheck, CloudUpload, Files, Hourglass, Info, Table2, TriangleAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api, IS_MOCK } from '../services/api.js';
import { can, DOCUMENT_TYPES, STATUS_SETS } from '../services/status.js';
import { fmtDateTime, pct, relDays, timeAgo } from '../services/format.js';
import { Button, Card, Empty, ErrorState, Notice, PageHead, Spinner, Toggle, useAsync } from '../components/ui.jsx';
import ExpiryChart, { ExpiryTable } from '../components/ExpiryChart.jsx';
import { actionMeta } from '../components/events.jsx';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function tone(p) {
  return p >= 60 ? '' : p >= 40 ? 'warn' : 'bad';
}

function Tile({ to, icon: Icon, tone: t = '', label, value, foot }) {
  return (
    <Link to={to} className="card tile rise">
      <span className={`ico ${t}`}>
        <Icon size={17} />
      </span>
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      <span className="foot">{foot}</span>
    </Link>
  );
}

function SegBlock({ title, hint, kind, counts, linkFor }) {
  const meta = STATUS_SETS[kind];
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const summary = Object.keys(meta)
    .map((k) => `${meta[k].label} ${counts[k]}`)
    .join(', ');
  return (
    <div className="seg-block">
      <div className="seg-title">
        <strong>{title}</strong>
        <span>{hint}</span>
      </div>
      <div className="seg" role="img" aria-label={`${title}: ${summary}`}>
        {total === 0 ? <i className="m-neutral" style={{ flexGrow: 1 }} /> : Object.keys(meta).map((k) => (counts[k] > 0 ? <i key={k} className={`m-${meta[k].tone}`} style={{ flexGrow: counts[k] }} title={`${meta[k].label}: ${counts[k]}`} /> : null))}
      </div>
      <div className="seg-legend">
        {Object.keys(meta).map((k) => (
          <Link key={k} to={linkFor(k)}>
            <i className={`swatch m-${meta[k].tone}`} />
            {meta[k].label} <strong className="num">{counts[k]}</strong>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const location = useLocation();
  const [departmentId, setDepartmentId] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [view, setView] = useState('chart');
  const [showAll, setShowAll] = useState(false);
  const allDepts = can(user, 'viewAllDepartments');

  const depts = useAsync(() => api.listDepartments(), []);
  const { data, error, loading, reload } = useAsync(() => api.getDashboard({ departmentId, documentType }), [departmentId, documentType, location.state && location.state.reset]);

  const docsLink = (extra = {}) => {
    const p = new URLSearchParams({ ...(departmentId && { departmentId }), ...(documentType && { documentType }), ...extra });
    const s = p.toString();
    return `/documents${s ? `?${s}` : ''}`;
  };

  const head = (
    <PageHead title={`${greeting()}, ${user.name.split(' ')[0]}`} subtitle={allDepts ? 'Compliance position across every department, as of now.' : `Compliance position for ${user.departmentName}, as of now.`}>
      <Link to="/reports" className="btn">
        <ChartColumn size={15} /> Reports
      </Link>
      {can(user, 'upload') && (
        <Link to="/documents/new" className="btn primary">
          <CloudUpload size={15} /> Upload document
        </Link>
      )}
    </PageHead>
  );

  if (!data && loading) return <>{head}<Spinner /></>;
  if (!data && error) return <>{head}<ErrorState error={error} onRetry={reload} /></>;

  const { totals, approval, blockchain, expiry } = data;
  const ready = pct(totals.auditReady, totals.documents);
  const approvedExpired = approval.APPROVED - totals.auditReady;
  const gaps = [
    [approvedExpired, 'approved but expired'],
    [approval.PENDING_APPROVAL, 'pending approval'],
    [approval.DRAFT, 'in draft'],
    [approval.REJECTED, 'rejected'],
    [approval.REVOKED, 'revoked'],
  ].filter(([n]) => n > 0);
  const attention = showAll ? data.attention : data.attention.slice(0, 4);

  return (
    <>
      {head}

      <div className="filters no-print">
        {allDepts && (
          <select className="select" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} aria-label="Department">
            <option value="">All departments</option>
            {(depts.data || []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        )}
        <select className="select" value={documentType} onChange={(e) => setDocumentType(e.target.value)} aria-label="Document type">
          <option value="">All document types</option>
          {Object.entries(DOCUMENT_TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {(departmentId || documentType) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDepartmentId('');
              setDocumentType('');
            }}
          >
            Clear filters
          </Button>
        )}
        <span className="muted small" style={{ marginLeft: 'auto' }}>
          Updated {fmtDateTime(data.generatedAt)}
        </span>
      </div>

      {error && <div style={{ marginBottom: 16 }}><ErrorState error={error} onRetry={reload} /></div>}

      <div className={loading ? 'stale' : ''}>
        <div className="kpis">
          <section className="card hero rise" aria-label="Audit readiness">
            <span className="label">Audit-ready documents</span>
            <span className="value">
              {ready}
              <small>%</small>
            </span>
            <div className={`meter ${tone(ready)}`} role="img" aria-label={`${ready}% audit-ready`}>
              <i style={{ width: `${ready}%` }} />
            </div>
            <p className="explain">
              <strong>
                {totals.auditReady} of {totals.documents}
              </strong>{' '}
              documents are approved and not expired.
              {gaps.length > 0 && <> The rest: {gaps.map(([n, t]) => `${n} ${t}`).join(' · ')}.</>}
            </p>
          </section>
          <Tile to={docsLink()} icon={Files} label="Total documents" value={totals.documents} foot={`${data.departments.length} department${data.departments.length === 1 ? '' : 's'}`} />
          <Tile to="/approvals" icon={Hourglass} tone={approval.PENDING_APPROVAL ? 'warn' : ''} label="Pending approval" value={approval.PENDING_APPROVAL} foot="Waiting for a decision" />
          <Tile to="/renewals?tab=expiring" icon={CalendarClock} tone={expiry.EXPIRING ? 'warn' : ''} label="Expiring in 30 days" value={expiry.EXPIRING} foot="Renewal should be under way" />
          <Tile to="/renewals?tab=expired" icon={CalendarX} tone={expiry.EXPIRED ? 'bad' : ''} label="Expired" value={expiry.EXPIRED} foot="Past their expiry date" />
        </div>

        <div className="grid g-3-2" style={{ marginBottom: 16 }}>
          <Card
            title="Expiry timeline"
            subtitle="Documents reaching their expiry date in each of the next 12 months"
            right={
              <Toggle
                label="View"
                value={view}
                onChange={setView}
                options={[
                  { id: 'chart', label: 'Chart', icon: ChartColumn },
                  { id: 'table', label: 'Table', icon: Table2 },
                ]}
              />
            }
            flush={view === 'table'}
            fill={view === 'chart'}
          >
            {view === 'chart' ? <ExpiryChart data={data.expiryByMonth} /> : <ExpiryTable data={data.expiryByMonth} />}
          </Card>

          <Card title="Needs attention" subtitle="Flagged by plain rules. Each flag shows why." right={data.attention.length > 0 && <span className="tag">{data.attention.length} open</span>} flush>
            {data.attention.length === 0 ? (
              <Empty icon={CircleCheck} title="Nothing needs attention">
                No expiries, overdue approvals or failed registrations in this view.
              </Empty>
            ) : (
              <ul className="list">
                {attention.map((a) => (
                  <li key={a.documentId}>
                    <span className={`dot ${a.level === 'HIGH' ? 'bad' : a.level === 'MEDIUM' ? 'warn' : ''}`}>{a.level === 'LOW' ? <Info size={15} /> : <TriangleAlert size={15} />}</span>
                    <div style={{ minWidth: 0 }}>
                      <span className={`level ${a.level}`}>{a.level === 'HIGH' ? 'High' : a.level === 'MEDIUM' ? 'Medium' : 'Low'}</span>
                      <div>
                        <Link className="row-link" to={`/documents/${a.documentId}`}>
                          {a.title}
                        </Link>
                      </div>
                      <div className="meta">{a.reasons.join('. ')}.</div>
                    </div>
                  </li>
                ))}
                {data.attention.length > 4 && (
                  <li style={{ justifyContent: 'center', padding: 8 }}>
                    <Button variant="ghost" size="sm" onClick={() => setShowAll((s) => !s)}>
                      {showAll ? 'Show fewer' : `Show all ${data.attention.length}`}
                    </Button>
                  </li>
                )}
              </ul>
            )}
          </Card>
        </div>

        <div className="grid g-2" style={{ marginBottom: 16 }}>
          <Card title="Status breakdown" subtitle="Three separate statuses. They are never merged into one.">
            <SegBlock title="Approval" hint="decided by reviewers" kind="approval" counts={approval} linkFor={(k) => docsLink({ approvalStatus: k })} />
            <SegBlock title="Expiry" hint="derived from the expiry date" kind="expiry" counts={expiry} linkFor={(k) => docsLink({ expiryState: k })} />
            <SegBlock title="Ledger registration" hint="reported by Team B's blockchain adapter" kind="blockchain" counts={blockchain} linkFor={(k) => docsLink({ blockchainStatus: k })} />
            {IS_MOCK && (
              <div style={{ marginTop: 14 }}>
                <Notice>Ledger values shown here are sample data. This dashboard only displays what the adapter reports; it does not register or check anything on the ledger itself.</Notice>
              </div>
            )}
          </Card>

          <Card title="Readiness by department" subtitle="Share of each department's documents that are approved and not expired" fill>
            {data.departments.length === 0 ? (
              <Empty icon={Files} title="No documents in this view" />
            ) : (
              <div className="meter-list fill">
                {data.departments.map((d) => {
                  const p = pct(d.auditReady, d.total);
                  return (
                    <div className="meter-row" key={d.id}>
                      <Link className="name" to={docsLink({ departmentId: d.id })} title={d.name}>
                        <span>{d.name}</span>
                        <span className="sub">{[[d.pending, 'pending'], [d.expiring, 'expiring'], [d.expired, 'expired']].filter(([n]) => n > 0).map(([n, t]) => `${n} ${t}`).join(' · ') || 'Nothing outstanding'}</span>
                      </Link>
                      <div className={`meter ${tone(p)}`} role="img" aria-label={`${d.name}: ${p}% audit-ready`}>
                        <i style={{ width: `${p}%` }} />
                      </div>
                      <span className="fig num">
                        <strong>{p}%</strong> · {d.auditReady} of {d.total}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        <div className="grid g-2">
          <Card title="Upcoming reminders" subtitle="Sent by a scheduled job on the backend, once each" right={<Link to="/renewals" className="btn sm">All renewals</Link>} flush>
            {data.upcomingReminders.length === 0 ? (
              <Empty icon={Bell} title="No reminders scheduled" />
            ) : (
              <ul className="list">
                {data.upcomingReminders.map((n) => (
                  <li key={n.id}>
                    <span className="dot">
                      <Bell size={15} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <Link className="row-link" to={`/documents/${n.documentId}`}>
                        {n.documentTitle}
                      </Link>
                      <div className="meta">{n.offsetDays === 0 ? 'Expiry-day reminder' : `${n.offsetDays}-day reminder`}</div>
                    </div>
                    <div className="end">
                      {fmtDateTime(n.scheduledAt).split(',')[0]}
                      <br />
                      {relDays(Math.ceil((new Date(n.scheduledAt).getTime() - Date.now()) / 86400000))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Recent activity" subtitle="Latest application events" right={can(user, 'viewAudit') && <Link to="/audit" className="btn sm">Audit trail</Link>} flush>
            {data.recentEvents.length === 0 ? (
              <Empty icon={Files} title="No activity yet" />
            ) : (
              <ul className="list">
                {data.recentEvents.map((e) => {
                  const m = actionMeta(e.action);
                  return (
                    <li key={e.id}>
                      <span className={`dot ${m.tone || ''}`}>
                        <m.icon size={15} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ color: 'var(--ink)' }}>{e.actorName}</strong> {m.verb}{' '}
                        {e.documentId && (
                          <Link className="row-link" to={`/documents/${e.documentId}`}>
                            {e.documentTitle}
                          </Link>
                        )}
                      </div>
                      <div className="end nowrap">{timeAgo(e.timestamp)}</div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
