# CompliChain pharmaceutical compliance backend

This Windows-friendly Express API stores document metadata and uploaded files locally, and records each file SHA-256 hash, QA decision and renewal on the MST testnet. It is designed to work with the existing Vite client through `frontend/src/services/httpApi.js`.

## Requirements

- Windows PowerShell or Command Prompt
- Node.js 20 or newer
- MST testnet JSON-RPC endpoint for chain ID 91562037
- Testnet tokens in the deployer wallet for contract deployment, signer authorization, and demo wallet funding

## Set up the backend

Run these commands from the repository root in PowerShell:

```powershell
Set-Location .\backend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm install
npm run wallet
```

Copy the printed private key into `backend/.env` as `MST_PRIVATE_KEY` and the printed 32-byte seed as `DEMO_SIGNER_SEED`. Preserve both values: the seed deterministically derives all demo user wallets. If `.env` already has an `MST_PRIVATE_KEY`, do not replace it just to add the new seed. Keep both secrets private and fund the deployer wallet with MST testnet tokens before continuing.

The default `.env.example` uses the MST testnet RPC endpoint (`https://testnetrpc.mstblockchain.com`) and chain ID `91562037`, which is the chain ID the endpoint reported during the deployment attempt. The bare `https://mstblockchain.com` host is the project website, not the JSON-RPC endpoint. Set `MST_CHAIN_ID` to the verified chain ID for the RPC you choose; deployment checks that the RPC reports the configured value. MSTScan currently warns that this testnet will shut down after 31 January 2027 and directs developers to migrate to the Coral Testnet. Verify the Coral RPC and chain ID with MST before migrating.

## Compile and deploy

From `backend/`:

```powershell
npm run deploy
```

The script compiles `PharmaComplianceRegistry.sol` using the `solc` JavaScript package with the optimizer and IR pipeline enabled, deploys with ethers v6, and overwrites `contract-config.json`. It authorizes the derived demo uploader and QA addresses, then funds each wallet with `DEMO_WALLET_FUNDING` test tokens if its balance is below that amount. This requires enough test tokens in the deployer wallet for deployment, authorization, and funding transactions. Application writes are signed by the corresponding server-derived demo wallet; the deployer key is only used for deployment, administration, and initial wallet funding.

## Start the API and frontend

Start the backend from `backend/`:

```powershell
npm start
```

In a second PowerShell window, configure and start the frontend:

```powershell
Set-Location .\frontend
Copy-Item .env.example .env.local
```

Edit `frontend/.env.local` to contain:

```dotenv
VITE_API_MODE=live
VITE_API_BASE_URL=http://localhost:4000/api/v1
```

Then run:

```powershell
npm install
npm run dev
```

Open the Vite URL (normally `http://localhost:5173`). The backend starts with demo users and a shared `DEMO_PASSWORD` (default `demo1234`):

- `ananya.rao@complichain.demo` — Compliance officer
- `rohan.mehta@complichain.demo` — Administrator
- `priya.nair@complichain.demo` — Quality Assurance department user
- `arjun.verma@complichain.demo` — Environment, Health & Safety department user
- `kabir.shah@complichain.demo` — Read-only auditor
- `lab@deccanfinechem.demo` — Deccan Fine Chemicals Ltd. supplier demo account

The health endpoint is `http://localhost:4000/api/health`. It reports whether the deployed contract configuration exists; actual RPC access is checked when a chain operation is requested.

## API and chain workflow

The frontend-compatible API is rooted at `/api/v1` and implements login/session restoration, departments, document search and filters, dashboard summaries, upload, submit, approval, rejection, revocation, renewal, file verification and downloads, renewals, document history and audit event pagination. Compatibility aliases include `POST /api/documents/upload`, `POST /api/documents/:id/approve`, `POST /api/documents/:id/reject`, `POST /api/documents/:id/renew`, `POST /api/documents/:id/supplier-cosign`, and public `POST /api/documents/verify`.

An upload hashes the original file bytes with SHA-256, records the hash, uploader wallet, and entity/supplier address on MST, then saves the file and its metadata in `uploads/` and `db.json`. QA approval/rejection and revocation require password re-entry and submit a salted Keccak-256 reason commitment; the readable reason and salt stay off-chain. CoA approval is blocked until the supplier demo wallet co-signs. Renewal creates a new version with the previous hash as its on-chain parent and marks the earlier registry record `SUPERSEDED`.

The public verification route does not need a CompliChain login:

```text
POST http://localhost:4000/api/v1/documents/verify
Content-Type: multipart/form-data
file=<certificate>
```

It hashes the received file and queries the registry. A hash absent from the registry is reported as `TAMPERED_OR_UNKNOWN`: a hash lookup cannot tell whether a file was altered or was simply never registered.

QR links open `/verify?hash=<sha256>` without a login. The API supports public lookup through `GET /api/v1/documents/verify-hash/:hash`; the authenticated detail endpoint `GET /api/v1/documents/:id/qr` returns a PNG data URL. When the off-chain reason and salt are available, public verification includes them so the commitment can be checked. For recovered demo records whose original preimages were lost, it reports that verification is unavailable. Treat any returned reason as public and never enter confidential information.

## Synthetic pharmaceutical demo records

From `backend/`, create clearly watermarked sample PDFs (no on-chain writes):

```powershell
npm run seed:pharma
```

To also submit the sample records to the current registry and append metadata to `db.json`:

```powershell
npm run seed:pharma -- --seed
```

The generated files are written to `demo-docs/`. Every sample is prominently marked `DEMO COPY - NOT VALID` and explicitly disclaims real lab, supplier, regulatory, or legal status. The altered CoA twin is never registered. The seed command is one-time for a registry and refuses to overwrite a previously seeded database.

