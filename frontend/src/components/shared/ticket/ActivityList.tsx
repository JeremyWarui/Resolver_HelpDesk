// What happened to a job, newest first: one line per event, with the note
// written at the time beneath it. Comments are their own tab, never here.

import type { ReactNode } from 'react';
import { Archive, ChevronsUp, Flag, Inbox, Play, Star, Undo2, UserMinus, Wrench, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Initials } from '@/components/shared/data/Initials';
import { SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Photo } from '@/components/shared/ticket/Photo';
import { Note } from '@/components/shared/ticket/Note';
import { AVATAR, type Relation } from '@/constants/colors';
import { relation } from '@/utils/identity';
import { ESCALATION_LEVEL } from '@/constants/roles';
import { STATUS_LABELS } from '@/constants/tickets';
import { clockTime } from '@/utils/date';
import type { TicketAttachmentRow } from '@/lib/api/tickets';
import type { AssignedUser, Ticket, TicketTimelineEvent } from '@/types';

/** A person's initials, coloured by who they are to the job. */
export function Avatar({ name, tone, className }: { name: string; tone: Relation; className?: string }) {
  return <Initials name={name} className={cn('size-7 text-micro font-bold', AVATAR[tone], className)} />;
}

const nameOf = (p: AssignedUser | undefined) => p?.full_name ?? 'Resolver';
const firstOf = (p: AssignedUser | undefined) => nameOf(p).split(' ')[0];

/** An event drawn with an icon rather than a face: nobody wrote anything with it. */
const ICON: Partial<Record<string, { Icon: LucideIcon; tint: string }>> = {
  created: { Icon: Inbox, tint: 'bg-pill-open-bg text-pill-open' },
  started: { Icon: Wrench, tint: 'bg-pill-medium-bg text-amber-ink' },
  resumed: { Icon: Play, tint: 'bg-pill-medium-bg text-amber-ink' },
  escalated: { Icon: ChevronsUp, tint: 'bg-pill-overdue-bg text-pill-overdue' },
  closed: { Icon: Archive, tint: 'bg-pill-closed-bg text-pill-closed' },
  reopened: { Icon: Undo2, tint: 'bg-pill-open-bg text-pill-open' },
  rated: { Icon: Star, tint: 'bg-pill-medium-bg text-tone-gold' },
  priority_changed: { Icon: Flag, tint: 'bg-pill-medium-bg text-amber-ink' },
  unassigned: { Icon: UserMinus, tint: 'bg-pill-open-bg text-pill-open' },
};

interface Line { key: string; head: ReactNode; body?: ReactNode; lead: ReactNode; time: string }

