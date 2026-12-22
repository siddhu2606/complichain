// REST client for the real Team A backend. Same surface as mockApi.js.
// The browser only talks to the CompliChain API. MST RPC credentials and
// registry transactions stay on the backend, never in the browser.

import { ApiError } from './mockApi.js';

const BASE = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
const TOKEN_KEY = 'complichain.token';

function token() {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

async function request(method, path, { body, form, query, blob } = {}) {
  const url = new URL(BASE + path, window.location.origin);
  Object.entries(query || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  });
  const headers = {};
  const t = token();
  if (t) headers.Authorization = `Bearer ${t}`;
  if (body) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(url, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection and try again.');
  }
  if (!res.ok) {
    let payload = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    const err = (payload && payload.error) || payload || {};
    throw new ApiError(res.status, err.code || 'HTTP_ERROR', err.message || `Request failed (${res.status}).`);
  }
  if (blob) return res;
  return res.status === 204 ? null : res.json();
}

function documentForm(fields) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') form.append(k, v);
  });
  return form;
}

export const httpApi = {
  mode: 'live',

  async login(email, password) {
    const out = await request('POST', '/auth/login', { body: { email, password } });
    try {
      sessionStorage.setItem(TOKEN_KEY, out.token);
    } catch {
      /* ignore */
    }
    return out;
  },
  async me() {
    if (!token()) return null;
    return request('GET', '/auth/me');
  },
  async logout() {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
  demoAccounts: async () => [],
  listDepartments: () => request('GET', '/departments'), // proposed

  listDocuments: (params) => request('GET', '/documents', { query: params }),
  getDocument: (id) => request('GET', `/documents/${id}`),
  uploadDocument: ({ renewOf, ...fields }) =>
    renewOf
      ? request('POST', `/documents/${renewOf}/versions`, { form: documentForm(fields) }) // proposed: renewal = new version
      : request('POST', '/documents', { form: documentForm(fields) }),
  submitDocument: (id) => request('POST', `/documents/${id}/submit`), // proposed
  approveDocument: (id, signature) => request('POST', `/documents/${id}/approve`, { body: signature }),
  rejectDocument: (id, signature) => request('POST', `/documents/${id}/reject`, { body: signature }),
  revokeDocument: (id, signature) => request('POST', `/documents/${id}/revoke`, { body: signature }),
  supplierCosign: (id) => request('POST', `/documents/${id}/supplier-cosign`),
  getDocumentQr: (id) => request('GET', `/documents/${id}/qr`),
  publicVerifyByHash: (hash) => request('GET', `/documents/verify-hash/${encodeURIComponent(hash)}`),
  publicVerifyFile: (file) => request('POST', '/documents/verify', { form: documentForm({ file }) }),
  verifyDocument: (id, file) => request('POST', `/documents/${id}/verify`, { form: documentForm({ file }) }),
  getHistory: (id) => request('GET', `/documents/${id}/history`),
  async downloadDocument(id, versionId) {
    const res = await request('GET', `/documents/${id}/file`, { query: { versionId }, blob: true }); // proposed
    const name = /filename="?([^";]+)"?/.exec(res.headers.get('Content-Disposition') || '');
    return { blob: await res.blob(), fileName: name ? name[1] : 'document' };
  },

  getDashboard: (params) => request('GET', '/dashboard', { query: params }),
  async getNavCounts() {
    const d = await request('GET', '/dashboard');
    return { pendingApprovals: d.approval.PENDING_APPROVAL, renewalsDue: d.expiry.EXPIRING + d.expiry.EXPIRED };
  },
  listRenewals: () => request('GET', '/renewals'), // proposed
  listAuditEvents: (params) => request('GET', '/audit-events', { query: params }),
  resetDemoData: async () => null,
};
