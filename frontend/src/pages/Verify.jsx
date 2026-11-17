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
                      {result.ledger.reason === 'ADAPTER_NOT_CONNECTED' ? 'Team B’s blockchain adapter is not connected, so the file was compared with this application’s record only.' : 'The ledger has no confirmed record to compare against yet.'} Reported ledger status:
                    </p>
                    <div style={{ marginTop: 6 }}>
                      <StatusChip kind="blockchain" value={result.ledger.blockchainStatus} />
                    </div>
                  </Check>
                )}
              </div>
              <p style={{ marginTop: 14 }}>
                <Link to={`/documents/${result.documentId}`}>Open the document record</Link>
              </p>
            </Card>
          )}
        </div>

        <Card title="What a match does and does not prove">
          <div className="stack" style={{ gap: 12 }}>
            <p>
              <strong style={{ color: 'var(--ink)' }}>It does prove</strong> that the file in your hands is identical, byte for byte, to the file that was recorded. Change one character and the fingerprint changes.
            </p>
            <p>
              <strong style={{ color: 'var(--ink)' }}>It does not prove</strong> that the issuer is genuine, or that the certificate is legally compliant. Those depend on who issued the original and on the approval, expiry and revocation results shown beside it.
            </p>
            <p className="muted small">That is why integrity, approval, expiry, revocation and ledger results are never combined into a single tick.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
