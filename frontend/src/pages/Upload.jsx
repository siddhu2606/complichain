import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, CloudUpload, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api, IS_MOCK } from '../services/api.js';
import { can, DOCUMENT_TYPES } from '../services/status.js';
import { fmtDate } from '../services/format.js';
import { MAX_UPLOAD_BYTES } from '../services/hash.js';
import { Button, Card, ErrorState, Field, Notice, PageHead, Spinner, useAsync, useToast } from '../components/ui.jsx';
import FileDrop from '../components/FileDrop.jsx';

export default function Upload() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const renewId = params.get('renew');

  const depts = useAsync(() => api.listDepartments(), []);
  const original = useAsync(() => (renewId ? api.getDocument(renewId) : Promise.resolve(null)), [renewId]);

  const [form, setForm] = useState({ title: '', documentType: 'CERTIFICATION', departmentId: '', issuerName: '', batchId: '', entityAddress: '', issueDate: '', expiryDate: '' });
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState('');
  const change = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const pickDept = can(user, 'viewAllDepartments');

  useEffect(() => {
    if (!pickDept) setForm((f) => ({ ...f, departmentId: user.departmentId }));
  }, [pickDept, user.departmentId]);

  if (!can(user, 'upload')) {
    return (
      <>
        <PageHead title="Upload document" />
        <Notice tone="warn" title="Your role cannot upload documents.">
          Auditors have read-only access.
        </Notice>
      </>
    );
  }
  if (renewId && original.loading && !original.data) return <Spinner />;
  if (renewId && original.error) return <ErrorState error={original.error} onRetry={original.reload} />;
  const doc = original.data;

  const validate = () => {
    const e = {};
    if (!file) e.file = 'Choose the file to upload.';
    else if (file.size > MAX_UPLOAD_BYTES) e.file = 'Files must be 10 MB or smaller.';
    if (!renewId) {
      if (!form.title.trim()) e.title = 'Give the document a title.';
      if (!form.issuerName.trim()) e.issuerName = 'Say who issued it.';
      if (pickDept && !form.departmentId) e.departmentId = 'Choose the owning department.';
    }
    if (!form.issueDate) e.issueDate = 'Issue date is required.';
    if (!form.expiryDate) e.expiryDate = 'Expiry date is required.';
    if (form.issueDate && form.expiryDate && form.expiryDate <= form.issueDate) e.expiryDate = 'Must be after the issue date.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = async (submit) => {
    setFailure('');
    if (!validate()) return;
    setBusy(submit ? 'submit' : 'draft');
    try {
      const out = await api.uploadDocument({ file, ...form, submit, renewOf: renewId || undefined });
      toast(renewId ? 'Renewal uploaded and sent for approval' : submit ? 'Uploaded and sent for approval' : 'Saved as draft');
      navigate(`/documents/${out.id}`);
    } catch (err) {
      setFailure(err.message);
      setBusy('');
    }
  };

  return (
    <>
      <PageHead
        crumb={
          <Link className="crumb" to={renewId ? `/documents/${renewId}` : '/documents'}>
            <ChevronLeft size={14} /> {renewId ? 'Back to document' : 'Documents'}
          </Link>
        }
        title={renewId ? 'Renew document' : 'Upload document'}
        subtitle={renewId ? `Add the renewed file as version ${doc.versionNumber + 1}. The current version and its fingerprint stay on record.` : 'Add a CoA, GMP certificate, SOP, CAPA record or regulatory license for QA review.'}
      />

      <div className="grid g-side">
        <Card>
          <div className="stack">
            {failure && <Notice tone="bad">{failure}</Notice>}
            {renewId && (
              <Notice>
                Renewing <strong>{doc.title}</strong> (version {doc.versionNumber}, {doc.expiryDate ? `expires ${fmtDate(doc.expiryDate)}` : 'no expiry date'}).
              </Notice>
            )}

            <Field label="File" error={errors.file}>
              <FileDrop file={file} onFile={setFile} />
            </Field>

            <div className="form-grid">
              {!renewId && (
                <>
                  <Field label="Title" htmlFor="title" error={errors.title} className="wide">
                    <input id="title" className="input" value={form.title} onChange={change('title')} placeholder="e.g. ISO 9001:2015 Quality Management System Certificate" />
                  </Field>
                  <Field label="Document type" htmlFor="type">
                    <select id="type" className="select" value={form.documentType} onChange={change('documentType')}>
                      {Object.entries(DOCUMENT_TYPES).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Owning department" htmlFor="dept" error={errors.departmentId} hint={pickDept ? undefined : 'Uploads go to your own department.'}>
                    <select id="dept" className="select" value={form.departmentId} onChange={change('departmentId')} disabled={!pickDept}>
                      <option value="">Choose a department</option>
                      {(depts.data || []).map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Issued by" htmlFor="issuer" error={errors.issuerName} className="wide">
                    <input id="issuer" className="input" value={form.issuerName} onChange={change('issuerName')} placeholder="Certification body or authority" />
                  </Field>
                  <Field label="Batch / license / record ID" htmlFor="batch-id">
                    <input id="batch-id" className="input" value={form.batchId} onChange={change('batchId')} placeholder="e.g. batch number, license number or SOP ID" />
                  </Field>
                  <Field label="Supplier/entity wallet address" htmlFor="entity-address" className="wide" hint="Optional. If omitted, the registry wallet is used. A supplier's wallet lets external reviewers identify the submitting entity.">
                    <input id="entity-address" className="input mono" value={form.entityAddress} onChange={change('entityAddress')} placeholder="0x..." autoComplete="off" />
                  </Field>
                </>
              )}
              <Field label="Issue date" htmlFor="issue" error={errors.issueDate}>
                <input id="issue" className="input" type="date" value={form.issueDate} onChange={change('issueDate')} />
              </Field>
              <Field label="Expiry date" htmlFor="expiry" error={errors.expiryDate} hint="Reminders go out 60, 30 and 7 days before, and on the day.">
                <input id="expiry" className="input" type="date" value={form.expiryDate} onChange={change('expiryDate')} />
              </Field>
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              {!renewId && (
                <Button icon={CloudUpload} busy={busy === 'draft'} disabled={!!busy} onClick={() => save(false)}>
                  Save as draft
                </Button>
              )}
              <Button variant="primary" icon={Send} busy={busy === 'submit'} disabled={!!busy} onClick={() => save(true)}>
                {renewId ? 'Upload renewal for approval' : 'Upload and send for approval'}
              </Button>
            </div>
          </div>
        </Card>

        <Card title="What happens next">
          <ol className="timeline">
            <li>
              <div className="what">The server checks the file</div>
              <div className="when">Size and real file type are validated from the file's contents, not its name.</div>
            </li>
            <li>
              <div className="what">A SHA-256 fingerprint is calculated</div>
              <div className="when">{IS_MOCK ? 'In this demo the browser stands in for the server.' : 'Computed on the server from the exact bytes received.'} The same bytes always give the same fingerprint.</div>
            </li>
            <li>
              <div className="what">A reviewer approves or rejects it</div>
              <div className="when">Someone other than the uploader decides. A rejection always carries a reason.</div>
            </li>
            <li className="ledger">
              <div className="what">MST registry transaction</div>
              <div className="when">The file fingerprint is recorded on MST. QA decisions and renewals are recorded as separate signed transactions.</div>
            </li>
          </ol>
        </Card>
      </div>
    </>
  );
}
