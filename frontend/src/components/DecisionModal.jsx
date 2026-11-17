import { useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { Button, Field, Modal, Notice, useToast } from './ui.jsx';

const COPY = {
  approve: { title: 'Approve document', label: 'Comment (optional)', cta: 'Approve', variant: 'primary', done: 'Document approved', call: (id, text) => api.approveDocument(id, text) },
  reject: { title: 'Reject document', label: 'Reason for rejection', cta: 'Reject', variant: 'danger', done: 'Document rejected', required: true, call: (id, text) => api.rejectDocument(id, text) },
  revoke: { title: 'Revoke document', label: 'Reason for revoking', cta: 'Revoke', variant: 'danger', done: 'Document revoked', required: true, call: (id, text) => api.revokeDocument(id, text) },
};

/** action: 'approve' | 'reject' | 'revoke' | null */
export default function DecisionModal({ action, doc, onClose, onDone }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setText('');
    setError('');
    setBusy(false);
  }, [action, doc && doc.id]);

  if (!action || !doc) return null;
  const c = COPY[action];

  const run = async () => {
    if (c.required && !text.trim()) {
      setError('A reason is required. It is recorded with the decision.');
      return;
    }
    setBusy(true);
    try {
      await c.call(doc.id, text);
      toast(c.done);
      onDone();
    } catch (err) {
      setError(err.message);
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
      {action === 'revoke' && <Notice tone="warn">Revoking is permanent. The document will show as revoked in every verification from now on.</Notice>}
      <Field label={c.label} htmlFor="decision-text" error={error}>
        <textarea id="decision-text" className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder={c.required ? 'Say what is wrong so the uploader can fix it' : ''} />
      </Field>
    </Modal>
  );
}
