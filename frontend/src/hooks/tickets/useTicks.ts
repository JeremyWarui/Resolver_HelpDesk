import { useState } from 'react';
import type { Ticket } from '@/types';

/**
 * The jobs ticked in a table, by id. `rows` is the page on screen, so a job that has moved since it was ticked
 * reads as it is now, and one that `canTick` no longer allows is dropped.
 */
export function useTicks(rows: Ticket[], canTick: (ticket: Ticket) => boolean) {
  const [picked, setPicked] = useState<Map<number, Ticket>>(new Map());

  const ticked = new Map(picked);
  for (const row of rows) {
    if (!ticked.has(row.id)) continue;
    if (canTick(row)) ticked.set(row.id, row);
    else ticked.delete(row.id);
  }

  const tick = (jobs: Ticket[], on: boolean) => setPicked((prev) => {
    const next = new Map(prev);
    for (const job of jobs) {
      if (on) next.set(job.id, job);
      else next.delete(job.id);
    }
    return next;
  });

  /** What the checkbox over several jobs shows. */
  const stateOf = (jobs: Ticket[]): boolean | 'indeterminate' => {
    const count = jobs.filter((job) => ticked.has(job.id)).length;
    if (count === 0) return false;
    return count === jobs.length ? true : 'indeterminate';
  };

  return { ticked, tick, stateOf, clear: () => setPicked(new Map()) };
}
