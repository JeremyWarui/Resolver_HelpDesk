import { Clock } from 'lucide-react';
import { Pill } from '@/components/shared/ticket/Pill';
import { dueLabel } from '@/utils/date';
import type { Ticket } from '@/types';

/** A job's status, with a clock beside it while it is past its target. */
export function JobStatus({ ticket }: { ticket: Ticket }) {
  const due = dueLabel(ticket);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Pill tone={ticket.status} />
      {due.late && <span title={`Overdue. ${due.text}`} className="shrink-0 text-pill-overdue"><Clock className="size-3.5" aria-hidden /><span className="sr-only">Overdue. {due.text}</span></span>}
    </span>
  );
}
