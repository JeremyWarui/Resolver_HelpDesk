import { useCallback, useRef, useState } from 'react';
import type { BulkJobResult, BulkResult } from '@/types';

/** How long a row stays tinted after a bulk action changed it, or failed to. */
const TINT_MS = 5000;
/** How long a result with nothing to undo stays up. */
const SHOWN_MS = 8000;

/** A result on screen: each job with the token that undoes it, and when the undo runs out. */
export interface ShownResult {
  jobs: (BulkJobResult & { token?: string })[];
  until: number;
}

const shownFrom = ({ jobs, undo_token: token, undo_seconds: seconds }: BulkResult): ShownResult => ({
  jobs: jobs.map((job) => (job.ok ? { ...job, token } : job)),
  until: Date.now() + (seconds != null ? seconds * 1000 : SHOWN_MS),
});
const rowsIn = (result?: BulkResult) => new Map(result?.jobs.map((job) => [job.id, job.ok] as const));

/** What the last bulk action did, and the rows it touched: true for a job it changed, false for one left alone. */
export function useBulkResult(initial?: BulkResult) {
  const [result, setResult] = useState<ShownResult | null>(() => (initial ? shownFrom(initial) : null));
  const [tinted, setTinted] = useState<Map<number, boolean>>(() => rowsIn(initial));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const tint = (next: BulkResult) => {
    setTinted(rowsIn(next));
    // A result before this one must not end this one's tint early.
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setTinted(new Map()), TINT_MS);
  };
  const show = (next: BulkResult) => {
    setResult(shownFrom(next));
    tint(next);
  };
  /** A job tried again takes its old line's place; the first undo to run out ends them all. */
  const retried = (next: BulkResult) => {
    const again = shownFrom(next);
    setResult((was) => (was ? {
      jobs: was.jobs.map((job) => again.jobs.find((j) => j.id === job.id) ?? job),
      until: was.jobs.some((j) => j.token) ? Math.min(was.until, again.until) : again.until,
    } : again));
    tint(next);
  };
  /** Takes off the jobs an undo put back; with none left that changed, the result goes. */
  const undone = (token: string) => setResult((was) => {
    const jobs = was?.jobs.filter((j) => j.token !== token) ?? [];
    return was && jobs.some((j) => j.ok) ? { ...was, jobs } : null;
  });
  const dismiss = useCallback(() => setResult(null), []);

  return { result, tinted, show, retried, undone, dismiss };
}
