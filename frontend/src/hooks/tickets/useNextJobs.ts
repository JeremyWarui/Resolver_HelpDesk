import { useCardJobs } from '@/hooks/tickets/useCardTotals';
import { useTickets } from '@/hooks/tickets/useTickets';
import { HELD_STATUSES } from '@/constants/tickets';
import type { Ticket } from '@/types';

/** The list from just after `index`, then round from its start. */
const after = (jobs: Ticket[], index: number) => [...jobs.slice(index + 1), ...jobs.slice(0, Math.max(index, 0))];

/**
 * Where an open job sits on its card, and which job comes next. `workerId` is
 * set for the technician who holds it: they step through their own jobs only.
 */
export function useNextJobs(ticket: Ticket, { mine, workerId }: { mine: boolean; workerId?: number }) {
  const { jobs: cardJobs } = useCardJobs(ticket.job_card_no, mine);
  const siblings = workerId ? cardJobs.filter((t) => t.assigned_to?.id === workerId) : cardJobs;
  const at = siblings.findIndex((t) => t.id === ticket.id);

  // The next job to finish: on this card first, then anywhere in the technician's list.
  const toDo = (t: Ticket) => t.id !== ticket.id && HELD_STATUSES.includes(t.status);
  const onCard = at >= 0 ? after(siblings, at).find(toDo) : undefined;
  const { tickets: active } = useTickets({ assigned_to: workerId, status: 'active', page_size: 100 }, !!workerId && !onCard);
  const elsewhere = after(active, active.findIndex((t) => t.id === ticket.id)).find(toDo);

  return {
    cardSize: cardJobs.length,
    /** "job 2 of 5"; null when the job is not one of several. */
    position: at >= 0 && siblings.length > 1 ? { number: at + 1, of: siblings.length } : null,
    previous: at > 0 ? siblings[at - 1] : undefined,
    next: at >= 0 ? siblings[at + 1] : undefined,
    toFinish: onCard ?? elsewhere,
  };
}
