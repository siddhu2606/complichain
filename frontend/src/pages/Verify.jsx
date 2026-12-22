import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CircleCheck, CircleDashed, CircleX, Download, Fingerprint, TriangleAlert } from 'lucide-react';
import { api, IS_MOCK } from '../services/api.js';
import { APPROVAL_STATUS, EXPIRY_STATE } from '../services/status.js';
import { downloadBlob, fmtDate, fmtDateTime, relDays } from '../services/format.js';
import { Button, Card, ErrorState, Field, Notice, PageHead, Spinner, useAsync, useToast } from '../components/ui.jsx';
import FileDrop from '../components/FileDrop.jsx';
import StatusChip from '../components/StatusChip.jsx';

const HASH_COPY = {
  MATCH: { tone: 'good', icon: CircleCheck, head: 'Fingerprint matches', text: (r) => `The file you supplied is byte-for-byte identical to version ${r.hashIntegrity.currentVersion}, the current version on record.` },
  MATCH_OLD_VERSION: { tone: 'warn', icon: TriangleAlert, head: 'Matches an older version', text: (r) => `This file is version ${r.hashIntegrity.matchedVersion}. It has been replaced by version ${r.hashIntegrity.currentVersion}.` },
  MISMATCH: { tone: 'bad', icon: CircleX, head: 'Fingerprint does not match', text: () => 'This file differs from every version on record. It may have been edited or re-saved, or it may be a different document.' },
};

function Check({ tone, label, icon: Icon, head, children, wide }) {
  return (
    <div className={`check ${tone}${wide ? ' wide' : ''}`}>
      <div className="k">{label}</div>
      <div className="v">
        <Icon size={18} /> {head}
      </div>
      {children}
    </div>
  );
}

