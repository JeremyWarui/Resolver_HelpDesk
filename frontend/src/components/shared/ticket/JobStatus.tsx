import { Clock } from 'lucide-react';
import { Pill } from '@/components/shared/ticket/Pill';
import { dueLabel } from '@/utils/date';
import type { Ticket } from '@/types';

/** A job's lifecycle status, with how late it is beside it while it is live past its target.
 *  In a table (`compact`) the lateness is a clock whose words show on hover. */
export function JobStatus({ ticket, compact = false }: { ticket: Ticket; compact?: boolean }) {
  const due = dueLabel(ticket);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Pill tone={ticket.status} />
      {due.late && (compact
        ? <span title={due.text} className="shrink-0 text-pill-overdue"><Clock className="size-3.5" aria-hidden /><span className="sr-only">{due.text}</span></span>
        : <span className="text-xs leading-natural font-semibold text-pill-overdue">{due.text}</span>)}
    </span>
  );
}
