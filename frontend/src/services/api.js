// Single switch between the in-browser mock and the real backend.
// VITE_API_MODE=mock (default)  -> demo data, no server needed
// VITE_API_MODE=live            -> calls VITE_API_BASE_URL (Team A's Express backend)

import { httpApi } from './httpApi.js';
import { mockApi, ApiError } from './mockApi.js';

export const IS_MOCK = import.meta.env.VITE_API_MODE !== 'live';
export const api = IS_MOCK ? mockApi : httpApi;
export { ApiError };
