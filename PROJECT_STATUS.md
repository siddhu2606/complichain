# CompliChain Project Status

**Last updated:** 2026-12-22  
**Product focus:** Pharmaceutical and life-sciences manufacturing compliance  
**Status:** The upgraded registry is deployed to MST Testnet (chain ID `91562037`), and the seeded sample records are on-chain. The user ran the read-only local recovery and confirmed the documents are visible in the app. Four current pharma documents and the SOP v1/v2 history are restored locally; no new transactions were sent. The original off-chain decision reasons and salts remain unrecoverable, and public verification reports that limitation. A staging folder is ready for additional user-provided documents.

This is the project's current implementation summary. Update this document when implemented features, routes, configuration, run instructions, or deployment status change.

## What the project does

CompliChain is a React dashboard and Node.js API prototype for tracking pharmaceutical quality and compliance records, including Certificates of Analysis (CoA), GMP certificates/licenses, SOPs, CAPA records, and regulatory licenses.

Users can upload records, submit them for QA review, approve or reject them with password re-entry and a recorded basis/reason, renew them as new versions, monitor expiry, inspect audit history, download files, and verify file fingerprints. Supplier/entity wallet addresses can be associated with records for public registry lookup.

## Current implementation

### Frontend

- React 19 and Vite 8 dashboard with dashboard, document list/detail, upload/renewal, approvals, verification, audit trail, renewals, reports, and login screens.
- `frontend/src/services/api.js` selects mock mode or the REST client based on `VITE_API_MODE`.
- Mock mode uses generated demo data in browser localStorage. Live mode calls `frontend/src/services/httpApi.js`.
- Pharma document types include CoA, GMP, SOP, and CAPA, alongside the prior generic types.
- Approval, rejection, and revocation show the current account, role, demo wallet, password re-entry, and decision reason in the sign-off modal.
- CoA detail pages show supplier co-sign status and a simulation action. Approved documents can generate/download a QR code that opens a public verification page.
- `/verify?hash=<sha256>` is a public, no-login verification view; `/verify-record` retains the authenticated record/file comparison screen.
- Verification, audit, document-detail, and sign-off screens use concise product copy, with testnet and architecture qualifications in collapsed notes.
- Public `/verify` shows file/registry status, SHA-256, timestamps, transaction links, and the Keccak-256 decision commitment. QA reason and salt are rendered only after the visitor expands “Show Auditor Proof Details”; this is a display control, not API authorization.
- Live demo sign-in offers the six demo identities as one-click form fillers. Access tokens use `sessionStorage`, and the authenticated header opens a fresh sign-in tab with `noopener`, allowing different demo users to remain signed in in separate tabs.
- The dashboard is streamlined around key compliance KPIs, expiry timeline, items needing attention, reminders, and recent activity. Redundant status/readiness breakdown panels and the duplicate Dashboard-to-Reports button were removed; detailed exports remain in Reports, and core workflows remain in navigation.

### Backend

- `backend/server.js` is an Express API with CORS, multipart upload validation, demo login/session support, role/department checks, and JSON error responses.
- It supports auth, departments, document filters/list/detail, upload, submit, approve, reject, revoke, renew, verify, history, file download, dashboard, renewal schedule, and audit-event routes.
- Frontend API base: `/api/v1`. Compatibility paths include `POST /api/documents/upload`, `POST /api/documents/:id/approve`, `POST /api/documents/:id/reject`, `POST /api/documents/:id/renew`, `POST /api/documents/:id/supplier-cosign`, and public `POST /api/documents/verify`.
- QR generation is available from authenticated `GET /api/v1/documents/:id/qr`. Public QR lookup is `GET /api/v1/documents/verify-hash/:hash`; public file verification accepts an uploaded file without login.
- `backend/db.json` is migrated in place to add the supplier demo user and signer addresses while preserving existing records. Reasons and salts are stored off-chain with approval metadata. Uploaded files are stored under `backend/uploads/`.
- Public lookup reports `TAMPERED_OR_UNKNOWN` when a hash is absent; it cannot tell alteration from a file never registered. It verifies the decision commitment when the readable reason and salt are available, and reports when a recovered record's preimage is unavailable.
- The public verification response still includes available reason/salt proof material because the API response behavior was intentionally left unchanged. Do not treat the public-page disclosure toggle as access control.
- `backend/incoming-docs/` is the staging folder for additional user-provided files. Files placed there are not automatically imported, uploaded, or registered on-chain.

