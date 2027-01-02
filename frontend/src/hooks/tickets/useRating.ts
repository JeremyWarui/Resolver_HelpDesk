import { useState } from 'react';
import { toast } from 'sonner';
import { addFeedback } from '@/lib/api/tickets';
import { useTicketInvalidate } from './useTicketDetail';
import type { Ticket } from '@/types';

/** Rates a resolved job, which closes it. Answers whether it went through. */
export function useRating() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState(false);

  async function rate(job: Pick<Ticket, 'id' | 'ticket_no'>, stars: number, comment: string): Promise<boolean> {
    setBusy(true);
    try {
      await addFeedback(job.id, stars, comment);
      toast.success(`${job.ticket_no} rated and closed.`);
      return true;
    } catch {
      toast.error('Could not send the rating. Please try again.');
      return false;
    } finally {
      invalidate(job.id);
      setBusy(false);
    }
  }

  return { rate, busy };
}
