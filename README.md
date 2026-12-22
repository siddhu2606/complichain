# CompliChain

**Pharmaceutical & Life Sciences Compliance Platform.**

See [PROJECT_STATUS.md](./PROJECT_STATUS.md) for the maintained implementation, run instructions, and current limitations.

A web application that helps pharmaceutical manufacturers manage quality and compliance records:
- store Certificates of Analysis (CoA), GMP certificates, SOPs, CAPA records and licences;
- see what is about to expire and renew it in time;
- submit records for QA review with a recorded decision;
- verify document fingerprints and version lineage on MST testnet;
- keep an audit trail;
- produce reports for management and auditors.

| | |
|---|---|
| **Live dashboard** | https://siddhu2606.github.io/complichain/ |
| **GitHub repository** | https://github.com/siddhu2606/complichain |
| **Demo password** | `demo1234` (for every demo account) |

> The live site runs on **demo data stored in your own browser**. Nothing you do is sent to a server or seen by anyone else. Use **Reset demo data** in the sidebar to start fresh.

---

## Contents

1. [The problem we are solving](#1-the-problem-we-are-solving)
2. [Who builds what (Team A vs Team B)](#2-who-builds-what-team-a-vs-team-b)
3. [Try it in 1 minute](#3-try-it-in-1-minute)
4. [What each screen does](#4-what-each-screen-does)
5. [How statuses work](#5-how-statuses-work)
6. [Rules the dashboard follows](#6-rules-the-dashboard-follows)
7. [Tech stack](#7-tech-stack)
8. [Run it on your own computer](#8-run-it-on-your-own-computer)
9. [Project structure](#9-project-structure)
10. [Demo mode and live mode](#10-demo-mode-and-live-mode)
11. [API the backend must provide](#11-api-the-backend-must-provide)
12. [For Team B (blockchain)](#12-for-team-b-blockchain)
13. [Hosting and deployment](#13-hosting-and-deployment)
14. [Colours and design](#14-colours-and-design)
15. [What was tested](#15-what-was-tested)
16. [Limitations and what is not built yet](#16-limitations-and-what-is-not-built-yet)
17. [Next steps](#17-next-steps)
18. [Working on it together](#18-working-on-it-together)
19. [Troubleshooting](#19-troubleshooting)
20. [Glossary](#20-glossary)

---

## 1. The problem we are solving

Companies in manufacturing, pharma, banking and IT must hold many valid documents: factory licences, ISO certificates, fire NOCs, pollution consents, audit reports, policies. Today these sit in shared folders and spreadsheets. Certificates expire without anyone noticing, approvals happen over email, and nobody can prove a file wasn't changed.

The problem statement asks for a platform that can:

| # | Requirement | Where it is in the dashboard |
|---|---|---|
| 1 | Manage compliance documents | **Documents**, **Upload**, **Document page** |
| 2 | Track certificate expiry and renewals | **Dashboard** expiry chart, **Renewals**, reminders |
| 3 | Automate approval workflows | **Approvals** queue, approve / reject / revoke |
| 4 | Keep tamper-proof audit logs | **Audit trail** (app side), ledger status from Team B |
| 5 | Provide dashboards and compliance reports | **Dashboard**, **Reports** (CSV and PDF) |

Our research-gap work focused on three things existing tools do badly:
- **proactive tracking:** warn before something expires, not after;
- **automated workflows:** no approvals by email;
- **executive dashboards:** one honest number for "are we audit-ready?".

---

## 2. Application components

| Team | Builds |
|---|---|
| **Frontend** | React dashboard, document workflows, dashboards, reports and file verification |
| **Backend** | Node/Express API, local JSON metadata and file storage, role checks and MST transaction signing |
| **MST registry** | Solidity contract for document hashes, entity addresses, QA decisions and renewal lineage |

The frontend uses browser-local mock data by default. The `backend/` folder contains the MST-connected development API and contract deployment code.

---

## 3. Try it in 1 minute

1. Open https://siddhu2606.github.io/complichain/
2. Click a demo account and press **Sign in** (password `demo1234` is filled in for you).

| Account | Role | Department | What they can do |
|---|---|---|---|
| **Ananya Rao** | Compliance officer | Regulatory Affairs | Everything: upload, approve, reject, revoke, audit trail, reports |
| **Rohan Mehta** | Administrator | IT | Same as compliance officer |
| **Priya Nair** | Department user | Quality Assurance | Upload and renew documents **for her own department only** |
| **Arjun Verma** | Department user | EHS | Same as Priya, for EHS |
| **Kabir Shah** | Auditor | Finance | **Read-only**, plus audit trail and file verification |

**A good demo path** (about 3 minutes):

1. Sign in as **Priya**.
2. Click **Upload document**, choose any PDF, fill in the form and click **Upload and send for approval**.
3. Sign out. Sign in as **Ananya** and open **Approvals**. Priya's document is waiting. Open it, enter the QA approval basis, and click **Approve**.
4. Open **Verify**, pick that document and drop the **same** PDF. The result is "Fingerprint matches". Drop a **different** file. The result is "Fingerprint does not match".
5. On the document page, click **Renew** and upload a new file. Version 2 is created and version 1 is kept.
6. Open **Audit trail**. Every step above is listed, and can be exported as CSV.
7. Open **Reports** and click **Print or save as PDF**.

---

## 4. What each screen does

### Dashboard
- **Audit-ready score:** the percentage of documents that are approved **and** not expired, with a plain-English explanation.
- **Four KPI tiles:** total documents, pending approval, expiring within 30 days, expired. Each tile opens the matching filtered list.
- **Expiry timeline:** a 12-month column chart of upcoming expiries. Hover a column to see which documents expire that month. A toggle shows the same data as a table.
- **Needs attention:** documents ranked HIGH / MEDIUM / LOW, each showing the **reason** (for example "Expired 12 days ago", "Waiting for approval 6 days").
- **Status breakdown:** approval, expiry and ledger status as three separate bars.
- **Readiness by department:** one bar per department, with counts of pending, expiring and expired documents.
- **Upcoming reminders** and **Recent activity**.
- Filters by **department** and **document type**.

### Documents
- A searchable, sortable list with pages.
- Filters: department, type, approval status, expiry state and ledger status. Filters are kept in the URL, so a filtered view can be shared.
- Every row shows three separate status chips: approval, expiry and ledger.

### Upload
- Drag and drop: PDF, PNG, JPG or DOCX, up to 10 MB.
- The file's **real type is checked from its contents**, so a `.txt` renamed to `.pdf` is refused.
- Choose **Save as draft** or **Upload and send for approval**.
- A "What happens next" panel explains the steps that follow.

### Document page
- Details, the SHA-256 fingerprint (hash) and the three statuses.
- Tabs:
  - **History:** application and ledger entries, each tagged with where it came from.
  - **Decisions:** approvals and rejections, with reasons.
  - **Reminders:** the 60 / 30 / 7 / 0-day schedule.
- **Versions:** every version is kept, and each can be downloaded.
- Actions shown depend on your role: Download, Verify, Renew, Submit, Approve, Reject, Revoke.

### Approvals
- **Queue:** documents waiting for a decision, with how many days each has waited (the target is 5 days).
- **Rejected:** what was sent back and why.
- You **cannot approve your own upload**, and reject or revoke **requires a reason**.

### Renewals
- Tabs: **Expired**, **Due within 30 days**, **31 to 90 days**, **Later**.
- Shows the reminder schedule for each document, plus a **Renew** button.
- A renewal creates a **new version** and never overwrites the old file or its hash.

### Verify
Upload a file to check it against a stored document. Each check has its own result:
- **File integrity:** the file matches the current version, matches an older version, or doesn't match.
- **Approval status**
- **Expiry**
- **Revocation**
- **Ledger comparison:** shows "Not checked" until Team B's adapter is connected.

A panel also explains **what a match proves** (the file is unchanged) and **what it does not prove** (that the issuer is genuine).

### Audit trail
- Every action, with who did it, when (in UTC) and a correlation ID.
- Search by document, person or correlation ID; filter by action and person. Export to CSV.
- A notice explains that the database log alone is **not** tamper-proof. The ledger (Team B) provides that.

### Reports
- Compliance by department and by document type, plus a 90-day action list.
- Download the full register as **CSV**, or **Print or save as PDF**.

---

## 5. How statuses work

Every document has **three separate statuses**. They are never merged into one colour.

| Status | Values | Meaning |
|---|---|---|
| **Approval** | Draft, Pending approval, Approved, Rejected, Revoked | Where it is in the workflow |
| **Expiry** (calculated from the expiry date) | Valid, Expiring (30 days or less), Expired | Whether it is still in date |
| **MST registry** | Not submitted, Pending, Registered, Failed, Unknown | Whether its hash is on MST |

**Audit-ready** means Approved **and** not Expired.

The workflow:

```
Draft â”€â”€submitâ”€â”€> Pending approval â”€â”€approveâ”€â”€> Approved â”€â”€revokeâ”€â”€> Revoked
                        â”‚
                        â””â”€â”€reject (reason)â”€â”€> Rejected â”€â”€fix & resubmitâ”€â”€> Pending approval

Approved/Expiring/Expired â”€â”€renew (new file)â”€â”€> new version, Pending approval (old version kept)
```

**Reminders** go out 60, 30 and 7 days before expiry, and on the expiry day. In the real system a scheduled backend job sends them; in the demo they are simulated.

---

## 6. Rules the dashboard follows

These come from the Team A rulebook:

- Approval, expiry and ledger status are **kept separate**.
- **Never show success** when something is pending or unknown. Only "Registered" counts as confirmed on the ledger.
- A **hash match proves the file is unchanged**, not that the issuer is genuine.
- **SHA-256 is calculated on the server** in the real system. The browser only does it in demo mode.
- A **renewal is a new version**. The old file and hash are never overwritten.
- **Access control is enforced by the backend.** The UI only hides buttons a user can't use.
- The **database audit table is not tamper-proof by itself**, and the UI says so.
- **Colour is never the only signal.** Every status has an icon and a text label.

---

## 7. Tech stack

| Part | Choice |
|---|---|
| UI framework | React 19 |
| Build tool | Vite 8 |
| Routing | React Router 7 |
| Icons | lucide-react |
| Fonts | Plus Jakarta Sans (text), IBM Plex Mono (hashes, numbers) |
| Charts | Hand-written SVG (no chart library) |
| Linting | oxlint |
| Hosting | GitHub Pages, deployed by GitHub Actions |
| Backend | Node.js + Express, local JSON metadata and file storage |
| Registry | Solidity smart contract deployed to MST testnet with ethers v6 |

---

## 8. Run it on your own computer

**You need:** [Node.js](https://nodejs.org) 20 or newer, and [Git](https://git-scm.com).

```powershell
Set-Location .\backend
Copy-Item .env.example .env
npm install
npm run wallet
# Add the generated key to .env, fund the wallet, then deploy:
npm run deploy
npm start
```

In another PowerShell window:

```powershell
Set-Location .\frontend
npm install
Copy-Item .env.example .env.local
# Set VITE_API_MODE=live in .env.local, then:
npm run dev
```

Open http://localhost:5173 and sign in with any demo account.

| Command (run inside `frontend/`) | What it does |
|---|---|
| `npm run dev` | Starts the dev server with live reload |
| `npm run build` | Makes a production build in `frontend/dist/` |
| `npm run preview` | Serves the production build locally |
| `npm run lint` | Checks the code for problems |

---

## 9. Project structure

```
complichain/
â”œâ”€â”€ README.md                     â† this file
â”œâ”€â”€ .github/workflows/deploy.yml  â† builds and publishes to GitHub Pages on every push to main
â””â”€â”€ frontend/
    â”œâ”€â”€ README.md                 â† short developer notes
    â”œâ”€â”€ index.html
    â”œâ”€â”€ vite.config.js            â† BASE_PATH setting for GitHub Pages
    â”œâ”€â”€ .env.example              â† copy to .env.local to switch to the real backend
    â”œâ”€â”€ public/favicon.svg
    â””â”€â”€ src/
        â”œâ”€â”€ App.jsx               â† routes
        â”œâ”€â”€ main.jsx              â† entry point, loads fonts and styles
        â”œâ”€â”€ pages/                â† one file per screen
        â”‚   â”œâ”€â”€ Login.jsx  Dashboard.jsx  Documents.jsx  DocumentDetail.jsx
        â”‚   â”œâ”€â”€ Upload.jsx  Approvals.jsx  Renewals.jsx  Verify.jsx
        â”‚   â””â”€â”€ AuditTrail.jsx  Reports.jsx
        â”œâ”€â”€ components/
        â”‚   â”œâ”€â”€ Layout.jsx        â† sidebar, top bar, navigation counts
        â”‚   â”œâ”€â”€ StatusChip.jsx    â† the approval / expiry / ledger chips
        â”‚   â”œâ”€â”€ ExpiryChart.jsx   â† 12-month expiry chart + table view
        â”‚   â”œâ”€â”€ FileDrop.jsx      â† drag-and-drop file picker
        â”‚   â”œâ”€â”€ DecisionModal.jsx â† approve / reject / revoke dialog
        â”‚   â”œâ”€â”€ events.jsx        â† labels and icons for audit events
        â”‚   â””â”€â”€ ui.jsx            â† cards, buttons, tabs, modal, toast, etc.
        â”œâ”€â”€ context/AuthContext.jsx â† signed-in user
        â”œâ”€â”€ services/
        â”‚   â”œâ”€â”€ api.js            â† picks demo or real backend
        â”‚   â”œâ”€â”€ mockApi.js        â† demo backend (runs in the browser)
        â”‚   â”œâ”€â”€ httpApi.js        â† real backend client (REST)
        â”‚   â”œâ”€â”€ seed.js           â† demo departments, users and 30 documents
        â”‚   â”œâ”€â”€ status.js         â† statuses, roles, permissions, expiry rules
        â”‚   â”œâ”€â”€ format.js         â† dates, file sizes, CSV helpers
        â”‚   â””â”€â”€ hash.js           â† SHA-256 and file-type checks (demo mode)
        â””â”€â”€ styles/app.css        â† all styling; colour tokens at the top
```

---

## 10. Demo mode and live mode

The dashboard works **without a backend**. `src/services/mockApi.js` behaves like the real backend and stores data in the browser's localStorage, under the key `complichain.mock.v1`.

To use the Express backend, create `frontend/.env.local`:

```
VITE_API_MODE=live
VITE_API_BASE_URL=http://localhost:4000/api/v1
```

Restart `npm run dev`. The pages don't change, because they all go through `src/services/api.js`. In live mode, the login token is kept in sessionStorage under `complichain.token`, and requests send it as a Bearer token.

---

## 11. Backend API

Base URL: `/api/v1`. The Express backend implements the routes below and the additional routes used by the UI. JSON fields are camelCase (`approvalStatus`, `blockchainStatus`, `sha256Hash`, `expiryDate`) and response shapes follow `mockApi.js`.

**From the rulebook:**

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/login` | Sign in, returns a token and the user |
| GET | `/documents` | List with filters, sort and pages |
| POST | `/documents` | Upload (multipart form) |
| GET | `/documents/:id` | One document with versions, decisions and reminders |
| POST | `/documents/:id/approve` | Approve |
| POST | `/documents/:id/reject` | Reject (reason required) |
| POST | `/documents/:id/verify` | Check an uploaded file against the stored hash |
| GET | `/documents/:id/history` | Application and ledger history |
| GET | `/dashboard` | Counts for the dashboard |
| GET | `/audit-events` | Audit trail |

**Additional endpoints used by the UI:**

| Method | Endpoint | Why |
|---|---|---|
| GET | `/auth/me` | Restore the session after a page reload |
| GET | `/departments` | Fill the department filters |
| POST | `/documents/:id/submit` | Send a draft or rejected document for approval |
| POST | `/documents/:id/versions` | Renewal: new version, old hash kept |
| POST | `/documents/:id/revoke` | Revoke with a reason |
| GET | `/documents/:id/file?versionId=` | Authorised file download |
| GET | `/renewals` | Documents with their reminder schedule |

---

## 12. MST registry

The browser never receives an MST private key and never sends transactions directly. The backend computes SHA-256 from the uploaded bytes, submits the fingerprint and minimal metadata to the contract, and returns transaction hashes to the UI.

| Screen | What it shows | Field |
|---|---|---|
| Dashboard, "Status breakdown" | Count per ledger status | `GET /dashboard` â†’ `blockchain: { NOT_SUBMITTED, PENDING, REGISTERED, FAILED, UNKNOWN }` |
| Documents list, document page, reports | Ledger chip | `blockchainStatus` on each document |
| Document page, History tab | Ledger entries, tagged "Ledger" | `GET /documents/:id/history` â†’ items with `source: "LEDGER"`, `action`, `timestamp`, `details.transactionId` |
| Verify | "Ledger comparison" check | `POST /documents/:id/verify` â†’ `ledger: { compared: true, match: true/false, transactionId }` |

In frontend mock mode:
- verify returns `ledger: { compared: false, reason: "ADAPTER_NOT_CONNECTED" }`, and the UI shows **"Not checked"**;
- new uploads stay **Not submitted**;
- ledger values in the demo data are **samples** and are labelled as samples.

The live MST backend enforces these rules:
- Only `REGISTERED` is shown as confirmed. `PENDING`, `FAILED` and `UNKNOWN` are never shown as success.
- A hash match is described as "this file is unchanged", not as "the issuer is genuine".

---

## 13. Hosting and deployment

- The site is hosted free on **GitHub Pages** at https://siddhu2606.github.io/complichain/
- **Every push to `main` redeploys it automatically**, usually in under a minute. The workflow is `.github/workflows/deploy.yml`.
- The workflow:
  1. installs dependencies;
  2. builds with `BASE_PATH=/complichain/` (the site lives in a sub-folder);
  3. copies `index.html` to `404.html` so links like `/renewals` still work after a page refresh;
  4. publishes the build.
- Watch the progress in the repo's **Actions** tab.
- To redeploy without changing code: **Actions â†’ Deploy dashboard to GitHub Pages â†’ Run workflow**.

To publish a change:

```bash
cd complichain
git add .
git commit -m "Describe your change"
git push
```

---

## 14. Colours and design

**Blue-teal** for text accents, tabs, buttons and charts, and **white** for almost everything else, so the dashboard looks clean and calm.

| Token | Hex | Used for |
|---|---|---|
| `--bt-950` | `#083344` | Headings, darkest text |
| `--bt-700` | `#0E7490` | Primary colour: buttons, active tabs, near-term chart columns |
| `--bt-300` | lighter teal | Later chart columns, soft accents |
| `--bt-50` | `#F2FAFB` | Very light tint behind sections |
| `--surface` | `#FFFFFF` | Cards and page background |

Status colours (always shown with an icon and a label):

| Meaning | Hex |
|---|---|
| Good (approved, valid, registered) | `#0E7490` |
| Warning (expiring, pending) | `#E3A008` |
| Bad (expired, rejected, failed) | `#D9483B` |
| Neutral (draft, not submitted) | `#B5CDD3` |
| Dark (revoked, unknown) | `#27303B` |

The palette was checked for colour-blind readers. To change the theme, edit the `--bt-*` variables at the top of `frontend/src/styles/app.css`; everything else follows.

The layout works on desktop, tablet and phone (tested at 390 px wide). **Reports** has print styles for saving as PDF.

---

## 15. What was tested

An automated browser test ran these 23 checks, and all passed with no console errors:

- A department user sees only their own department's documents and cannot open the audit trail.
- A fake file (text renamed to `.pdf`) is refused.
- A new upload goes to **Pending approval** with ledger **Not submitted**.
- The uploader cannot approve their own document.
- Rejecting without a reason is refused. Approving works, and the ledger stays **Not submitted**.
- Verify: the same file **matches**, a changed file **does not match**, and the old file after a renewal **matches an older version**.
- A renewal creates version 2 and keeps version 1.
- The audit trail records the renewal and the verification.
- The auditor is read-only.
- Dashboard numbers equal the counts in the filtered document list.
- No sideways scrolling on a phone-sized screen.

The live GitHub Pages site was also checked: sign-in, the dashboard, and opening an inner page directly.

---

## 16. Limitations and what is not production-ready

- The backend is a local development prototype using `db.json` and local file storage, not a production database or backed-up records system.
- Backend demo accounts use a shared password; sessions are held in memory and all on-chain decisions use the contract-owner wallet.
- This is **not a validated 21 CFR Part 11 system** and does not guarantee regulatory compliance. Production use requires validated identity and electronic-signature controls, individual signing credentials, record retention, access-control testing and operational procedures.
- The MST testnet and explorer endpoint must be confirmed against current network documentation. Testnet records are not production evidence.
- Blockchain data is public and irreversible. Never put personal data, confidential batch data or sensitive approval comments on-chain.
- Expiry reminders are scheduled in the local backend but are not email notifications.

---

## 17. Next steps

1. Follow `backend/README.md` to generate a wallet, fund it with testnet tokens and deploy the registry.
2. Switch the frontend to `VITE_API_MODE=live` and test the API routes and role restrictions.
3. Add automated backend and smart-contract tests, including access-control and renewal edge cases.
4. Replace demo accounts and local JSON storage with production identity, secure storage, durable databases, backups and monitoring.
5. Complete a formal regulatory validation before describing the product as 21 CFR Part 11 compliant.

---

## 18. Working on it together

Friends can contribute like this:

1. Ask to be added as a collaborator (**Settings â†’ Collaborators**), or fork the repo.
2. Clone it and create a branch:
   ```bash
   git clone https://github.com/siddhu2606/complichain.git
   cd complichain
   git checkout -b my-change
   ```
3. Make your change, run `npm run build` inside `frontend/` to make sure it still builds, then push your branch:
   ```bash
   git add .
   git commit -m "What I changed"
   git push -u origin my-change
   ```
4. Open a **Pull Request** on GitHub. When it is merged into `main`, the live site updates by itself.

Tips:
- Keep new screens in `src/pages/` and shared pieces in `src/components/`.
- Use the colour tokens in `app.css`, not new hex values.
- Pages should only import `services/api.js`, never `mockApi.js` or `httpApi.js` directly.

---

## 19. Troubleshooting

| Problem | Fix |
|---|---|
| Demo data looks strange or broken | Click **Reset demo data** in the sidebar |
| `npm` not found | Install Node.js 20+ and reopen the terminal |
| Port 5173 already in use | Close the other dev server, or run `npm run dev -- --port 5174` |
| Live site shows an old version | Wait a minute after pushing, then hard-refresh (Ctrl + Shift + R). Check the **Actions** tab for a failed run |
| Blank page on the live site | Make sure `BASE_PATH` in the workflow matches the repo name (`/complichain/`) |
| Dev server stops by itself | The computer may be low on memory. Close some apps and run `npm run dev` again |

---

## 20. Glossary

| Term | Meaning |
|---|---|
| **SHA-256 hash / fingerprint** | A 64-character code calculated from a file. If even one byte changes, the code changes completely. |
| **Audit-ready** | Approved and not expired |
| **Expiring** | Expires within 30 days |
| **Revoked** | Withdrawn after approval (for example, the certificate was cancelled), with a reason |
| **Version** | Each renewal is a new version. Older versions and their hashes are kept. |
| **Ledger** | Team B's blockchain record (Hyperledger Fabric) of document hashes |
| **Adapter** | Team B's service that our backend calls to write to and read from the ledger |
| **RBAC** | Role-based access control: what each role is allowed to do |
| **Mock / demo mode** | The app runs on fake data in the browser, with no backend |

---

*CompliChain Â· Team A Â· Industrial project*