### MST smart contract and transaction flow

- `backend/PharmaComplianceRegistry.sol` stores document hashes, uploader/entity/supplier wallet addresses, category, version lineage, status, timestamps, QA wallet, supplier co-sign commitment, and salted decision-reason commitment. Readable decision comments are not stored on-chain.
- `backend/deploy.js` compiles with JavaScript `solc`, deploys with ethers v6, overwrites `backend/contract-config.json`, authorizes six demo identities, and funds their signer wallets from the deployer if needed.
- `backend/generate-wallet.js` generates a deployer wallet and a 32-byte `DEMO_SIGNER_SEED`. HMAC-derived server-held keys give each demo account a stable, distinct wallet. Keep the seed unchanged or every derived address changes.
- Upload and renewal transactions are signed by the uploader's demo wallet. QA decisions require password re-entry and submit a Keccak-256 commitment to a random salt plus the off-chain reason. CoA approval is blocked until the supplier wallet co-signs.
- `backend/seed-pharma-demo.js` generates watermarked, synthetic CoA/GMP/SOP/CAPA PDFs; optional `--seed` adds authentic sample hashes (never the altered CoA twin) to the current registry and local JSON store.
- `backend/restore-pharma-demo.js` reconstructs the seeded sample records from their existing files and registry events without blockchain writes. It preserves a timestamped backup and refuses to run while the API port is accepting connections.
- The API compares the on-disk database with its last saved snapshot before persisting, and refuses a stale write if another process changed `db.json`.
- Transaction hashes and testnet explorer links are included in document/audit metadata.

## How the app works

1. The frontend authenticates a demo account against the API and receives a bearer token.
2. The user uploads a PDF, PNG, JPEG, or DOCX file. The backend checks the content signature, validates metadata, and calculates SHA-256.
3. The user's derived demo wallet records the hash on MST; metadata and file bytes are saved locally.
4. QA re-authenticates with the shared demo password. The QA wallet signs the decision; only a salted reason hash is written on-chain. The readable reason and salt remain in local JSON and are also exposed by the public proof endpoint.
5. A renewal creates a new version and links its hash to the previous version; the earlier on-chain record becomes `SUPERSEDED`.
6. Public verification hashes a provided file or looks up a QR hash on-chain. Approval, expiry, supplier, and registry facts are shown separately.

## Local run instructions

Use Windows PowerShell from the repository root. There is no root `package.json`; install dependencies from each app folder.

### Backend terminal

```powershell
Set-Location .\backend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm install
npm run wallet
```

If `.env` already exists, do not overwrite it. Add the generated key as `MST_PRIVATE_KEY` only when needed and add the seed as `DEMO_SIGNER_SEED`; preserve both across restarts. Fund the deployer address. The deploy script funds each demo signer with `DEMO_WALLET_FUNDING` if its balance is below that amount. Deploy the upgraded contract:

```powershell
npm run deploy
```

Generate the synthetic watermarked files without chain writes:

```powershell
npm run seed:pharma
```

To also write sample records to the current MST registry and `db.json`, run this once:

```powershell
npm run seed:pharma -- --seed
npm start
```

If existing pharma records are already on-chain but missing from `db.json`, do not redeploy or run the seeder again. Stop the API with Ctrl+C, restore local metadata without new transactions, then restart:

```powershell
npm run restore:pharma
npm start
```

### Frontend terminal

The current `frontend/.env.local` is configured for live mode:

```dotenv
VITE_API_MODE=live
VITE_API_BASE_URL=http://localhost:4000/api/v1
```

If needed, from another PowerShell window:

```powershell
Set-Location .\frontend
npm install
npm run dev
```

Open the Vite URL, normally `http://localhost:5173`. To check the frontend production bundle, run `npm run build` from `frontend/`.

For the timed transaction-by-transaction presentation flow, see “Five-minute live demo checklist” in `backend/README.md`.
For physical-phone QR scans on the same network, configure `FRONTEND_URL`, CORS `FRONTEND_ORIGIN`, and `VITE_API_BASE_URL` with the PC's LAN IP and start Vite with `npm run dev -- --host 0.0.0.0`.

### Demo accounts

All sample accounts use the backend `DEMO_PASSWORD` (default `demo1234`):

