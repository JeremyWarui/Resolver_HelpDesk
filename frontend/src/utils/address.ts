/** An update for `setSearchParams`: puts `key` in the address, or takes it out when `value` is empty. */
export const withParam = (key: string, value: string | null) => (params: URLSearchParams) => {
  if (value) params.set(key, value);
  else params.delete(key);
  return params;
};
