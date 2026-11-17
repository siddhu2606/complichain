import { Link } from 'react-router-dom';
import { Download, Printer } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { APPROVAL_STATUS, BLOCKCHAIN_STATUS, DOCUMENT_TYPES, EXPIRY_STATE, isAuditReady, ROLES } from '../services/status.js';
import { downloadBlob, fmtDate, fmtDateTime, pct, relDays, toCsv } from '../services/format.js';
import { Button, Card, Empty, ErrorState, PageHead, Spinner, useAsync } from '../components/ui.jsx';
import StatusChip from '../components/StatusChip.jsx';

function summarise(docs, keyFn, labelFn) {
  const groups = new Map();
  docs.forEach((d) => {
    const k = keyFn(d);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(d);
  });
  return [...groups.entries()]
    .map(([k, list]) => ({
      key: k,
      label: labelFn(k, list),
      total: list.length,
      ready: list.filter((d) => isAuditReady(d)).length,
      pending: list.filter((d) => d.approvalStatus === 'PENDING_APPROVAL').length,
      expiring: list.filter((d) => d.expiryState === 'EXPIRING').length,
      expired: list.filter((d) => d.expiryState === 'EXPIRED').length,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function SummaryTable({ first, rows }) {
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return (
    <div className="table-wrap">
      <table className="table compact">
        <thead>
          <tr>
            <th>{first}</th>
            <th className="r">Documents</th>
            <th className="r">Audit-ready</th>
            <th className="r">Pending approval</th>
            <th className="r">Expiring in 30 days</th>
            <th className="r">Expired</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>{r.label}</td>
              <td className="r num">{r.total}</td>
              <td className="r num">
                {r.ready} <span className="muted">({pct(r.ready, r.total)}%)</span>
              </td>
              <td className="r num">{r.pending}</td>
              <td className="r num">{r.expiring}</td>
              <td className="r num">{r.expired}</td>
            </tr>
          ))}
          <tr>
            <td>
              <strong style={{ color: 'var(--ink)' }}>Total</strong>
            </td>
            <td className="r num">
              <strong>{sum('total')}</strong>
            </td>
            <td className="r num">
              <strong>{sum('ready')}</strong> <span className="muted">({pct(sum('ready'), sum('total'))}%)</span>
            </td>
            <td className="r num">
              <strong>{sum('pending')}</strong>
            </td>
            <td className="r num">
              <strong>{sum('expiring')}</strong>
            </td>
            <td className="r num">
              <strong>{sum('expired')}</strong>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export default function Reports() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync(() => api.listDocuments({ pageSize: 1000, sort: 'expiry' }), []);

  if (!data && loading) return <Spinner />;
  if (!data && error) return <ErrorState error={error} onRetry={reload} />;

  const docs = data.items;
  const generated = new Date().toISOString();
  const byDept = summarise(docs, (d) => d.departmentId, (_, list) => list[0].departmentName);
  const byType = summarise(docs, (d) => d.documentType, (k) => DOCUMENT_TYPES[k]);
  const action = docs.filter((d) => d.daysToExpiry !== null && d.daysToExpiry <= 90 && !['REVOKED', 'REJECTED'].includes(d.approvalStatus));

  const exportRegister = () => {
    const rows = [['document_id', 'title', 'document_type', 'department', 'issuer', 'issuer_org_id', 'issue_date', 'expiry_date', 'days_to_expiry', 'approval_status', 'expiry_state', 'blockchain_status', 'version', 'sha256_hash', 'uploaded_by', 'created_at_utc']];
    docs.forEach((d) => rows.push([d.id, d.title, d.documentType, d.departmentName, d.issuerName, d.issuerOrgId, d.issueDate, d.expiryDate, d.daysToExpiry, d.approvalStatus, d.expiryState, d.blockchainStatus, d.versionNumber, d.sha256Hash, d.uploadedByName, d.createdAt]));
    downloadBlob(new Blob([toCsv(rows)], { type: 'text/csv' }), `complichain-document-register-${generated.slice(0, 10)}.csv`);
  };

  return (
    <>
      <PageHead title="Compliance report" subtitle={`Generated ${fmtDateTime(generated)} by ${user.name} (${ROLES[user.role]}). Covers ${docs.length} document${docs.length === 1 ? '' : 's'} you have access to.`}>
        <Button icon={Download} onClick={exportRegister}>
          Document register (CSV)
        </Button>
        <Button variant="primary" icon={Printer} onClick={() => window.print()}>
          Print or save as PDF
        </Button>
      </PageHead>

      {docs.length === 0 ? (
        <Card>
          <Empty title="No documents to report on" />
        </Card>
      ) : (
        <div className="stack">
          <Card title="By department" subtitle="Audit-ready means approved and not expired." flush>
            <SummaryTable first="Department" rows={byDept} />
          </Card>
          <Card title="By document type" flush>
            <SummaryTable first="Type" rows={byType} />
          </Card>
          <Card title="Expired or expiring within 90 days" subtitle="Soonest first. Rejected and revoked documents are left out." flush>
            {action.length === 0 ? (
              <Empty title="Nothing expires in the next 90 days" />
            ) : (
              <div className="table-wrap">
                <table className="table compact">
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
                    {action.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <Link className="doc-title" to={`/documents/${d.id}`}>
                            {d.title}
                          </Link>
                        </td>
                        <td>{d.departmentName}</td>
                        <td className="nowrap">
                          {fmtDate(d.expiryDate)} <span className="muted">({relDays(d.daysToExpiry)})</span>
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
            )}
          </Card>
          <Card title="How to read this report">
            <dl className="defs">
              <div>
                <dt>Approval</dt>
                <dd style={{ fontWeight: 500 }}>{Object.values(APPROVAL_STATUS).map((s) => s.label).join(', ')}. Set by reviewers.</dd>
              </div>
              <div>
                <dt>Expiry</dt>
                <dd style={{ fontWeight: 500 }}>{Object.values(EXPIRY_STATE).map((s) => s.label).join(', ')}. Worked out from the expiry date; “expiring” means 30 days or fewer.</dd>
              </div>
              <div className="wide">
                <dt>Ledger</dt>
                <dd style={{ fontWeight: 500 }}>{Object.values(BLOCKCHAIN_STATUS).map((s) => s.label).join(', ')}. Reported by the blockchain adapter. Only “Registered” means a fingerprint is confirmed on the ledger, and that confirms the file is unchanged, not that the issuer is genuine.</dd>
              </div>
            </dl>
          </Card>
        </div>
      )}
    </>
  );
}
