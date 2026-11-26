import { useState } from 'react';
import { toast } from 'sonner';
import { addFeedback } from '@/lib/api/tickets';
import { useTicketInvalidate } from './useTicketDetail';
import type { Ticket } from '@/types';

/**
 * The requester rates resolved jobs, one or several at once; rating one closes
 * it. The calls go one after another, as bulk assign's do. `rate` resolves to
 * how many went through.
 */
export function useRating() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);

  async function rate(jobs: Pick<Ticket, 'id' | 'ticket_no'>[], stars: number): Promise<number> {
    setBusy(true);
    let done = 0;
    try {
      for (const job of jobs) {
        try {
          await addFeedback(job.id, stars, '');
          done += 1;
        } catch { /* said below, with the rest */ }
      }
      if (done === jobs.length) {
        toast.success(jobs.length === 1 ? `${jobs[0].ticket_no} rated and closed.` : `${done} jobs rated and closed.`);
      } else {
        toast.error(`${jobs.length - done} of ${jobs.length} could not be rated. Please try again.`);
      }
      return done;
    } finally {
      invalidate();
      setBusy(false);
    }
  }

  return { rate, busy };
}
