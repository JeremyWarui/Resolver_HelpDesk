/** The sign-in page, which comes back to this address afterwards. */
export const signInAddress = () => `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;

/** Where to land after signing in: the page asked for when it is under `base`, else `base` itself. */
export function afterSignIn(next: string | null, base: string): string {
  const page = next?.split('?')[0];
  return page === base || page?.startsWith(`${base}/`) ? next! : base;
}

/**
 * An update for `setSearchParams`: puts `key` in the address, or takes it out when `value` is empty, and takes `drop` out with it.
 * It reads the address itself: what the router hands over can be a change behind.
 */
export const withParam = (key: string, value: string | null, ...drop: string[]) => () => {
  const params = new URLSearchParams(window.location.search);
  for (const other of drop) params.delete(other);
  if (value) params.set(key, value);
  else params.delete(key);
  return params;
};