export default function Verify() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const docs = useAsync(() => api.listDocuments({ pageSize: 500, sort: 'title' }), []);
  const [docId, setDocId] = useState(params.get('doc') || '');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    setResult(null);
    setError('');
  }, [docId, file]);

  if (!docs.data && docs.loading) return <Spinner />;
  if (!docs.data && docs.error) return <ErrorState error={docs.error} onRetry={docs.reload} />;

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      setResult(await api.verifyDocument(docId, file));
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  const sample = async () => {
    try {
      const { blob, fileName } = await api.downloadDocument(docId);
      downloadBlob(blob, fileName);
    } catch (err) {
      toast(err.message, 'bad');
    }
  };

  const h = result && HASH_COPY[result.hashIntegrity.result];
  const approval = result && APPROVAL_STATUS[result.approvalStatus];
  const expiry = result && EXPIRY_STATE[result.expiryState];

  return (
    <>
      <PageHead title="Verify a file" subtitle="Check whether a file you have been given is the same file that was recorded here. Each result is reported separately." />

      <div className="grid g-side">
        <div className="stack">
          <Card title="1. Choose the record and the file">
            <div className="stack">
              <Field label="Document on record" htmlFor="doc">
                <select
                  id="doc"
                  className="select"
                  value={docId}
                  onChange={(e) => {
                    setDocId(e.target.value);
                    setParams(e.target.value ? { doc: e.target.value } : {}, { replace: true });
                  }}
                >
                  <option value="">Choose a document</option>
                  {docs.data.items.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title} (v{d.versionNumber})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="File to check">
                <FileDrop file={file} onFile={setFile} accept="" hint="Any file, up to 10 MB. It is fingerprinted and compared; it is not stored." />
              </Field>
              {error && <Notice tone="bad">{error}</Notice>}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                {IS_MOCK && docId && (
                  <Button icon={Download} onClick={sample}>
                    Download the recorded file to try
                  </Button>
                )}
                <Button variant="primary" icon={Fingerprint} busy={busy} disabled={!docId || !file} onClick={run}>
                  Verify file
                </Button>
              </div>
            </div>
          </Card>

          {result && (
            <Card title="2. Results" subtitle={`${result.fileName} against “${result.documentTitle}” · checked ${fmtDateTime(result.checkedAt)}`}>
              <div className="checks">
                <Check wide tone={h.tone} label="File integrity" icon={h.icon} head={h.head}>
                  <p>{h.text(result)}</p>
                  <dl className="defs" style={{ marginTop: 10, gridTemplateColumns: 'minmax(0,1fr)' }}>
                    <div>
                      <dt>Fingerprint of your file</dt>
                      <dd className="mono small">{result.suppliedSha256}</dd>
                    </div>
                    <div>
                      <dt>Fingerprint on record (version {result.hashIntegrity.currentVersion})</dt>
                      <dd className="mono small">{result.hashIntegrity.recordedSha256}</dd>
                    </div>
                  </dl>
                </Check>

                <Check tone={approval.tone} label="Approval status" icon={result.approvalStatus === 'APPROVED' ? CircleCheck : TriangleAlert} head={approval.label}>
                  <p>{result.approvalStatus === 'APPROVED' ? 'A reviewer approved the current version.' : 'The current version is not in an approved state.'}</p>
                </Check>

                <Check tone={expiry.tone} label="Expiry status" icon={result.expiryState === 'VALID' ? CircleCheck : TriangleAlert} head={expiry.label}>
                  <p>{result.expiryDate ? `${result.daysToExpiry < 0 ? 'Expired' : 'Expires'} ${fmtDate(result.expiryDate)} (${relDays(result.daysToExpiry)}).` : 'No expiry date is recorded.'}</p>
                </Check>

                <Check tone={result.revocation.revoked ? 'bad' : 'good'} label="Revocation status" icon={result.revocation.revoked ? CircleX : CircleCheck} head={result.revocation.revoked ? 'Revoked' : 'Not revoked'}>
                  <p>{result.revocation.revoked ? `Revoked by ${result.revocation.by} on ${fmtDateTime(result.revocation.at)}. ${result.revocation.reason}` : 'No revocation is recorded for this document.'}</p>
                </Check>

                {result.ledger.compared ? (
                  <Check tone={result.ledger.match ? 'good' : 'bad'} label="Ledger comparison" icon={result.ledger.match ? CircleCheck : CircleX} head={result.ledger.match ? 'Matches the ledger record' : 'Differs from the ledger record'}>
                    <p>{result.ledger.transactionId ? `Ledger transaction ${result.ledger.transactionId}.` : 'Compared by the blockchain adapter.'}</p>
                  </Check>
                ) : (
                  <Check tone="neutral" label="Ledger comparison" icon={CircleDashed} head="Not checked">
                    <p>
                      {result.ledger.reason === 'ADAPTER_NOT_CONNECTED' ? 'The ledger adapter is not connected in this mode, so this check reflects the application record only.' : 'The ledger has no confirmed record to compare against yet.'} Reported ledger status:
                    </p>
                    <div style={{ marginTop: 6 }}>
                      <StatusChip kind="blockchain" value={result.ledger.blockchainStatus} />
                    </div>
                  </Check>
                )}
              </div>
              {result.chainProof && (
                <div className="stack" style={{ marginTop: 16 }}>
                  <Notice tone="good" title="Decision integrity">
                    The QA decision is anchored on-chain by a Keccak-256 commitment. The commitment can be checked when its associated off-chain reason and salt are available.
                  </Notice>
                  {result.chainProof.reasonProofStatus === 'PREIMAGE_UNAVAILABLE' && (
                    <Notice tone="warn" title="Decision reason proof unavailable">
                      The on-chain commitment remains, but the original off-chain reason and salt are missing and cannot be reconstructed.
                    </Notice>
                  )}
                  {result.chainProof.reasonProofStatus === 'MISMATCH' && (
                    <Notice tone="bad" title="Decision reason commitment mismatch">
                      The available off-chain reason and salt do not match the on-chain commitment.
                    </Notice>
                  )}
                  <dl className="defs">
                    <div><dt>Supplier co-sign</dt><dd>{result.chainProof.supplierCoSigned ? `Recorded · ${result.chainProof.supplierWallet}` : 'Not co-signed'}</dd></div>
                    <div><dt>QA signer wallet</dt><dd className="mono small">{result.chainProof.qaApproverAddress || '—'}</dd></div>
                    <div><dt>QA timestamp (UTC)</dt><dd>{result.chainProof.qaTimestamp ? fmtDateTime(result.chainProof.qaTimestamp) : '—'}</dd></div>
                    {result.chainProof.reasonProof && (
                      <div className="wide"><dt>Decision commitment</dt><dd>{result.chainProof.reasonProof.verified ? 'Keccak-256 reason commitment verified' : 'Commitment mismatch'}</dd></div>
                    )}
                  </dl>
                  {result.chainProof.decisionExplorerUrl && <a href={result.chainProof.decisionExplorerUrl} target="_blank" rel="noreferrer">Open QA transaction on MSTScan</a>}
                </div>
              )}
              <p style={{ marginTop: 14 }}>
                <Link to={`/documents/${result.documentId}`}>Open the document record</Link>
              </p>
            </Card>
          )}
        </div>

        <Card title="Verification summary">
          <p>A matching SHA-256 fingerprint confirms that the supplied file matches a recorded version byte for byte. Approval, expiry, revocation and ledger results are shown separately to support a clear review.</p>
        </Card>
      </div>
      <details className="muted small" style={{ marginTop: 16 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 650 }}>Testnet &amp; Architecture Note</summary>
        <div style={{ padding: '8px 0' }}>
          <p>This prototype records fingerprints and workflow transactions on MST Testnet. Signer wallets provide cryptographic transaction attribution; issuer credentials, supplier ownership and regulatory validity require their own verification.</p>
          <p>Document files and operational metadata are stored by the local backend. This application is a demonstration workflow, not a validated electronic-record system.</p>
        </div>
      </details>
    </>
  );
}