If the seeded chain records exist but their local metadata was lost, restore the metadata from the matching files already in `uploads/` without sending transactions:

```powershell
# Stop the backend with Ctrl+C in its terminal first.
npm run restore:pharma
npm start
```

The restore command checks that the backend port is stopped, verifies every saved file hash against the configured registry, and preserves the current JSON as `db.json.restore-<timestamp>.bak`. It refuses to overwrite existing pharma demo records. Chain transactions, timestamps, signer addresses, supplier co-signs, statuses, and the SOP version link are reconstructed from registry state and events. Decision reasons and salts cannot be recovered; public verification will explicitly report that the reason preimage is unavailable. The backend also refuses to save if `db.json` changes outside its process, preventing a stale in-memory snapshot from overwriting a newer database.

## Additional user-provided documents

Place extra files in `backend/incoming-docs/`. This is a staging folder only: adding a file there does not upload it, create a CompliChain record, or register its hash on MST. When the files are ready, review their type and metadata, then add them through the app's upload workflow (or request a deliberate import flow). Do not place unreviewed files in `uploads/` or edit `db.json` manually. Staged documents are excluded from Git by default to avoid accidentally committing confidential records.

For a physical-phone QR scan on the same Wi-Fi network, set `FRONTEND_URL` and `FRONTEND_ORIGIN` in `backend/.env` to the PC's reachable LAN address, set frontend `VITE_API_BASE_URL` to that PC's address on port `4000`, then start Vite with `npm run dev -- --host 0.0.0.0`. Restart both servers after changing the environment files.

Pharma categories accepted by the UI include `COA`, `GMP`, `SOP` and `CAPA`. Legacy document types remain supported for existing pages. If no entity address is supplied, the uploader's demo wallet is recorded; CoA records default to the Deccan supplier demo wallet. A supplied address is only an association; this prototype does not verify that an external organization owns or controls it.

## Manual end-to-end check

1. Confirm the deployer wallet has MST testnet tokens and run `npm run deploy`.
2. Open `contract-config.json` and confirm it contains the deployed address and ABI. Keep this generated file out of Git.
3. Start both servers, set the frontend to live mode, and sign in with a demo account.
4. As a department user, upload a small valid PDF as a CoA or GMP document. Copy the returned fingerprint and transaction hash from the document detail page.
5. Open the transaction link from the document page on MSTScan and confirm the registry transaction is mined.
6. As a different user, enter an approval basis and approve the document. Confirm the approval transaction and its timestamp appear in the document history and MSTScan.
7. Use `/verify?hash=<sha256>` or upload the original PDF to public verification; it should show its registry proof. Upload the altered CoA twin; it should return `TAMPERED_OR_UNKNOWN`.
8. Upload a renewal and confirm the version label increments and the previous hash is linked on-chain.

Use the [official MST testnet faucet](https://faucet.mstblockchain.com/) or other official testnet funding instructions to obtain test tokens. This project does not request an MST portal account.

## Five-minute live demo checklist

1. **0:00–0:45 — Ready check:** Open `http://localhost:4000/api/health`, confirm `contractConfigured: true`, then confirm the current MST testnet explorer is reachable.
2. **0:45–1:30 — Supplier proof:** Open the seeded CoA detail. Show the supplier co-sign badge and open its supplier transaction on MSTScan.
3. **1:30–2:30 — QA sign-off:** Open the pending CAPA as Ananya or Rohan, re-enter `demo1234`, add a synthetic review reason, approve, and open the resulting transaction. Confirm only a reason hash is on-chain.
4. **2:30–3:30 — QR verification:** Open the approved GMP or CoA record, open its QR link in a private/incognito window, and check the public report's QA wallet, timestamp, transaction links, and reason commitment.
5. **3:30–4:30 — Tamper test:** Upload `CoA_Paracetamol_IP_Batch_PCM2026A_TAMPERED.pdf` on `/verify`. It must report `TAMPERED_OR_UNKNOWN`; the original file should report `AUTHENTIC`.
6. **4:30–5:00 — Lifecycle:** Show the GMP renewal alert at 11 days and the SOP v2.0 record with its superseded v1.0 hash lineage.

**Network lifecycle warning:** MSTScan currently displays a notice that the MST Chain Testnet will be shut down after **31 January 2027**. Confirm the network's replacement/deprecation plan before deploying; the endpoint and chain ID are environment-configurable, but a registry deployed to a retired testnet will no longer be useful.

## Important compliance and security limits

This is a development prototype, **not a validated 21 CFR Part 11 system and not a guarantee of regulatory compliance**. Demo authentication uses one shared password and API sessions are kept in process memory. Deterministic demo private keys are derived from a server secret and controlled by the backend; they are demonstration identities, not individual human-controlled credentials. A transaction proves that a demo key signed it, not which human used the demo login. Supplier co-signing through the QA demo action is also simulated and does not prove an external supplier controls the wallet.

The database and uploaded files are local JSON/filesystem data, not a transactional or backed-up records system. The backend must be hardened and validated before production: use individual identities and signing credentials, validated electronic-signature meaning and re-authentication, secure file storage and backups, access-control testing, operational monitoring, and a compliant record-retention process.

Document hashes, wallet addresses, categories, version data and reason commitments written by the contract are public and irreversible. Readable decision reasons and salts are stored in local `db.json` and returned by public verification so the commitment can be checked; do not put personal data, confidential batch details, trade secrets, or other sensitive information in them. Store only a cryptographic fingerprint and the minimum public metadata required for independent verification.

The testnet and explorer URL must be independently verified before relying on them. Testnet records are not production evidence, and an unregistered/unknown hash is not by itself proof of tampering.
