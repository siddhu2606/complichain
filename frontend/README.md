# CompliChain frontend (Team A)

React dashboard for the Enterprise Compliance Management Platform: documents, expiry and renewal tracking, approval workflow, file verification, audit trail and reports.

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

The app runs without a backend. `src/services/mockApi.js` stands in for the Express + PostgreSQL backend and keeps demo data in the browser's localStorage ("Reset demo data" in the sidebar restores it).

To point it at the real backend, copy `.env.example` to `.env.local` and set:

```
VITE_API_MODE=live
VITE_API_BASE_URL=http://localhost:4000/api/v1
```

`src/services/httpApi.js` is the REST client. Pages only import `src/services/api.js`, so nothing else changes.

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

From the rulebook (section 8): `POST /auth/login`, `GET /documents`, `POST /documents`, `GET /documents/:id`, `POST /documents/:id/approve`, `POST /documents/:id/reject`, `POST /documents/:id/verify`, `GET /documents/:id/history`, `GET /dashboard`, `GET /audit-events`.

Not in the rulebook yet, but the UI needs them. Add them to `docs/API-CONTRACT.md` or tell us to change the UI:

| Endpoint | Why |
|---|---|
| `GET /auth/me` | Restore the session after a page reload |
| `GET /departments` | Fill the department filters |
| `POST /documents/:id/submit` | Move a draft or rejected document to PENDING_APPROVAL |
| `POST /documents/:id/versions` | Renewal: new version linked to the previous one, old hash kept |
| `POST /documents/:id/revoke` | Set REVOKED with a reason |
| `GET /documents/:id/file?versionId=` | Authorised download |
| `GET /renewals` | Documents with their reminder schedule |

Response shapes are whatever `mockApi.js` returns; JSON fields are camelCase (`approvalStatus`, `blockchainStatus`, `sha256Hash`, `expiryDate`).

## For Team B (blockchain adapter)

Team A does not build the blockchain integration. The dashboard only displays what the backend passes on from your adapter. The browser never talks to Fabric or to the adapter.

Where your data shows up:

| Screen | What it shows | Field it reads |
|---|---|---|
| Dashboard, "Status breakdown" | Count per ledger status | `GET /dashboard` -> `blockchain: { NOT_SUBMITTED, PENDING, REGISTERED, FAILED, UNKNOWN }` |
| Documents list, document page, reports | Ledger chip per document | `blockchainStatus` on each document |
| Document page, History tab | Ledger entries next to application entries, each tagged with its source | `GET /documents/:id/history` -> items with `source: "LEDGER"`, `action`, `timestamp`, `details.transactionId` |
| Verify a file | "Ledger comparison" result | `POST /documents/:id/verify` -> `ledger: { compared: true, match: true/false, transactionId }` |

Until the adapter is connected, verification returns `ledger: { compared: false, reason: "ADAPTER_NOT_CONNECTED" }` and the UI says "Not checked". New uploads stay `NOT_SUBMITTED`. The ledger values in the demo data are samples and are labelled as such.

Rules the UI follows, so the adapter's answers need to support them:

- Approval, expiry and ledger status are three separate fields and are never merged.
- Only `REGISTERED` is shown as confirmed. `PENDING`, `FAILED` and `UNKNOWN` are never shown as success.
- A hash match is described as "this file is unchanged", not as proof that the issuer is genuine.

## Colours

Blue-teal on white. Change the ramp in one place: the `--bt-*` variables at the top of `src/styles/app.css`.
