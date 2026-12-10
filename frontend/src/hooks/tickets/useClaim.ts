import { useState } from 'react';
import { toast } from 'sonner';
import { moveJob } from '@/lib/api/tickets';
import { MOVED } from '@/constants/tickets';
import { useTicketInvalidate } from './useTicketDetail';
import type { Ticket } from '@/types';

/** Open work nobody holds, which a technician takes in one tap. */
export const canClaim = (ticket: Ticket) => ticket.status === 'open' && ticket.assigned_to == null;

/**
 * Claims a job, with its message, and refreshes what shows it. `busy` holds
 * the ids in flight, so a button can disable itself.
 */
export function useClaim() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());

  async function claim(ticket: Ticket) {
    setBusy((ids) => new Set(ids).add(ticket.id));
    try {
      await moveJob(ticket.id, 'claim');
      toast.success(MOVED.claim(ticket.ticket_no));
    } catch {
      toast.error('Could not claim it. Someone may have taken it first.');
    } finally {
      setBusy((ids) => {
        const next = new Set(ids);
        next.delete(ticket.id);
        return next;
      });
      // Either way the ticket may have moved: refetch what shows it.
      invalidate(ticket.id);
    }
  }

  return { claim, busy };
}
