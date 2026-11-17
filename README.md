# CompliChain

Enterprise Compliance Management Platform, Team A.

**Live dashboard:** https://siddhu2606.github.io/complichain/ (demo data, sign in with any demo account, password `demo1234`)

| Folder | What it is |
|---|---|
| [`frontend/`](frontend/) | React dashboard: documents, expiry and renewals, approvals, verification, audit trail, reports. See its README. |

The hosted site runs in mock mode: data lives in your browser and nothing is sent to a server. Pushing to `main` redeploys it (`.github/workflows/deploy.yml`).

Blockchain integration (Hyperledger Fabric) is Team B's part. The dashboard displays their ledger status; see "For Team B" in `frontend/README.md`.
