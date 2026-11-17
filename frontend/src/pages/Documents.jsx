import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CloudUpload, FileSearch, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { APPROVAL_STATUS, BLOCKCHAIN_STATUS, can, DOCUMENT_TYPES, EXPIRY_STATE } from '../services/status.js';
import { fmtDate, relDays } from '../services/format.js';
import { Button, Card, Empty, ErrorState, PageHead, Pager, Spinner, useAsync } from '../components/ui.jsx';
import StatusChip from '../components/StatusChip.jsx';

const FILTER_KEYS = ['departmentId', 'documentType', 'approvalStatus', 'expiryState', 'blockchainStatus'];

function Select({ label, value, onChange, options }) {
  return (
    <select className="select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{label}</option>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

export default function Documents() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [qInput, setQInput] = useState(params.get('q') || '');

  const get = (k) => params.get(k) || '';
  const page = Number(params.get('page')) || 1;
  const sort = get('sort') || 'expiry';
  const set = (changes) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };

  useEffect(() => {
    const t = setTimeout(() => {
      if (qInput !== get('q')) set({ q: qInput });
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput]);

  const depts = useAsync(() => api.listDepartments(), []);
  const query = { page, pageSize: 10, q: get('q'), sort, ...Object.fromEntries(FILTER_KEYS.map((k) => [k, get(k)])) };
  const { data, error, loading, reload } = useAsync(() => api.listDocuments(query), [params.toString()]);
  const filtered = FILTER_KEYS.some((k) => get(k)) || get('q');

  return (
    <>
      <PageHead title="Documents" subtitle="Certificates, licences, audit reports, regulatory approvals and policies. Each row shows its three statuses side by side.">
        {can(user, 'upload') && (
          <Link to="/documents/new" className="btn primary">
            <CloudUpload size={15} /> Upload document
          </Link>
        )}
      </PageHead>

      <div className="filters">
        <div className="search">
          <Search size={15} />
          <input className="input" type="search" placeholder="Search by title, issuer or department" value={qInput} onChange={(e) => setQInput(e.target.value)} aria-label="Search documents" />
        </div>
        {can(user, 'viewAllDepartments') && <Select label="All departments" value={get('departmentId')} onChange={(v) => set({ departmentId: v })} options={(depts.data || []).map((d) => [d.id, d.name])} />}
        <Select label="All types" value={get('documentType')} onChange={(v) => set({ documentType: v })} options={Object.entries(DOCUMENT_TYPES)} />
        <Select label="Any approval status" value={get('approvalStatus')} onChange={(v) => set({ approvalStatus: v })} options={Object.entries(APPROVAL_STATUS).map(([k, v]) => [k, v.label])} />
        <Select label="Any expiry state" value={get('expiryState')} onChange={(v) => set({ expiryState: v })} options={Object.entries(EXPIRY_STATE).map(([k, v]) => [k, v.label])} />
        <Select label="Any ledger status" value={get('blockchainStatus')} onChange={(v) => set({ blockchainStatus: v })} options={Object.entries(BLOCKCHAIN_STATUS).map(([k, v]) => [k, v.label])} />
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQInput('');
              setParams({}, { replace: true });
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Spinner />
      ) : (
        <Card
          flush
          title={`${data.total} document${data.total === 1 ? '' : 's'}`}
          right={
            <select className="select" style={{ width: 'auto' }} aria-label="Sort" value={sort} onChange={(e) => set({ sort: e.target.value === 'expiry' ? '' : e.target.value })}>
              <option value="expiry">Soonest expiry first</option>
              <option value="recent">Newest upload first</option>
              <option value="title">Title A–Z</option>
            </select>
          }
          className={loading ? 'stale' : ''}
        >
          {data.total === 0 ? (
            <Empty icon={FileSearch} title="No documents match">
              {filtered ? 'Try removing a filter or changing the search.' : 'Upload the first document to get started.'}
            </Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Document</th>
                      <th>Department</th>
                      <th>Expiry date</th>
                      <th>Approval</th>
                      <th>Expiry</th>
                      <th>Ledger</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((d) => (
                      <tr key={d.id} className="click" onClick={() => navigate(`/documents/${d.id}`)}>
                        <td style={{ maxWidth: 380 }}>
                          <Link className="doc-title" to={`/documents/${d.id}`} onClick={(e) => e.stopPropagation()}>
                            {d.title}
                          </Link>
                          <div className="doc-sub">
                            {DOCUMENT_TYPES[d.documentType]} · {d.issuerName} · v{d.versionNumber}
                          </div>
                        </td>
                        <td>{d.departmentName}</td>
                        <td className="nowrap">
                          {fmtDate(d.expiryDate)}
                          <div className="doc-sub">{relDays(d.daysToExpiry)}</div>
                        </td>
                        <td>
                          <StatusChip kind="approval" value={d.approvalStatus} />
                        </td>
                        <td>
                          <StatusChip kind="expiry" value={d.expiryState} />
                        </td>
                        <td>
                          <StatusChip kind="blockchain" value={d.blockchainStatus} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set({ page: p > 1 ? String(p) : '' })} />
            </>
          )}
        </Card>
      )}
    </>
  );
}