| Email | Role |
|---|---|
| `ananya.rao@complichain.demo` | Compliance officer / QA signer |
| `rohan.mehta@complichain.demo` | Administrator / QA signer |
| `priya.nair@complichain.demo` | Department user — Quality Assurance |
| `arjun.verma@complichain.demo` | Department user — Environment, Health & Safety |
| `kabir.shah@complichain.demo` | Read-only auditor |
| `lab@deccanfinechem.demo` | Supplier / laboratory demo signer |

## MST network configuration and lifecycle

Current configuration defaults:

- Testnet RPC: `https://testnetrpc.mstblockchain.com`
- Chain ID: `91562037` (reported by the RPC during the user's deployment attempt; the previous `4545` setting was stale)
- Explorer transaction prefix: `https://testnet.mstscan.com/tx/`
- Test-token faucet: `https://faucet.mstblockchain.com/`

The bare `https://mstblockchain.com` URL is the website, not the testnet JSON-RPC endpoint. MSTScan currently displays a notice that this testnet will shut down after **2027-01-31** and directs developers to migrate to the Coral Testnet. Verify the Coral RPC and chain ID with MST before migrating or relying on testnet records.

### Current deployment and seeded demo records

- Registry address: `0x1F709dC900aB926Ff2e7c257d5A81Ccd45eCC0d2`
- Deployment transaction: [0x202b138bf1ac242088403f2ef2eb74fe2c16d36ee38c8c6feb6b68afaf289b1e](https://testnet.mstscan.com/tx/0x202b138bf1ac242088403f2ef2eb74fe2c16d36ee38c8c6feb6b68afaf289b1e)
- CoA — Paracetamol: [successful transaction](https://testnet.mstscan.com/tx/0xf6395ac130ab51f6bf7aac287d74471de027b3658278b6c28200e1c685d6f50d)
- GMP — Solapur Unit 2: [successful transaction](https://testnet.mstscan.com/tx/0x6b85f8b0caa87ff043f2aa6d5cfe9a44c712821d985d05c0cca6738dd2b741d4)
- SOP-014 v2.0: [successful transaction](https://testnet.mstscan.com/tx/0xc75bee9bcd5d55e93cbc4a5795367123288523a59a34d84ed6c533c5e5ecf009)
- CAPA-2026-04 (pending QA): [successful transaction](https://testnet.mstscan.com/tx/0x06e1d215cf300dd12e2ec3c9ff05bacc8ff508df36b8d45173e62ec917396255)

The explorer reports all four seeded transaction receipts as successful. The altered CoA PDF is only a local tamper-test file and is not registered. The SOP archive v1.0 is also recorded as part of the seeded version lineage. The user has now run the local recovery and confirmed the records appear in the app; the recovery created a timestamped backup of the prior `db.json`.

## Current limitations and risks

- This is a prototype, **not a validated 21 CFR Part 11 system** and not a guarantee of regulatory compliance.
- Demo users share one password; API sessions are held in process memory and reset when the backend restarts.
- Deterministic demo private keys are derived from a server secret and controlled by the backend. A transaction proves that a demo key signed it, not which human used the demo login. Supplier co-signing via the QA demo action is simulated and does not prove that an external company owns the wallet.
- Public verification returns readable reason text and salt when that off-chain preimage is available. If it has been lost, the API reports that the on-chain commitment cannot be independently checked. Never put personal data, batch secrets, or trade secrets in a decision reason.
- Metadata and files use local JSON/filesystem storage. There is no production database, resilient backup/retention system, or email reminder service.
- Testnet records are demonstration evidence, not production regulatory records. A registered hash proves file integrity against this registry; it does not prove issuer legitimacy or regulatory compliance.
- The upgraded registry has been deployed to the configured testnet. Older transactions remain at the old address and are not migrated into the new contract. See the deployment transaction and address above.

## Next manual steps

1. Put additional user-provided files in `backend/incoming-docs/`. When they are ready, review the files and metadata, then add them through the app's upload workflow; staging alone does not create records.
2. Do not redeploy or re-seed the existing pharma samples. Confirm hash verification, the SOP v1/v2 lineage, supplier co-sign, GMP expiry notice, pending CAPA, and the recovered-record reason-preimage warning.
3. Run `npm run build` and `npm run lint` from `frontend/`, and test separate user tabs, QR/hash verification, and original-versus-tampered CoA files.
4. The shared GitHub Pages site cannot reach a backend running only on your computer for other visitors. For a public demo, host the API at a reachable HTTPS URL, build the frontend with that API URL in `VITE_API_BASE_URL`, and allow the GitHub Pages origin in backend CORS. Keep local development pointed at `http://localhost:4000/api/v1`.

## Verification and update record

- The user has confirmed that the earlier local project worked after installing from the correct `backend\` and `frontend\` folders.
- On 2026-12-22, the user ran `npm install` successfully in `backend/` (`up to date`) and added `DEMO_SIGNER_SEED` after the initial server startup error. The user later confirmed the API health response below.
- That install reported two high-severity npm audit findings. They have not been investigated or automatically fixed; review them separately with `npm audit` before deciding on dependency changes.
- The expected six files are present in `backend/demo-docs/`, including the altered unregistered CoA and archived SOP v1 PDF.
- On 2026-12-22, an earlier deployment stopped before submitting a transaction because the configured chain ID was `4545` while the selected RPC reported `91562037`. The defaults were updated; the user's later deployment attempt passed network validation, so the chain-ID mismatch is no longer the current blocker.
- The user then deployed the upgraded registry successfully; the deployment, signer authorizations, and signer funding produced MSTScan transaction links, and `contract-config.json` was saved. The first `--seed` attempt created all six PDFs but failed with `transaction.wait is not a function`; the seeder was fixed to await the ethers transaction promise. The follow-on `provider destroyed` error came during cleanup. The user's subsequent seed run succeeded, as recorded below.
- The user confirmed the existing process on port 4000 is the API: `/api/health` returned `{"status":"ok","chainId":91562037,"contractConfigured":true}`. A JSON 404 at `/` is not a health-check failure.
- After the first seeder run exposed the promise/`.wait()` bug, the user reran it successfully: four demo records were seeded into `db.json` and MST; the altered CoA twin remained unregistered. All four printed transaction hashes were checked through the MSTScan API and report `status: ok`.
- At the user's earlier check, the authenticated dashboard returned zero documents. Inspection at that time found empty document/version/approval/notification/ledger arrays while login audit events remained; the five seeded upload PDFs were still in `backend/uploads/`. A stale API process could overwrite newer JSON with its in-memory snapshot. The user later restored the documents from the chain and confirmed they are visible; the original decision reasons and salts remain unrecoverable.
- On the recovery selection, the supplied `backend\db.json` path was confirmed to be the current empty database rather than a backup. The user chose reconstruction from the existing registry, ran it, and confirmed documents are now visible. The restore created a timestamped JSON backup and sent no transactions; decision reasons and salts remain unavailable.
- Public verification exposes `reasonProofStatus` and warns when the on-chain commitment remains but its off-chain preimage is unavailable. The API also rejects stale persistence when the on-disk JSON was changed by another process.
- An attempt to run the frontend build, lint, and `git status` from this assistant session was blocked before execution: the Windows command sandbox has no supported containment backend. These commands have therefore not been independently verified here.
- On 2026-12-22, a Git diff whitespace check was attempted after the verification UI updates; the shell was blocked before execution because this Windows environment has no supported containment backend. The frontend build/lint remain unverified, and no success is claimed.
- The recovery turn's `node --check` command was blocked by the Windows sandbox limitation. Editor diagnostics reported no errors in the restore script or modified backend/frontend files. The user subsequently ran the restore locally and confirmed the app shows the documents.
- Current VS Code problem diagnostics report no errors in the modified JavaScript, JSX, or Solidity files.
- On 2026-12-22, public verification was updated to keep auditor reason/salt details collapsed by default, display the commitment hash and registry/QA/co-sign timestamps, and move testnet/API disclosure into a collapsed architecture note. Verification, audit, detail, and sign-off copy was refined without changing backend routes or data. VS Code diagnostics report no errors in the five edited frontend files; production build and lint remain unverified.
- The local Vite app rendered the revised login and dashboard. Clicking a demo account filled the email/password, and login as Ananya reached the authenticated dashboard. A separately opened tab showed a fresh login rather than inheriting Ananya's session; completing a second user's login in parallel remains to be manually confirmed. The dashboard's zero-document result is now explained by the empty local database, not simply by a stale frontend view.
- Frontend build/lint and remaining browser flows (separate user tabs, QR, tamper verification, and adding further user files) remain unverified. Backend health, Solidity deployment, signer transactions, seeded document transactions, and successful local document visibility have been confirmed from user output and explorer API results.
- Before presenting, still verify the frontend flows for login, document upload, supplier co-sign, QA decision, QR/public verification, tamper detection, and renewal. Deployment, signer funding, and seeded-record transactions have been verified. All testnet data remains demonstration-only.
