/** "1 job", "3 jobs": a count with its noun; `many` for a noun that does not just add an s. */
export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

/** A share as a whole percent, "72%", or a dash for none. */
export const roundPct = (value: number | null | undefined) => (value == null ? '-' : `${Math.round(value)}%`);

/** An average rating to one place, "4.3", or a dash for none. */
export const formatRating = (value: number | null | undefined) => (value == null ? '-' : value.toFixed(1));

/** Resolved jobs needed before a share is judged. Mirrors `JUDGED_FROM` in `analytics/metrics.py`. */
const JUDGED_FROM = 10;

/** Whether a resolved-on-time share, over enough resolved jobs, falls short of the target and so is shown in red. */
export function belowTarget(value: number | null | undefined, target: number | null | undefined, resolved: number): boolean {
  return resolved >= JUDGED_FROM && target != null && value != null && value < target;
}
