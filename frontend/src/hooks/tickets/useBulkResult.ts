import { useCallback, useRef, useState } from 'react';
import type { BulkResult } from '@/types';

/** How long a row stays tinted after a bulk action changed it, or failed to. */
const TINT_MS = 5000;

const rowsIn = (result?: BulkResult) => new Map(result?.jobs.map((job) => [job.id, job.ok]));

/** What the last bulk action did, and the rows it touched: true for a job it changed, false for one left alone. */
export function useBulkResult(initial?: BulkResult) {
  const [result, setResult] = useState<BulkResult | null>(initial ?? null);
  const [tinted, setTinted] = useState<Map<number, boolean>>(() => rowsIn(initial));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = (next: BulkResult) => {
    setResult(next);
    setTinted(rowsIn(next));
    // A result before this one must not end this one's tint early.
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setTinted(new Map()), TINT_MS);
  };
  const dismiss = useCallback(() => setResult(null), []);

  return { result, tinted, show, dismiss };
}
