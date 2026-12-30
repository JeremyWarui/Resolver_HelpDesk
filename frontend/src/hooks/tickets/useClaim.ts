import { useState } from 'react';
import { toast } from 'sonner';
import { moveJob } from '@/lib/api/tickets';
import { MOVED } from '@/constants/tickets';
import { useTicketInvalidate } from './useTicketDetail';
import type { Ticket } from '@/types';
import { flip } from '@/utils/set';

/** Open work nobody holds, which a technician takes in one tap. */
export const canClaim = (ticket: Ticket) => ticket.status === 'open' && ticket.assigned_to == null;

/** Claims a job for the signed-in technician. `busy` holds the ids being claimed, so their buttons can switch off. */
export function useClaim() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());

  async function claim(ticket: Ticket) {
    setBusy((ids) => flip(ids, ticket.id));
    try {
      await moveJob(ticket.id, 'claim');
      toast.success(MOVED.claim(ticket.ticket_no));
    } catch {
      toast.error('Could not claim it. Someone may have taken it first.');
    } finally {
      setBusy((ids) => flip(ids, ticket.id));
      // Either way the ticket may have moved: refetch what shows it.
      invalidate(ticket.id);
    }
  }

  return { claim, busy };
}
