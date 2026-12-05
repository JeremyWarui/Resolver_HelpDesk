// Where a job is in its life: five steps, each with when it was reached.

import { Check, Pause } from 'lucide-react';
import { cn } from '@/lib/utils';
import { clockTime } from '@/utils/date';
import type { Ticket, TicketTimelineEvent } from '@/types';

type Status = Ticket['status'];

const STEPS = ['Raised', 'Assigned', 'Started', 'Resolved', 'Closed'];

/** The step a status stands at. A hold can only follow work starting, so it stands at Started; a cancelled job never left Raised. */
const STEP_OF: Record<Status, number> = { open: 0, cancelled: 0, assigned: 1, in_progress: 2, pending: 2, resolved: 3, closed: 4 };

/** When each step was last reached, from the trail (newest first) since the job last reopened. */
function reachedAt(ticket: Ticket, events: TicketTimelineEvent[]): (string | undefined)[] {
  const reopen = events.findIndex((e) => e.event_type === 'reopened');
  const since = reopen >= 0 ? events.slice(0, reopen) : events;
  /** The oldest event since then that matches: the last of them, newest first. */
  const first = (match: (e: TicketTimelineEvent) => boolean) => since.filter(match).pop()?.created_at;
  return [
    reopen >= 0 ? events[reopen].created_at : ticket.created_at,
    first((e) => e.event_type === 'assigned' || e.event_type === 'reassigned'),
    first((e) => e.event_type === 'status_changed' && e.data?.to === 'in_progress'),
    ticket.resolved_at ?? first((e) => e.event_type === 'resolved'),
    first((e) => e.event_type === 'closed'),
  ];
}

export function ProgressSteps({ ticket, events }: { ticket: Ticket; events: TicketTimelineEvent[] }) {
  const current = STEP_OF[ticket.status];
  const closed = ticket.status === 'closed';
  const held = ticket.status === 'pending';
  const times = reachedAt(ticket, events);

  return (
    <ol aria-label="Progress" className="relative flex justify-between px-0.5">
      {/* The track runs between the first and last dots; the green covers the steps reached. */}
      <span aria-hidden className="absolute inset-x-9.5 top-2.25 h-0.5 bg-chip-border" />
      <span aria-hidden className="absolute left-9.5 top-2.25 h-0.5 bg-tone-green"
        style={{ width: `calc((100% - 76px) * ${current / (STEPS.length - 1)})` }} />
      {STEPS.map((label, i) => {
        const done = i < current || closed;
        const now = i === current && !closed;
        const todo = i > current;
        const caption = times[i] && !todo ? clockTime(times[i]!) : i === 4 && ticket.status === 'resolved' ? 'on rating' : '';
        return (
          <li key={label} aria-current={i === current ? 'step' : undefined} className="z-10 flex w-18 flex-col items-center gap-1.25">
            <span aria-hidden className={cn(
              'box-border inline-flex size-5 items-center justify-center rounded-full border-2',
              done && 'border-tone-green bg-tone-green text-white',
              now && (held ? 'border-pill-hold bg-card text-pill-hold' : 'border-tone-green bg-card'),
              todo && 'border-control-border bg-card',
            )}>
              {done ? <Check className="size-2.75" strokeWidth={3} />
                : now && held ? <Pause className="size-2.5" strokeWidth={3} />
                : now ? <span className="size-1.5 rounded-full bg-tone-green" /> : null}
            </span>
            <span className={cn('text-xs leading-[normal] font-semibold', todo ? 'text-text-quiet' : 'text-text')}>
              {now && held ? 'On Hold' : label}
              {done && <span className="sr-only"> (done)</span>}
            </span>
            <span className="text-micro tabular-nums text-text-muted">{caption}</span>
          </li>
        );
      })}
    </ol>
  );
}
