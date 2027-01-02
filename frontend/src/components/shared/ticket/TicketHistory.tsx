import { ESCALATION_LEVEL } from '@/constants/roles';
import { useTicketTimeline } from '@/hooks/tickets/useTicketDetail';
import type { AssignedUser, TicketTimelineEvent } from '@/types';
import { moment } from '@/utils/date';
import { plural } from '@/utils/format';

/** What happened, in a few words. */
function describe({ event_type: type, actor, data }: TicketTimelineEvent): string {
  const by = actor ? ` by ${actor.full_name}` : '';
  const [from, to] = [String(data?.from ?? ''), String(data?.to ?? '')];
  switch (type) {
    case 'created': return `Raised${by}`;
    case 'assigned':
    case 'reassigned': return actor?.full_name === to ? `Claimed by ${to}` : `Given to ${to}`;
    case 'status_changed':
      if (to === 'pending') return from === 'pending' ? 'Reason changed' : 'Put on hold';
      return from === 'pending' ? 'Work resumed' : 'Work started';
    case 'resolved': return `Resolved${by}`;
    case 'escalated': {
      const holder = data?.level_user as AssignedUser | null | undefined;
      return `Escalated to ${ESCALATION_LEVEL[to]?.full ?? to}${holder ? `, ${holder.full_name}` : ''}`;
    }
    case 'closed': return 'Closed';
    case 'reopened': return `Opened again${by}`;
    case 'rated': return `Rated ${plural(Number(to) || 0, 'star')}`;
    case 'priority_changed': return `Priority set to ${to}`;
    case 'cancelled': return 'Cancelled';
    case 'unassigned': return to ? `Given back to ${to}` : 'Assignment undone';
  }
}

/** What happened to a ticket, newest first, each with the note written at the time. */
export function TicketHistory({ ticketId }: { ticketId: number }) {
  const { events } = useTicketTimeline(ticketId);
  // A claim also logs its step through "assigned", which the line about who claimed it already says.
  const shown = events.filter((e) => e.event_type !== 'status_changed' || e.data?.to !== 'assigned');
  return (
    <section aria-label="What happened" className="mt-1.5">
      <h3 className="text-value font-semibold">What happened</h3>
      <ol className="mt-1 text-sm">
        {shown.map((e) => (
          <li key={e.id} className="relative ml-1.25 border-l-2 border-card-border py-2 pl-4.5 before:absolute before:top-3.25 before:-left-1.5 before:size-2.5 before:rounded-full before:bg-action">
            <span className="block font-medium wrap-anywhere">{describe(e)}</span>
            {e.note && <span className="mt-1.25 block rounded-md border border-card-border bg-card px-2.5 py-1.75 leading-snug wrap-anywhere whitespace-pre-wrap text-text-body">{e.note}</span>}
            <time dateTime={e.created_at} className="mt-0.75 block text-ui text-text-muted">{moment(e.created_at)}</time>
          </li>
        ))}
      </ol>
    </section>
  );
}
