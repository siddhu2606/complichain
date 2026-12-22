# CompliChain frontend — Pharmaceutical & Life Sciences

React dashboard for pharmaceutical quality and compliance records: CoAs, GMP certificates, SOPs, CAPA records, expiry and renewal tracking, QA decisions, file verification and audit history.

## Run it

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Pick a demo account on the sign-in page (password `demo1234`).

| Account | Role | Can do |
|---|---|---|
| Ananya Rao | Compliance officer | Everything: upload, approve, reject, revoke, audit trail |
| Rohan Mehta | Administrator | Same as compliance officer |
| Priya Nair / Arjun Verma | Department user | Upload and renew for their own department only |
| Kabir Shah | Auditor | Read-only, plus audit trail and verification |

`npm run build` makes a production build in `dist/`.

## Mock mode and live mode

The app runs without a backend. `src/services/mockApi.js` keeps demo data in the browser's localStorage ("Reset demo data" in the sidebar restores it).

To connect it to the Express API in `../backend`, copy `.env.example` to `.env.local` and set:

```
VITE_API_MODE=live
VITE_API_BASE_URL=http://localhost:4000/api/v1
```

`src/services/httpApi.js` is the REST client. Pages only import `src/services/api.js`, so nothing else changes. The backend persists metadata in `backend/db.json`, files in `backend/uploads/`, and sends signed registry transactions from the server. Never put the MST private key in frontend environment variables.

## Structure

```
src/
  pages/        Dashboard, Documents, DocumentDetail, Upload (also renewals),
                Approvals, Renewals, Verify, AuditTrail, Reports, Login
  components/   Layout, StatusChip, ExpiryChart, FileDrop, DecisionModal, ui
  services/     api (switch), mockApi, httpApi, seed, status, format, hash
  context/      AuthContext
  styles/       app.css (colour tokens at the top)
```

## Endpoints the frontend calls

The live API implements the routes used by `httpApi.js`: authentication and session restoration, department/document listing and filters, uploads, submit/approve/reject/revoke, renewals, document detail/history/download, verification, dashboard, reminders and audit events. See [`../backend/README.md`](../backend/README.md) for setup and schemas.

The backend records file hashes and decisions directly on the MST testnet. Public verification is available at `POST /api/v1/documents/verify`; it accepts a file and does not require a CompliChain session. The browser never receives the MST private key.

Approval, expiry and registry status remain separate. A registered hash establishes file integrity against the registry; it does not prove that the issuer is genuine or that the record meets regulatory requirements. This project is a prototype, not a validated 21 CFR Part 11 system.

## Colours

Blue-teal on white. Change the ramp in one place: the `--bt-*` variables at the top of `src/styles/app.css`.