function describe(e: TicketTimelineEvent, ticket: Ticket, me: number | undefined, cardSize: number, photos: TicketAttachmentRow[]): Line | null {
  const actor = e.actor;
  const you = actor?.id === me;
  const full = <b className="font-semibold">{you ? 'You' : nameOf(actor)}</b>;
  const first = <b className="font-semibold">{you ? 'You' : firstOf(actor)}</b>;
  const to = String(e.data?.to ?? '');
  const from = String(e.data?.from ?? '');
  const face = <Avatar name={nameOf(actor)} tone={relation(actor, ticket, me)} />;
  const icon = (kind: string) => {
    const { Icon, tint } = ICON[kind]!;
    return <span className={cn('inline-flex size-7 shrink-0 items-center justify-center rounded-full ring-4 ring-card', tint)}><Icon className="size-3.5" aria-hidden /></span>;
  };
  const line = (lead: ReactNode, head: ReactNode, body?: ReactNode): Line => ({ key: String(e.id), lead, head, body, time: clockTime(e.created_at, true) });

  switch (e.event_type) {
    case 'created':
      return line(icon('created'), <>{first} raised it{ticket.job_card_no && <> on <span className="font-mono text-xs">{ticket.job_card_no}</span>{cardSize > 1 && <span className="text-text-muted"> · {cardSize} jobs</span>}</>}</>,
        ticket.description && <Note>{ticket.description}</Note>);
    case 'assigned':
    case 'reassigned':
      return line(face, <>{full} {e.event_type === 'assigned' ? 'assigned' : 'reassigned'} it to <b className="font-semibold">{to}</b></>,
        e.note && <span className="text-detail text-text-muted">“{e.note}”</span>);
    case 'status_changed':
      if (to === 'in_progress') return line(icon(from === 'pending' ? 'resumed' : 'started'), <>{first} {from === 'pending' ? 'resumed' : 'started'} work</>,
        from === 'pending' && e.note ? <Note>{e.note}</Note> : undefined);
      if (to === 'pending') return line(face, <>{full} {from === 'pending' ? 'changed why it is on hold' : 'put it on hold'}</>, e.note && <Note>{e.note}</Note>);
      return line(face, <>{full} moved it to {STATUS_LABELS[to as Ticket['status']] ?? to}</>, e.note && <Note>{e.note}</Note>);
    case 'resolved': {
      const tagged = photos.filter((p) => p.stage);
      return line(face, <>{full} resolved the job</>, <>
        {e.note && <Note done>{e.note}</Note>}
        {tagged.length > 0 && <div className="flex flex-wrap gap-2">{tagged.map((p) => <Photo key={p.id} photo={p} />)}</div>}
      </>);
    }
    case 'escalated': {
      const level = ESCALATION_LEVEL[to]?.full ?? to;
      const holder = e.data?.level_user as AssignedUser | undefined;
      const whom = <>{level}{holder && <span className="text-text-muted"> · {nameOf(holder)}</span>}</>;
      return actor
        ? line(face, <>{full} escalated it to {whom}</>, e.note && <Note>{e.note}</Note>)
        : line(icon('escalated'), <>Escalated to {whom}</>);
    }
    case 'closed':
      return line(icon('closed'), <>{first} closed it</>);
    case 'reopened':
      return line(icon('reopened'), <>{first} reopened it</>, e.note && <Note>{e.note}</Note>);
    case 'rated': {
      const stars = Number(to) || 0;
      return line(icon('rated'), <>{first} rated it <span aria-label={`${stars} of 5 stars`} className="text-tone-gold">{'★'.repeat(stars)}<span className="text-control-border">{'★'.repeat(5 - stars)}</span></span></>);
    }
    case 'priority_changed':
      return line(icon('priority_changed'), <>{first} set the priority to {to}</>);
    case 'cancelled':
      return line(face, <>{first} cancelled it</>, e.note && <Note>{e.note}</Note>);
    case 'unassigned':
      return line(icon('unassigned'), <>{first} undid the assignment to <b className="font-semibold">{from}</b>{to && <>, back to <b className="font-semibold">{to}</b></>}</>);
    default:
      // Every event type has a case above, so tsc fails here when one is added without one.
      e.event_type satisfies never;
      return null;
  }
}

export function ActivityList({ ticket, events, photos, me, cardSize, loading }: {
  ticket: Ticket;
  events: TicketTimelineEvent[];
  photos: TicketAttachmentRow[];
  me: number | undefined;
  /** How many jobs share the card, for the line that raised it. */
  cardSize: number;
  loading: boolean;
}) {
  if (loading) return <SkeletonRows label="Loading activity…" />;
  const lines = events.map((e) => describe(e, ticket, me, cardSize, photos)).filter((l): l is Line => l !== null);
  if (lines.length === 0) return <p className="py-8 text-center text-ui text-text-muted">Nothing has happened yet.</p>;

  return (
    <ol aria-label="Activity">
      {lines.map((l, i) => (
        <li key={l.key} className="relative flex gap-3 pb-5">
          {i < lines.length - 1 && <span aria-hidden className="absolute left-3.25 top-7.5 -bottom-1.5 w-0.5 bg-divider" />}
          {l.lead}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-1">
            <div className="flex gap-2 text-ui">
              <span className="flex-1">{l.head}</span>
              <span className="whitespace-nowrap text-xs tabular-nums text-text-muted">{l.time}</span>
            </div>
            {l.body}
          </div>
        </li>
      ))}
    </ol>
  );
}
