import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ScrollText, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { can } from '../services/status.js';
import { downloadBlob, fmtUtc, toCsv } from '../services/format.js';
import { Button, Card, Empty, ErrorState, Notice, PageHead, Pager, Spinner, useAsync, useToast } from '../components/ui.jsx';
import { actionMeta, detailLine } from '../components/events.jsx';

export default function AuditTrail() {
  const { user } = useAuth();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [actorId, setActorId] = useState('');
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [exporting, setExporting] = useState(false);
  const allowed = can(user, 'viewAudit');

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(qInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [qInput]);

  const { data, error, loading, reload } = useAsync(() => (allowed ? api.listAuditEvents({ page, pageSize: 15, action, actorId, q }) : Promise.resolve(null)), [page, action, actorId, q, allowed]);

  if (!allowed) {
    return (
      <>
        <PageHead title="Audit trail" />
        <Notice tone="warn" title="Your role cannot view the audit trail.">
          Ask a compliance officer if you need an extract.
        </Notice>
      </>
    );
  }

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await api.listAuditEvents({ page: 1, pageSize: 5000, action, actorId, q });
      const rows = [['timestamp_utc', 'actor', 'action', 'document', 'document_id', 'correlation_id', 'details']];
      all.items.forEach((e) => rows.push([e.timestamp, e.actorName, e.action, e.documentTitle || '', e.documentId || '', e.correlationId, JSON.stringify(e.details || {})]));
      downloadBlob(new Blob([toCsv(rows)], { type: 'text/csv' }), `complichain-audit-events-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (err) {
      toast(err.message, 'bad');
    }
    setExporting(false);
  };

  return (
    <>
      <PageHead title="Audit trail" subtitle="Who did what, to which document, and when. Times are shown in UTC, exactly as stored.">
        <Button icon={Download} busy={exporting} onClick={exportCsv}>
          Export CSV
        </Button>
      </PageHead>

      <Notice tone="good" title="Decision integrity">
        QA decisions are anchored on-chain by a Keccak-256 commitment. The commitment can be checked when its associated off-chain reason and salt are available.
      </Notice>

      <div className="filters">
        <div className="search">
          <Search size={15} />
          <input className="input" type="search" placeholder="Search by document, person or correlation ID" value={qInput} onChange={(e) => setQInput(e.target.value)} aria-label="Search audit events" />
        </div>
        <select
          className="select"
          aria-label="Action"
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All actions</option>
          {(data ? data.actions : []).map((a) => (
            <option key={a} value={a}>
              {actionMeta(a).label}
            </option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Person"
          value={actorId}
          onChange={(e) => {
            setActorId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Everyone</option>
          {(data ? data.actors : []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
          <option value="system">System (scheduled jobs)</option>
        </select>
      </div>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Spinner />
      ) : (
        <Card flush title={`${data.total} event${data.total === 1 ? '' : 's'}`} className={loading ? 'stale' : ''}>
          {data.total === 0 ? (
            <Empty icon={ScrollText} title="No events match">
              Try a different filter or search.
            </Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time (UTC)</th>
                      <th>Person</th>
                      <th>Action</th>
                      <th>Document</th>
                      <th>Details</th>
                      <th>Correlation ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((e) => {
                      const m = actionMeta(e.action);
                      return (
                        <tr key={e.id}>
                          <td className="nowrap mono small">{fmtUtc(e.timestamp)}</td>
                          <td className="nowrap">{e.actorName}</td>
                          <td className="nowrap">
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: 'var(--ink)', fontWeight: 650 }}>
                              <m.icon size={14} /> {m.label}
                            </span>
                          </td>
                          <td style={{ maxWidth: 280 }}>{e.documentId ? <Link to={`/documents/${e.documentId}`}>{e.documentTitle || 'Deleted document'}</Link> : '—'}</td>
                          <td className="small" style={{ maxWidth: 300 }}>
                            {detailLine(e.action, e.details) || '—'}
                          </td>
                          <td className="mono small nowrap" title={e.correlationId}>
                            {e.correlationId.slice(0, 8)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
            </>
          )}
        </Card>
      )}

      <details className="muted small" style={{ marginTop: 16 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 650 }}>Testnet &amp; Architecture Note</summary>
        <div style={{ padding: '8px 0' }}>
          <p>This timeline combines application activity with MST registry events. Where a transaction reference is available, review it on MSTScan; application metadata remains in the backend's local database.</p>
          <p>The demo uses testnet wallets and is not a validated electronic-record system. Decision commitments can be verified only when the corresponding off-chain proof material is available.</p>
        </div>
      </details>
    </>
  );
}
