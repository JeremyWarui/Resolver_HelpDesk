/** What someone is called to their face. */
export const firstName = (name: string) => name.split(' ')[0];

/** Up to two initials from a full name, as an avatar shows them: "Jane Wanjiru Doe" → "JW". */
export function initials(name: string | null | undefined): string {
  const letters = (name ?? '').split(' ').map((part) => part[0]).filter(Boolean).slice(0, 2).join('');
  return letters.toUpperCase() || '?';
}
