import { useState } from 'react';
import { toast } from 'sonner';
import { moveJob } from '@/lib/api/tickets';
import { MOVED } from '@/constants/tickets';
import { useTicketInvalidate } from './useTicketDetail';
import type { Ticket } from '@/types';
import { drfMessages } from '@/utils/handleDRFError';
import { flip } from '@/utils/set';

/** Open work nobody holds, which a technician takes in one tap. */
export const canClaim = (ticket: Ticket) => ticket.status === 'open' && ticket.assigned_to == null;

/** The moves that need no words, made in one tap: claiming a job, starting one and resuming one. `busy` holds the ids being moved, so their buttons can switch off. */
export function useQuickMove() {
  const invalidate = useTicketInvalidate();
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());

  async function quickMove(ticket: Ticket, move: 'claim' | 'start' | 'resume') {
    setBusy((ids) => flip(ids, ticket.id));
    try {
      await moveJob(ticket.id, move);
      toast.success(MOVED[move](ticket.ticket_no));
    } catch (error) {
      toast.error(move === 'claim' ? 'Could not claim it. Someone may have taken it first.'
        : `Could not ${move} it. ${drfMessages(error).join(' ')}`.trim());
    } finally {
      setBusy((ids) => flip(ids, ticket.id));
      // Either way the ticket may have moved: refetch what shows it.
      invalidate(ticket.id);
    }
  }

  return { quickMove, busy };
}
