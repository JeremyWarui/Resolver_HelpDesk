/** "1 job", "3 jobs": a count with its noun; `many` for a noun that does not just add an s. */
export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

/** A server percentage as the reports print it: 72.3%, or a dash for none. */
export function formatPct(value: number | null | undefined): string {
  return value == null ? '—' : `${value}%`;
}

/** Resolved jobs needed before a share is judged. Mirrors `JUDGED_FROM` in `analytics/quality.py`. */
const JUDGED_FROM = 10;

/** Whether a share rests on enough resolved jobs to be good or bad news. */
export const judged = (resolved: number) => resolved >= JUDGED_FROM;

/** Ratings needed before their average is judged. Mirrors `ENOUGH` in `analytics/sections.py`. */
const RATED_FROM = 5;

/** The line under a figure drawn from too little: "5 jobs, too few to judge". Null when there is none, or enough. */
export function tooFew(n: number | undefined, word: 'job' | 'rating'): string | null {
  return n && n < (word === 'job' ? JUDGED_FROM : RATED_FROM) ? `${plural(n, word)}, too few to judge` : null;
}

/** Whether a resolved-on-time share, over enough resolved jobs, falls short of the target and so is shown in red. */
export function belowTarget(value: number | null | undefined, target: number | null | undefined, resolved: number): boolean {
  return judged(resolved) && target != null && value != null && value < target;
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
