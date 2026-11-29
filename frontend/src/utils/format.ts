/** "1 job", "3 jobs": a count with its noun. */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** A server percentage as the reports print it: 72.3%, or a dash for none. */
export function formatPct(value: number | null | undefined): string {
  return value == null ? '—' : `${value}%`;
}

/** Whether a resolved-on-time share falls short of the target, and so is shown in red. */
export function belowTarget(value: number | null | undefined, target: number | null | undefined): boolean {
  return target != null && value != null && value < target;
}
