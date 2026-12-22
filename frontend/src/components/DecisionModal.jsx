import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { ROLES } from '../services/status.js';
import { api } from '../services/api.js';
import { Button, Field, Modal, Notice, useToast } from './ui.jsx';

const COPY = {
  approve: { title: 'Electronic approval sign-off', label: 'Approval basis / comment', placeholder: 'Record the basis for this QA approval', cta: 'Sign and approve', variant: 'primary', done: 'Document approved', call: (id, signature) => api.approveDocument(id, signature) },
  reject: { title: 'Electronic rejection sign-off', label: 'Reason for rejection', placeholder: 'Say what is wrong so the uploader can fix it', cta: 'Sign and reject', variant: 'danger', done: 'Document rejected', call: (id, signature) => api.rejectDocument(id, signature) },
  revoke: { title: 'Electronic revocation sign-off', label: 'Reason for revoking', placeholder: 'Explain why this record is being revoked', cta: 'Sign and revoke', variant: 'danger', done: 'Document revoked', call: (id, signature) => api.revokeDocument(id, signature) },
};

/** action: 'approve' | 'reject' | 'revoke' | null */
export default function DecisionModal({ action, doc, onClose, onDone }) {
  const { user } = useAuth();
  const toast = useToast();
  const [text, setText] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setText('');
    setPassword('');
    setError('');
    setPasswordError('');
    setBusy(false);
  }, [action, doc && doc.id]);

  if (!action || !doc) return null;
  const c = COPY[action];

  const run = async () => {
    setError('');
    setPasswordError('');
    if (!password) {
      setPasswordError('Re-enter your password to sign this decision.');
      return;
    }
    if (!text.trim()) {
      setError('A reason or approval basis is required and is recorded with the decision.');
      return;
    }
    setBusy(true);
    try {
      await c.call(doc.id, { reason: text, confirmPassword: password });
      toast(c.done);
      onDone();
    } catch (err) {
      if (err.status === 401) setPasswordError(err.message);
      else setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={c.title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={c.variant} busy={busy} onClick={run}>
            {c.cta}
          </Button>
        </>
      }
    >
      <p>
        <strong style={{ color: 'var(--ink)' }}>{doc.title}</strong>
        <br />
        <span className="muted small">
          Version {doc.versionNumber} · {doc.departmentName}
        </span>
      </p>
      <div className="stack" style={{ gap: 5, marginBottom: 14 }}>
        <strong>{user.name}</strong>
        <span className="muted small">{ROLES[user.role] || user.role}</span>
        <span className="mono small">{user.walletAddress || 'Wallet unavailable in mock mode'}</span>
      </div>
      {user.signerType === 'SERVER_CONTROLLED_DEMO_WALLET' && (
        <details className="muted small" style={{ marginBottom: 14 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 650 }}>Testnet &amp; signature context</summary>
          <p style={{ marginBottom: 0 }}>
            This decision is submitted by the configured demo wallet and recorded on MST Testnet. The wallet attribution demonstrates the signing workflow; it is not a validated Part 11 electronic signature or independent proof of personal identity.
          </p>
        </details>
      )}
      {action === 'revoke' && <Notice tone="warn">Revocation is recorded permanently and will appear in future verification results.</Notice>}
      <Field label="Re-enter your password" htmlFor="decision-password" error={passwordError}>
        <input id="decision-password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label={c.label} htmlFor="decision-text" error={error}>
        <textarea id="decision-text" className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder={c.placeholder} />
      </Field>
    </Modal>
  );
}
