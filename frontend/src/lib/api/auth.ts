import apiClient from './client';
import { useAuthStore } from '@/stores/authStore';
import type { SessionUser } from '@/types';

/** What `/auth/login/` returns: the signed-in account and an access token. */
interface SessionResponse {
  user: SessionUser;
  accessToken: string;
}

export interface LoginCredentials {
  /** The email address is the credential — usernames are not accepted. */
  email: string;
  password: string;
}

/** Sign in and keep the session. */
export async function login(credentials: LoginCredentials): Promise<SessionUser> {
  const { data } = await apiClient.post<SessionResponse>('/auth/login/', credentials);
  useAuthStore.getState().setUser(data.user, data.accessToken);
  return data.user;
}

export async function logout(): Promise<void> {
  try {
    await apiClient.post('/auth/logout/');
  } catch {
    // The local session ends either way.
  } finally {
    useAuthStore.getState().clearUser();
  }
}

/** The signed-in user with the role the database holds now, not the token's. */
export async function getProfile(): Promise<SessionUser> {
  const { data } = await apiClient.get<SessionUser>('/auth/me/');
  return data;
}

/** Sets the account's phone, the one thing its owner changes; the stored user follows. */
export async function updatePhone(phone: string): Promise<SessionUser> {
  const { data } = await apiClient.patch<SessionUser>('/auth/me/', { phone });
  const { token } = useAuthStore.getState();
  if (token) useAuthStore.getState().setUser(data, token);
  return data;
}

/** Changes the password. Every session ends, so the answer is this device's new one. */
export async function changePassword(current_password: string, new_password: string): Promise<void> {
  const { data } = await apiClient.post<SessionResponse>('/auth/password/', { current_password, new_password });
  useAuthStore.getState().setUser(data.user, data.accessToken);
}

/** Ask for a reset link. The answer is the same whether or not the address has an account. */
export async function requestPasswordReset(email: string): Promise<string> {
  const { data } = await apiClient.post<{ detail: string }>('/auth/password-reset/', { email });
  return data.detail;
}

/** Set a new password from the uid and token in a reset link. */
export async function confirmPasswordReset(payload: { uid: string; token: string; password: string }): Promise<string> {
  const { data } = await apiClient.post<{ detail: string }>('/auth/password-reset/confirm/', payload);
  return data.detail;
}
