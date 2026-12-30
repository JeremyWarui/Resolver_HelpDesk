/** Shows a stored number (+254712345678) the way people read it. For display only. */
export function formatPhoneLocal(e164: string | null | undefined): string {
  if (!e164) return '';
  const match = /^\+254(\d{9})$/.exec(e164.trim());
  if (!match) return e164;              // landline, or something we didn't write
  const [, national] = match;
  return `0${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}`;
}
