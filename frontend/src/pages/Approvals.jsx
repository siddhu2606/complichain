import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, CircleX, ClipboardCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { can, DOCUMENT_TYPES } from '../services/status.js';
import { fmtDate, fmtDateTime, relDays, shortHash } from '../services/format.js';
import { Button, Card, Empty, ErrorState, Notice, PageHead, Spinner, Tabs, useAsync } from '../components/ui.jsx';
import StatusChip from '../components/StatusChip.jsx';
import DecisionModal from '../components/DecisionModal.jsx';

const TARGET_DAYS = 5;

function waitedDays(iso) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

export default function Approvals() {
  const { user } = useAuth();
  const [tab, setTab] = useState('queue');
  const [modal, setModal] = useState({ action: null, doc: null });
  const decide = can(user, 'decide');

  const queue = useAsync(() => api.listDocuments({ approvalStatus: 'PENDING_APPROVAL', pageSize: 100, sort: 'submitted' }), []);
  const rejected = useAsync(() => api.listDocuments({ approvalStatus: 'REJECTED', pageSize: 100, sort: 'recent' }), []);
  const reloadAll = () => {
    queue.reload();
    rejected.reload();
  };

  const active = tab === 'queue' ? queue : rejected;

  return (
    <>
      <PageHead title="Approvals" subtitle={decide ? 'Review what departments have submitted. Approve it, or reject it with a reason the uploader can act on.' : 'Documents waiting for a compliance officer to decide.'} />

      {!decide && (
        <div style={{ marginBottom: 16 }}>
          <Notice>You can follow the queue here. Only compliance officers and administrators can approve or reject.</Notice>
        </div>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'queue', label: 'Waiting for decision', count: queue.data ? queue.data.total : undefined },
          { id: 'rejected', label: 'Rejected, awaiting re-upload', count: rejected.data ? rejected.data.total : undefined },
        ]}
      />

      {active.error && !active.data ? (
        <ErrorState error={active.error} onRetry={active.reload} />
      ) : !active.data ? (
        <Spinner />
      ) : active.data.total === 0 ? (
        <Card>
          <Empty icon={ClipboardCheck} title={tab === 'queue' ? 'The queue is clear' : 'Nothing rejected'}>
            {tab === 'queue' ? 'Every submitted document has a decision.' : 'No rejected documents are waiting on their uploaders.'}
          </Empty>
        </Card>
      ) : (
        <div className={`stack${active.loading ? ' stale' : ''}`}>
          {active.data.items.map((d) => {
            const waited = d.submittedAt ? waitedDays(d.submittedAt) : 0;
            const own = d.uploadedBy === user.id;
            return (
              <Card key={d.id}>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                  <div style={{ flex: '1 1 380px', minWidth: 0 }}>
                    <Link className="doc-title" style={{ fontSize: 15 }} to={`/documents/${d.id}`}>
                      {d.title}
                    </Link>
                    <div className="doc-sub">
                      {DOCUMENT_TYPES[d.documentType]} · {d.departmentName} · issued by {d.issuerName}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0 8px' }}>
                      <StatusChip kind="approval" value={d.approvalStatus} />
                      <StatusChip kind="expiry" value={d.expiryState} />
                      {d.versionNumber > 1 && <span className="tag">Renewal · v{d.versionNumber}</span>}
                    </div>
                    <div className="small muted">
                      Uploaded by <strong style={{ color: 'var(--ink-2)' }}>{d.uploadedByName}</strong>
                      {d.submittedAt && <> · submitted {fmtDateTime(d.submittedAt)}</>} · valid {fmtDate(d.issueDate)} to {fmtDate(d.expiryDate)} ({relDays(d.daysToExpiry)})
                    </div>
                    <div className="small muted mono" title={d.sha256Hash} style={{ marginTop: 3 }}>
                      sha256 {shortHash(d.sha256Hash, 16, 10)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10, marginLeft: 'auto' }}>
                    {tab === 'queue' && (
                      <span className={`chip ${waited >= TARGET_DAYS ? 'warn' : 'neutral'}`}>
                        {waited === 0 ? 'Submitted today' : `Waiting ${waited} day${waited === 1 ? '' : 's'}`}
                        {waited >= TARGET_DAYS ? ` · past ${TARGET_DAYS}-day target` : ''}
                      </span>
                    )}
                    {tab === 'queue' && decide ? (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <Button variant="danger" icon={CircleX} onClick={() => setModal({ action: 'reject', doc: d })}>
                          Reject
                        </Button>
                        <Button variant="primary" icon={CircleCheck} disabled={own} title={own ? 'You uploaded this document, so someone else has to approve it' : undefined} onClick={() => setModal({ action: 'approve', doc: d })}>
                          Approve
                        </Button>
                      </div>
                    ) : (
                      <Link className="btn sm" to={`/documents/${d.id}`}>
                        Open document
                      </Link>
                    )}
                    {tab === 'queue' && decide && own && <span className="small muted">You uploaded this one.</span>}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <DecisionModal
        action={modal.action}
        doc={modal.doc}
        onClose={() => setModal({ action: null, doc: null })}
        onDone={() => {
          setModal({ action: null, doc: null });
          reloadAll();
        }}
      />
    </>
  );
}
