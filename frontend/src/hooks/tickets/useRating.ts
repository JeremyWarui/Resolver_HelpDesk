import { useState } from 'react';
import { toast } from 'sonner';
import { addFeedback } from '@/lib/api/tickets';
import { useTicketInvalidate } from './useTicketDetail';
import type { Ticket } from '@/types';

/**
 * The requester rates resolved jobs, one or several at once, each with the same
 * stars and comment; rating one closes it. The calls go one after another, as
 * bulk assign's do. `rate` resolves to how many went through.
 */
export function useRating() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);

  async function rate(jobs: Pick<Ticket, 'id' | 'ticket_no'>[], stars: number, comment = ''): Promise<number> {
    setBusy(true);
    let done = 0;
    try {
      for (const job of jobs) {
        try {
          await addFeedback(job.id, stars, comment);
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
      // Each job itself too, so a panel open on one shows it closed.
      for (const job of jobs) invalidate(job.id);
      setBusy(false);
    }
  }

  return { rate, busy };
}
