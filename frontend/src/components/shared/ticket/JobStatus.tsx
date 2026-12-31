import { Pill } from '@/components/shared/ticket/Pill';
import { dueLabel } from '@/utils/date';
import type { Ticket } from '@/types';

/** A job's lifecycle status, with how late it is beside it while it is live past its target.
 *  `late={false}` leaves the lateness to a Due column beside it. */
export function JobStatus({ ticket, late = true }: { ticket: Ticket; late?: boolean }) {
  const due = late ? dueLabel(ticket) : null;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Pill tone={ticket.status} />
      {due?.late && <span className="text-xs leading-natural font-semibold text-pill-overdue">{due.text}</span>}
    </span>
  );
}
