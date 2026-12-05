/** "1 job", "3 jobs": a count with its noun; `many` for a noun that does not just add an s. */
export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

/** A server percentage as the reports print it: 72.3%, or a dash for none. */
export function formatPct(value: number | null | undefined): string {
  return value == null ? '—' : `${value}%`;
}

/** Whether a resolved-on-time share falls short of the target, and so is shown in red. */
export function belowTarget(value: number | null | undefined, target: number | null | undefined): boolean {
  return target != null && value != null && value < target;
}

/** A share rounded to a whole percent: 72%, or a dash for none. */
export function roundPct(value: number | null | undefined): string {
  return formatPct(value == null ? null : Math.round(value));
}

/** An average rating to one place, "4.3 ★", or a dash for none; `star` false leaves the star off. */
export function formatRating(value: number | null | undefined, star = true): string {
  if (value == null) return '—';
  return star ? `${value.toFixed(1)} ★` : value.toFixed(1);
}
