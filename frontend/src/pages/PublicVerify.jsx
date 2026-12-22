import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CircleCheck, CircleX, Fingerprint, TriangleAlert } from 'lucide-react';
import { IS_MOCK } from '../services/api.js';
import { httpApi } from '../services/httpApi.js';
import { fmtDateTime } from '../services/format.js';
import { Button, Card, Field, Notice, PageHead } from '../components/ui.jsx';
import FileDrop from '../components/FileDrop.jsx';

const PRIVACY_COPY = 'The QA decision is represented on-chain by a Keccak-256 commitment. Expand the auditor proof details below to inspect available off-chain proof material.';

export default function PublicVerify() {
  const [searchParams, setSearchParams] = useSearchParams();
  const hashParam = searchParams.get('hash') || '';
  const [hash, setHash] = useState(hashParam);
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAuditorProof, setShowAuditorProof] = useState(false);

  useEffect(() => {
    const urlHash = hashParam;
    if (!urlHash) {
      setHash('');
      setResult(null);
      setError('');
      setShowAuditorProof(false);
      return;
    }
    setHash(urlHash);
    setResult(null);
    setError('');
    setShowAuditorProof(false);
    if (IS_MOCK) {
      setError('Public MST verification requires VITE_API_MODE=live and the Express backend.');
      return;
    }
    let active = true;
    setBusy(true);
    httpApi.publicVerifyByHash(urlHash)
      .then((data) => { if (active) setResult(data); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [hashParam]);

  const verifyHash = (value) => {
    setError('');
    setResult(null);
    setShowAuditorProof(false);
    if (IS_MOCK) {
      setError('Public MST verification requires VITE_API_MODE=live and the Express backend.');
      return;
    }
    const cleanHash = value.trim().replace(/^0x/i, '');
    setHash(cleanHash);
    setSearchParams({ hash: cleanHash }, { replace: true });
  };

  const verifyFile = async () => {
    if (!file) return;
    setError('');
    setResult(null);
    setShowAuditorProof(false);
    setSearchParams({}, { replace: true });
    if (IS_MOCK) {
      setError('Public MST verification requires VITE_API_MODE=live and the Express backend.');
      return;
    }
    setBusy(true);
    try {
      setResult(await httpApi.publicVerifyFile(file));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const authentic = result && result.result === 'AUTHENTIC';
  const qaApproved = result && result.qaApproved;
  const hasDecisionCommitment = result && result.reasonHash && !/^0x0+$/i.test(result.reasonHash);

  return (
    <>
      <PageHead title="Public document verification" subtitle="No CompliChain login is required. Verify a scanned SHA-256 QR link or test a file against the MST registry." />
      {IS_MOCK && <Notice tone="warn">This public page requires the live Express backend; mock browser data is not an MST registry.</Notice>}
      <div className="grid g-side">
        <div className="stack">
          <Card title="Verify by QR hash or file">
            <div className="stack">
              <Field label="SHA-256 hash from the verification QR" htmlFor="public-hash">
                <input
                  id="public-hash"
                  className="input mono"
                  value={hash}
                  onChange={(event) => setHash(event.target.value)}
                  placeholder="64 hexadecimal characters"
                />
              </Field>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button variant="primary" icon={Fingerprint} busy={busy} disabled={!hash.trim()} onClick={() => verifyHash(hash)}>
                  Verify hash
                </Button>
              </div>
              <div className="muted small" style={{ textAlign: 'center' }}>or upload a file to fingerprint it</div>
              <FileDrop file={file} onFile={setFile} accept="" hint="The file is fingerprinted for lookup; this public endpoint does not store it." />
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button icon={Fingerprint} busy={busy} disabled={!file} onClick={verifyFile}>
                  Verify uploaded file
                </Button>
              </div>
              {error && <Notice tone="bad">{error}</Notice>}
            </div>
          </Card>

          {result && (
            <Card title="Cryptographic verification report">
              <div className="stack">
                <Notice tone={authentic && qaApproved ? 'good' : authentic || result.knownHash ? 'warn' : 'bad'} icon={authentic && qaApproved ? CircleCheck : authentic || result.knownHash ? TriangleAlert : CircleX} title={authentic ? qaApproved ? 'File fingerprint matched · QA approved' : `File fingerprint matched · ${result.status}` : 'No matching file fingerprint'}>
                  {authentic
                    ? 'This SHA-256 fingerprint is recorded in the configured MST registry. Review the status, timestamps and transaction evidence below.'
                    : 'No matching fingerprint was found in the configured registry. The file may have changed, or it may not have been registered.'}
                </Notice>
                {hasDecisionCommitment && (
                  <Notice tone={result.reasonProofStatus === 'MISMATCH' ? 'bad' : result.reasonProofStatus === 'PREIMAGE_UNAVAILABLE' ? 'warn' : 'good'} title="QA decision commitment">
                    {PRIVACY_COPY}
                  </Notice>
                )}
                {result.reasonProofStatus === 'PREIMAGE_UNAVAILABLE' && (
                  <Notice tone="warn" title="Decision reason proof unavailable">
                    The reason commitment remains on-chain, but the original off-chain reason and salt are missing. The commitment cannot be independently checked without them.
                  </Notice>
                )}
                {result.reasonProofStatus === 'MISMATCH' && (
                  <Notice tone="bad" title="Decision reason commitment mismatch">
                    The available off-chain reason and salt do not match the on-chain commitment.
                  </Notice>
                )}
                <dl className="defs">
                  <div className="wide"><dt>Document</dt><dd>{result.documentTitle || result.fileName || '—'}</dd></div>
                  <div><dt>File integrity result</dt><dd>{result.fileIntegrityStatus}</dd></div>
                  <div><dt>Registry status</dt><dd>{result.status}</dd></div>
                  <div><dt>Category / version</dt><dd>{result.category || '—'} · {result.versionLabel || '—'}</dd></div>
                  <div><dt>Expiry date (off-chain metadata)</dt><dd>{result.expiryDate || '—'}</dd></div>
                  <div><dt>Registered timestamp (UTC)</dt><dd>{result.timestamp ? fmtDateTime(result.timestamp) : '—'}</dd></div>
                  <div><dt>QA signer wallet</dt><dd className="mono small">{result.qaApproverAddress || '—'}</dd></div>
                  <div><dt>QA timestamp (UTC)</dt><dd>{result.qaTimestamp ? fmtDateTime(result.qaTimestamp) : '—'}</dd></div>
                  <div><dt>Supplier co-sign</dt><dd>{result.supplierCoSigned ? `Recorded · ${result.supplierWallet}` : 'Not co-signed'}</dd></div>
                  {result.supplierCoSigned && <div><dt>Supplier co-sign timestamp (UTC)</dt><dd>{result.supplierCoSignedAt ? fmtDateTime(result.supplierCoSignedAt) : '—'}</dd></div>}
                  <div className="wide"><dt>SHA-256</dt><dd className="mono small">{result.sha256Hash}</dd></div>
                  {hasDecisionCommitment && (
                    <div className="wide">
                      <dt>Keccak-256 decision commitment</dt>
                      <dd className="mono small">{result.reasonHash}</dd>
                    </div>
                  )}
                  {result.previousHash && <div className="wide"><dt>Previous version hash</dt><dd className="mono small">{result.previousHash}</dd></div>}
                </dl>
                {hasDecisionCommitment && (
                  <div className="stack" style={{ gap: 8 }}>
                    <Button
                      variant="ghost"
                      aria-expanded={showAuditorProof}
                      aria-controls="auditor-proof-details"
                      onClick={() => setShowAuditorProof((shown) => !shown)}
                    >
                      {showAuditorProof ? 'Hide Auditor Proof Details' : 'Show Auditor Proof Details'}
                    </Button>
                    <div id="auditor-proof-details" hidden={!showAuditorProof}>
                      {showAuditorProof && (result.reasonProof ? (
                        <dl className="defs">
                          <div>
                            <dt>Commitment verification</dt>
                            <dd>{result.reasonProof.verified ? 'Verified' : 'Mismatch'}</dd>
                          </div>
                          <div className="wide">
                            <dt>QA decision note</dt>
                            <dd>{result.reasonProof.reason}</dd>
                          </div>
                          <div className="wide">
                            <dt>Off-chain salt</dt>
                            <dd className="mono small">{result.reasonProof.salt}</dd>
                          </div>
                        </dl>
                      ) : (
                        <Notice tone="warn">
                          This record's on-chain commitment is available, but its off-chain reason and salt are not available for verification.
                        </Notice>
                      ))}
                    </div>
                  </div>
                )}
                <div className="stack" style={{ gap: 6 }}>
                  {result.registrationExplorerUrl && <a href={result.registrationExplorerUrl} target="_blank" rel="noreferrer">Open registration transaction on MSTScan</a>}
                  {result.supplierExplorerUrl && <a href={result.supplierExplorerUrl} target="_blank" rel="noreferrer">Open supplier co-sign on MSTScan</a>}
                  {result.decisionExplorerUrl && <a href={result.decisionExplorerUrl} target="_blank" rel="noreferrer">Open QA decision on MSTScan</a>}
                </div>
              </div>
            </Card>
          )}
        </div>

      </div>
      <details className="muted small" style={{ marginTop: 16 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 650 }}>Testnet &amp; Architecture Note</summary>
        <div style={{ padding: '8px 0' }}>
          <p>Registry transactions are recorded on MST Testnet. Signer addresses identify the wallets used for transactions; they do not independently establish a person's identity or an organization's ownership. Document metadata and files are stored by the local CompliChain backend.</p>
          <p>The auditor-details toggle controls what this page displays. The existing public verification API still returns available reason-and-salt proof material to the browser, so the toggle is not an authorization boundary. Do not use personal, confidential, or trade-secret content in decision notes.</p>
        </div>
      </details>
    </>
  );
}
