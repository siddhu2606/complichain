// Single switch between the in-browser mock and the real backend.
// VITE_API_MODE=mock (default)  -> demo data, no server needed
// VITE_API_MODE=live            -> calls the CompliChain Express backend

import { httpApi } from './httpApi.js';
import { mockApi, ApiError } from './mockApi.js';

export const IS_MOCK = import.meta.env.VITE_API_MODE !== 'live';
export const api = IS_MOCK ? mockApi : httpApi;
export { ApiError };
