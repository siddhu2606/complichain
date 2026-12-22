import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck, Ban, ChevronLeft, CircleCheck, CircleX, Download, Fingerprint, QrCode, RefreshCw, Send, TriangleAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api, IS_MOCK } from '../services/api.js';
import { can, DOCUMENT_TYPES } from '../services/status.js';
import { downloadBlob, fileSize, fmtDate, fmtDateTime, relDays, shortHash } from '../services/format.js';
import { Button, Card, Empty, ErrorState, HashBox, Notice, PageHead, Spinner, Tabs, useAsync, useToast } from '../components/ui.jsx';
import StatusChip from '../components/StatusChip.jsx';
import DecisionModal from '../components/DecisionModal.jsx';
import { actionMeta, detailLine } from '../components/events.jsx';

const LEDGER_NOTE = {
  NOT_SUBMITTED: 'This version has not been sent to the ledger.',
  PENDING: 'Sent to the ledger. No confirmed outcome yet.',
  REGISTERED: 'This fingerprint is recorded in the MST registry.',
  FAILED: 'The last registration attempt failed. It can be retried safely.',
  UNKNOWN: 'The outcome of the last attempt is not known. Do not treat this as registered.',
};

const REMINDER_TONE = { SENT: 'good', SCHEDULED: 'neutral', FAILED: 'bad', CANCELLED: 'dim' };

