import axios from 'axios';
import { useAuthStore } from '@/stores/authStore';
import type { UserRole } from '@/types';
import { signInAddress } from '@/utils/address';

// Allow _retry flag on axios request configs without casting everywhere
declare module 'axios' {
  interface InternalAxiosRequestConfig {
    _retry?: boolean;
  }
}

// In production, VITE_API_URL_PROD overrides (set via hosting env vars).
// Fallback is relative /api/v1 so the vite preview proxy works for LAN/phone testing.
const BASE_URL =
  import.meta.env.MODE === 'production'
    ? (import.meta.env.VITE_API_URL_PROD ?? '/api/v1')
    : (import.meta.env.VITE_API_URL_DEV ?? 'http://localhost:8000/api/v1');

const apiClient = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true, // send/receive httpOnly refresh cookie
});

// Sends the access token with every request.

apiClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// When the server answers 401, ask once for a new access token and send the request again.
// Requests that fail meanwhile wait in `failedQueue`. If no new token comes, the person is signed out.

let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: unknown) => void;
}> = [];

function processQueue(error: unknown, token: string | null): void {
  failedQueue.forEach(({ resolve, reject }) => {
    if (error) reject(error);
    else resolve(token!);
  });
  failedQueue = [];
}

function clearSessionAndRedirect(reason?: 'role-changed'): void {
  // Read before the session is cleared: clearing it already moves the page to sign in.
  const signIn = reason ? `/login?reason=${reason}` : signInAddress();
  useAuthStore.getState().clearUser();
  if (!window.location.pathname.includes('/login')) window.location.href = signIn;
}

/** End the session when the server's role differs from the stored user's (a roleless requester reads as user). Returns whether it was cleared. */
export function reconcileRole(serverRole: UserRole | null): boolean {
  const cached = useAuthStore.getState().user;
  if (!cached || (serverRole ?? 'user') === cached.role) return false;
  clearSessionAndRedirect('role-changed');
  return true;
}

/** How long to wait for another tab's new token before signing out. */
const OTHER_TAB_WAIT_MS = 3000;

/** A token another tab stored after `before`, or null if none arrives in time. */
async function tokenFromAnotherTab(before: string | null): Promise<string | null> {
  const deadline = Date.now() + OTHER_TAB_WAIT_MS;
  while (Date.now() < deadline) {
    const now = useAuthStore.getState().token;
    if (now && now !== before) return now;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // A 401 to a request sent with no session (signing in, a password link) is the server's answer, not an expired token.
    const hadSession = !!originalRequest?.headers?.Authorization;
    if (error.response?.status !== 401 || originalRequest._retry || !hadSession) {
      return Promise.reject(error);
    }

    // Queue concurrent 401s while a refresh is already in progress. Marked as
    // retried, so a replay that still fails does not start a second refresh.
    if (isRefreshing) {
      originalRequest._retry = true;
      return new Promise<string>((resolve, reject) => {
        failedQueue.push({ resolve, reject });
      }).then((token) => {
        originalRequest.headers.Authorization = `Bearer ${token}`;
        return apiClient(originalRequest);
      });
    }

    originalRequest._retry = true;
    isRefreshing = true;
    const tokenBefore = useAuthStore.getState().token;

    try {
      // Use bare axios (not apiClient) to avoid triggering this interceptor again
      const { data } = await axios.post<{ accessToken: string; role: UserRole | null }>(
        `${BASE_URL}/auth/refresh/`,
        {},
        { withCredentials: true }
      );

      // jwt_refresh() re-reads the assignment from the database on every
      // rotation, so this is where an admin's promotion or demotion first
      // reaches a session that is still being used.
      if (reconcileRole(data.role)) {
        const err = new Error('Role changed, re-authentication required');
        processQueue(err, null);
        return Promise.reject(err);
      }

      const newToken = data.accessToken;
      // The request interceptor reads the store on every call, so updating
      // the store is what makes replayed + future requests use the new token.
      useAuthStore.getState().setToken(newToken);
      processQueue(null, newToken);
      originalRequest.headers.Authorization = `Bearer ${newToken}`;
      return apiClient(originalRequest);
    } catch (refreshError) {
      // Another tab may have just used the refresh cookie. Its new token arrives through storage, so wait for it.
      const newer = await tokenFromAnotherTab(tokenBefore);
      if (newer) {
        processQueue(null, newer);
        originalRequest.headers.Authorization = `Bearer ${newer}`;
        return apiClient(originalRequest);
      }
      processQueue(refreshError, null);
      clearSessionAndRedirect();
      return Promise.reject(refreshError);
    } finally {
      isRefreshing = false;
    }
  }
);

export default apiClient;

/** A DRF page. `count` is null on the cursor-paged feeds. */
export interface Page<T> {
  count: number | null;
  next: string | null;
  previous: string | null;
  results: T[];
}

/** The rows of a list response, whether it pages or returns a bare array. */
export function rows<T>(data: T[] | Page<T>): T[] {
  return Array.isArray(data) ? data : (data.results ?? []);
}

/** Every row of a paged list, following next to the end, for a list a page renders whole. */
export async function fetchAll<T>(
  path: string,
  params?: Record<string, unknown>,
): Promise<T[]> {
  const all: T[] = [];
  // `next` is an absolute URL carrying the page and any filters, so the params
  // go with the first request only.
  let url: string | null = path;
  let query = params;

  while (url) {
    const { data }: { data: T[] | Page<T> } = await apiClient.get(url, { params: query });
    all.push(...rows<T>(data));
    url = Array.isArray(data) ? null : (data.next ?? null);
    query = undefined;
  }

  return all;
}
