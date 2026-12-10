// Single source of truth for the auth session (user + access token).
//
// localStorage (authToken / currentUser) is a persistence detail owned
// exclusively by this store: every read goes through store state and every
// write goes through a store action. The store hydrates synchronously at
// module load, so the session is available on first render — no async
// re-hydration step. Components subscribe via useAuthStore; non-React
// modules use useAuthStore.getState().

import { create } from 'zustand';
import type { SessionUser } from '@/types';

const TOKEN_KEY = 'authToken';
const USER_KEY = 'currentUser';

function readStoredUser(): SessionUser | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SessionUser;
  } catch {
    return null;
  }
}

interface AuthState {
  user: SessionUser | null;
  token: string | null;

  setUser: (user: SessionUser, token: string) => void;
  /** Update only the access token (silent JWT refresh) — user is unchanged. */
  setToken: (token: string) => void;
  clearUser: () => void;
}

export const useAuthStore = create<AuthState>()((set) => ({
  user: readStoredUser(),
  token: localStorage.getItem(TOKEN_KEY),

  setUser: (user, token) => {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    set({ user, token });
  },

  setToken: (token) => {
    localStorage.setItem(TOKEN_KEY, token);
    set({ token });
  },

  clearUser: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    set({ user: null, token: null });
  },

}));

// Cross-tab sync: the storage event only fires in OTHER tabs, so logging out
// (or in) in one tab updates the session everywhere without a reload.
window.addEventListener('storage', (event) => {
  if (event.key !== TOKEN_KEY) return;
  if (event.newValue === null) {
    useAuthStore.setState({ user: null, token: null });
  } else {
    useAuthStore.setState({ user: readStoredUser(), token: event.newValue });
  }
});