export default function DocumentDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState('history');
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState('');
  const [qr, setQr] = useState(null);
  const [qrError, setQrError] = useState('');

  const { data: doc, error, loading, reload } = useAsync(() => api.getDocument(id), [id]);
  const history = useAsync(() => api.getHistory(id), [id]);
  useEffect(() => {
    if (!doc || doc.approvalStatus !== 'APPROVED' || IS_MOCK) {
      setQr(null);
      setQrError('');
      return;
    }
    setQr(null);
    setQrError('');
    let active = true;
    api.getDocumentQr(id)
      .then((value) => { if (active) setQr(value); })
      .catch((err) => { if (active) setQrError(err.message); });
    return () => { active = false; };
  }, [doc && doc.approvalStatus, doc && doc.sha256Hash, id]);

  const refresh = () => {
    reload();
    history.reload();
  };

  if (!doc && loading) return <Spinner />;
  if (!doc && error) return <ErrorState error={error} onRetry={reload} />;

  const canDecide = can(user, 'decide') && doc.approvalStatus === 'PENDING_APPROVAL';
  const ownUpload = doc.uploadedBy === user.id;
  const canSubmit = can(user, 'upload') && ['DRAFT', 'REJECTED'].includes(doc.approvalStatus);
  const canRenew = can(user, 'upload') && ['APPROVED', 'REJECTED'].includes(doc.approvalStatus);
  const canRevoke = can(user, 'revoke') && doc.approvalStatus === 'APPROVED';
  const canCoSign = !IS_MOCK &&
    doc.documentType === 'COA' &&
    doc.approvalStatus === 'PENDING_APPROVAL' &&
    !doc.supplierCoSigned &&
    (user.role === 'SUPPLIER' || can(user, 'decide'));
  const lastDecision = doc.approvals.find((a) => a.versionNumber === doc.versionNumber);

  const submit = async () => {
    setBusy('submit');
    try {
      await api.submitDocument(id);
      toast('Sent for approval');
      refresh();
    } catch (err) {
      toast(err.message, 'bad');
    }
    setBusy('');
  };

  const download = async (versionId) => {
    setBusy(`dl-${versionId || 'current'}`);
    try {
      const { blob, fileName } = await api.downloadDocument(id, versionId);
      downloadBlob(blob, fileName);
      history.reload();
    } catch (err) {
      toast(err.message, 'bad');
    }
    setBusy('');
  };

  const cosign = async () => {
    setBusy('cosign');
    try {
      await api.supplierCosign(id);
      toast('Supplier co-sign recorded on MST');
      refresh();
    } catch (err) {
      toast(err.message, 'bad');
    }
    setBusy('');
  };

  return (
    <>
      <PageHead
        crumb={
          <Link className="crumb" to="/documents">
            <ChevronLeft size={14} /> Documents
          </Link>
        }
        title={doc.title}
        subtitle={`${DOCUMENT_TYPES[doc.documentType]} · ${doc.departmentName} · ${doc.versionLabel || `v${doc.versionNumber}.0`}`}
      >
        <Button icon={Download} busy={busy === 'dl-current'} onClick={() => download()}>
          Download
        </Button>
        <Link className="btn" to={`/verify-record?doc=${doc.id}`}>
          <Fingerprint size={15} /> Verify a file
        </Link>
        {canRenew && (
          <Link className="btn" to={`/documents/new?renew=${doc.id}`}>
            <RefreshCw size={15} /> Renew
          </Link>
        )}
        {canCoSign && (
          <Button icon={BadgeCheck} busy={busy === 'cosign'} onClick={cosign}>
            Simulate Supplier Co-Sign
          </Button>
        )}
        {canSubmit && (
          <Button variant="primary" icon={Send} busy={busy === 'submit'} onClick={submit}>
            {doc.approvalStatus === 'REJECTED' ? 'Resubmit for approval' : 'Send for approval'}
          </Button>
        )}
        {canRevoke && (
          <Button variant="danger" icon={Ban} onClick={() => setAction('revoke')}>
            Revoke
          </Button>
        )}
        {canDecide && (
          <>
            <Button variant="danger" icon={CircleX} onClick={() => setAction('reject')}>
              Reject
            </Button>
            <Button variant="primary" icon={CircleCheck} onClick={() => setAction('approve')} disabled={ownUpload} title={ownUpload ? 'You uploaded this document, so someone else has to approve it' : undefined}>
              Approve
            </Button>
          </>
        )}
      </PageHead>

      <div className={`stack${loading ? ' stale' : ''}`}>
        {doc.attention && (
          <Notice tone={doc.attention.level === 'HIGH' ? 'bad' : 'warn'} icon={TriangleAlert} title={`${doc.attention.level === 'HIGH' ? 'High' : doc.attention.level === 'MEDIUM' ? 'Medium' : 'Low'} priority:`}>
            {doc.attention.reasons.join('. ')}.
          </Notice>
        )}
        {doc.documentType === 'COA' && doc.supplierCoSigned && (
          <Notice tone="good" icon={BadgeCheck} title="Supplier Co-Sign Recorded on MST">
            Wallet {doc.supplierWallet || doc.entityAddress || '—'} recorded a co-sign for this CoA.
            {doc.supplierTxHash && <> <a href={doc.supplierExplorerUrl || `https://testnet.mstscan.com/tx/${doc.supplierTxHash}`} target="_blank" rel="noreferrer">View co-sign transaction</a>.</>}
          </Notice>
        )}
        {doc.approvalStatus === 'APPROVED' && (
          <Card title="QR verification" subtitle="Inspectors can scan this code to open the public, no-login hash verification page.">
            {qrError ? (
              <Notice tone="bad">{qrError}</Notice>
            ) : !qr ? (
              <span className="muted small">Preparing verification code…</span>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
                <img src={qr.dataUrl} alt="QR code for public document verification" width="180" height="180" />
                <div className="stack" style={{ gap: 8 }}>
                  <span className="mono small">{doc.sha256Hash}</span>
                  <a className="btn" href={qr.dataUrl} download={`complichain-${doc.id}-verification-qr.png`}>
                    <Download size={15} /> Download verification QR
                  </a>
                  <a href={qr.url} target="_blank" rel="noreferrer">
                    <QrCode size={14} /> Open mobile verification link
                  </a>
                </div>
              </div>
            )}
          </Card>
        )}
        {lastDecision && lastDecision.decision !== 'APPROVED' && lastDecision.comments && (
          <Notice tone={lastDecision.decision === 'REJECTED' ? 'bad' : 'warn'} title={`${lastDecision.decision === 'REJECTED' ? 'Rejected' : 'Revoked'} by ${lastDecision.approverName}:`}>
            {lastDecision.comments}
          </Notice>
        )}

        <div className="status-trio">
          <div className="status-cell">
            <span className="k">Approval</span>
            <StatusChip kind="approval" value={doc.approvalStatus} large />
            <div className="d">{lastDecision ? `${lastDecision.approverName}, ${fmtDateTime(lastDecision.decidedAt)}` : doc.submittedAt ? `Submitted ${fmtDateTime(doc.submittedAt)}` : 'Not yet submitted for review.'}</div>
          </div>
          <div className="status-cell">
            <span className="k">Expiry</span>
            <StatusChip kind="expiry" value={doc.expiryState} large />
            <div className="d">{doc.expiryDate ? `${doc.daysToExpiry < 0 ? 'Expired' : 'Expires'} ${fmtDate(doc.expiryDate)} (${relDays(doc.daysToExpiry)})` : 'No expiry date recorded.'}</div>
          </div>
          <div className="status-cell">
            <span className="k">Ledger registration</span>
            <StatusChip kind="blockchain" value={doc.blockchainStatus} large />
            <div className="d">
              {LEDGER_NOTE[doc.blockchainStatus]}
              {IS_MOCK && ' (Sample ledger value in mock mode.)'}
            </div>
          </div>
        </div>

        <div className="grid g-side">
          <div className="stack">
            <Card title="Details">
              <dl className="defs">
                <div>
                  <dt>Issued by</dt>
                  <dd>{doc.issuerName || '—'}</dd>
                </div>
                <div>
                  <dt>Issuer organisation ID</dt>
                  <dd className="mono">{doc.issuerOrgId}</dd>
                </div>
                <div>
                  <dt>Supplier/entity wallet</dt>
                  <dd className="mono">{doc.entityAddress || '—'}</dd>
                </div>
                {doc.documentType === 'COA' && (
                  <div>
                    <dt>Supplier co-sign wallet</dt>
                    <dd className="mono">{doc.supplierWallet || 'Not co-signed'}</dd>
                  </div>
                )}
                <div>
                  <dt>Batch / license / record ID</dt>
                  <dd>{doc.batchId || '—'}</dd>
                </div>
                <div>
                  <dt>Issue date</dt>
                  <dd>{fmtDate(doc.issueDate)}</dd>
                </div>
                <div>
                  <dt>Expiry date</dt>
                  <dd>{fmtDate(doc.expiryDate)}</dd>
                </div>
                <div>
                  <dt>Uploaded by</dt>
                  <dd>
                    {doc.uploadedByName}, {fmtDateTime(doc.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt>File</dt>
                  <dd>
                    {doc.fileName} · {fileSize(doc.fileSize)}
                  </dd>
                </div>
                <div className="wide">
                  <dt>SHA-256 fingerprint of version {doc.versionNumber}</dt>
                  <dd style={{ marginTop: 6 }}>
                    <HashBox value={doc.sha256Hash} />
                  </dd>
                </div>
                <div className="wide">
                  <dt>Document ID</dt>
                  <dd className="mono">{doc.id}</dd>
                </div>
                {doc.explorerUrl && (
                  <div className="wide">
                    <dt>Latest MST transaction</dt>
                    <dd>
                      <a href={doc.explorerUrl} target="_blank" rel="noreferrer">{doc.txHash}</a>
                    </dd>
                  </div>
                )}
              </dl>
            </Card>

            <Card flush>
              <div style={{ padding: '6px 18px 0' }}>
                <Tabs
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    { id: 'history', label: 'History', count: history.data ? history.data.items.length : undefined },
                    { id: 'decisions', label: 'Decisions', count: doc.approvals.length },
                    { id: 'reminders', label: 'Reminders', count: doc.notifications.length },
                  ]}
                />
              </div>
              <div style={{ padding: '0 18px 18px' }}>
                {tab === 'history' &&
                  (history.error && !history.data ? (
                    <ErrorState error={history.error} onRetry={history.reload} />
                  ) : !history.data ? (
                    <Spinner />
                  ) : (
                    <>
                      <ol className="timeline">
                        {history.data.items.map((h) => {
                          const m = actionMeta(h.action);
                          const line = detailLine(h.action, h.details);
                          return (
                            <li key={h.id} className={h.source === 'LEDGER' ? 'ledger' : ''}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span className="what">{m.label}</span>
                                <span className={`tag${h.source === 'LEDGER' ? ' ledger' : ''}`}>
                                  {h.source === 'LEDGER' ? 'Ledger' : 'Application'}
                                  {h.sample ? ' · sample' : ''}
                                </span>
                              </div>
                              <div className="when">
                                {h.actorName} · {fmtDateTime(h.timestamp)}
                              </div>
                              {line && <div className="small" style={{ marginTop: 2 }}>{line}</div>}
                            </li>
                          );
                        })}
                      </ol>
                      <p className="muted small" style={{ marginTop: 14 }}>
                        Entries are labelled by where they come from. Application entries are this system's own log; ledger entries link to MST transactions.
                      </p>
                    </>
                  ))}

                {tab === 'decisions' &&
                  (doc.approvals.length === 0 ? (
                    <Empty icon={CircleCheck} title="No decisions yet">
                      Approvals, rejections and revocations will be listed here.
                    </Empty>
                  ) : (
                    <ol className="timeline">
                      {doc.approvals.map((a) => (
                        <li key={a.id}>
                          <div className="what">
                            {a.decision === 'APPROVED' ? 'Approved' : a.decision === 'REJECTED' ? 'Rejected' : 'Revoked'} · version {a.versionNumber}
                          </div>
                          <div className="when">
                            {a.approverName} · {fmtDateTime(a.decidedAt)}
                          </div>
                          {a.comments && <div className="small" style={{ marginTop: 2 }}>{a.comments}</div>}
                        </li>
                      ))}
                    </ol>
                  ))}

                {tab === 'reminders' &&
                  (doc.notifications.length === 0 ? (
                    <Empty icon={RefreshCw} title="No reminders">
                      Reminders are scheduled once a document is sent for approval.
                    </Empty>
                  ) : (
                    <div className="table-wrap" style={{ margin: '0 -18px' }}>
                      <table className="table compact">
                        <thead>
                          <tr>
                            <th>Reminder</th>
                            <th>Version</th>
                            <th>Scheduled</th>
                            <th>Sent</th>
                            <th>Status</th>
                            <th className="r">Retries</th>
                          </tr>
                        </thead>
                        <tbody>
                          {doc.notifications.map((n) => (
                            <tr key={n.id}>
                              <td>{n.offsetDays === 0 ? 'On expiry date' : `${n.offsetDays} days before`}</td>
                              <td>v{n.versionNumber}</td>
                              <td className="nowrap">{fmtDateTime(n.scheduledAt)}</td>
                              <td className="nowrap">{n.sentAt ? fmtDateTime(n.sentAt) : '—'}</td>
                              <td>
                                <span className={`chip ${REMINDER_TONE[n.status]}`}>{n.status[0] + n.status.slice(1).toLowerCase()}</span>
                              </td>
                              <td className="r num">{n.retryCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
              </div>
            </Card>
          </div>

          <Card title="Versions" subtitle="A renewal adds a version. Old fingerprints are never overwritten.">
            <ol className="timeline">
              {doc.versions.map((v) => (
                <li key={v.id}>
                  <div className="what">
                    Version {v.versionNumber}
                    {v.versionNumber === doc.versionNumber && (
                      <span className="tag" style={{ marginLeft: 8 }}>
                        Current
                      </span>
                    )}
                  </div>
                  <div className="when">
                    Uploaded {fmtDateTime(v.createdAt)}
                    <br />
                    Valid {fmtDate(v.issueDate)} to {fmtDate(v.expiryDate)}
                  </div>
                  <div className="mono small" title={v.sha256Hash} style={{ marginTop: 3 }}>
                    {shortHash(v.sha256Hash, 12, 8)}
                  </div>
                  <div className="small muted file-name" style={{ marginTop: 3 }}>
                    {v.fileName} · {fileSize(v.fileSize)}
                  </div>
                  <Button size="sm" icon={Download} busy={busy === `dl-${v.id}`} onClick={() => download(v.id)} style={{ marginTop: 8 }}>
                    Download v{v.versionNumber}
                  </Button>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <details className="muted small" style={{ marginTop: 16 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 650 }}>Testnet &amp; Architecture Note</summary>
        <div style={{ padding: '8px 0' }}>
          <p>Transactions show which wallet signed a registry action. Demo wallets are managed by the backend; wallet attribution alone does not establish a person's identity or independently verify a supplier organization.</p>
          <p>CompliChain stores document files and operational metadata locally. This prototype demonstrates a workflow and is not a validated Part 11 electronic-record system.</p>
        </div>
      </details>

      <DecisionModal
        action={action}
        doc={doc}
        onClose={() => setAction(null)}
        onDone={() => {
          setAction(null);
          refresh();
        }}
      />
    </>
  );
}
