import { MapPin } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Pill } from '@/components/shared/ticket/Pill';
import { cardNote, type Group } from '@/components/shared/data/groups';
import { cn } from '@/lib/utils';
import { dueLabel } from '@/utils/date';
import type { CardTotals, Ticket } from '@/types';

/**
 * A ticket table's rows on a phone: a card per job card, its jobs under each
 * facility, and a card for each ticket raised alone. Same rows, same ticks.
 */
export function JobList({ groups, totals, note, selected, onTick, onOpen }: {
  groups: Group[];
  totals: Map<string, CardTotals>;
  /** The card's line says the requester and the handover note. */
  note: boolean;
  /** The ticked jobs; none when the list does not tick. */
  selected?: Map<number, Ticket>;
  onTick: (jobs: Ticket[], on: boolean) => void;
  onOpen?: (ticket: Ticket) => void;
}) {
  const box = (t: Ticket) => selected && (
    <span onClick={(e) => e.stopPropagation()}>
      <Checkbox checked={selected.has(t.id)} onCheckedChange={(on) => onTick([t], on === true)} aria-label={`Select ${t.ticket_no}`} />
    </span>
  );
  const row = (t: Ticket, sub: string, className: string) => (
    <div
      key={t.id}
      role="listitem"
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen ? () => onOpen(t) : undefined}
      onKeyDown={onOpen ? (e) => { if (e.key === 'Enter') onOpen(t); } : undefined}
      className={cn('flex items-center gap-3 px-3.5 py-3', selected?.has(t.id) && 'bg-row-selected', className)}
    >
      {box(t)}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm leading-natural font-medium">{t.service_item?.name ?? t.description}</span>
        <span className="block truncate text-xs leading-natural text-text-muted">{sub}</span>
      </span>
      <State ticket={t} />
    </div>
  );

  return (
    <div className="flex flex-col gap-2.5">
      {groups.flatMap((g) => {
        if (!g.card) {
          return g.jobs.map((t) => (
            <div key={t.id} role="list" aria-label={t.ticket_no} className="overflow-hidden rounded-lg border border-card-border bg-card">
              {row(t, [t.facility, t.ticket_no].filter(Boolean).join(' · '), '')}
            </div>
          ));
        }
        const sum = totals.get(g.card);
        const byFacility = new Map<string, Ticket[]>();
        for (const t of g.jobs) byFacility.set(t.facility ?? '', [...(byFacility.get(t.facility ?? '') ?? []), t]);
        const shortNo = (t: Ticket) => t.ticket_no.slice(g.card!.length);
        return [(
          <div key={g.key} role="list" aria-label={g.card} className="overflow-hidden rounded-lg border border-card-border bg-card">
            <div className="flex flex-col gap-1.5 px-3.5 py-3">
              <span className="flex items-center gap-2">
                <span className="flex-1 text-lead font-semibold">{g.card}</span>
                {sum && <span className="text-xs leading-natural tabular-nums text-text-muted">{sum.done}/{sum.jobs} done</span>}
              </span>
              <span className="truncate text-xs leading-natural text-text-muted">{note ? cardNote(g, sum) : sum?.requester}</span>
              {sum && (
                <span className="h-1 overflow-hidden rounded-full bg-chip-border" aria-hidden>
                  <span className="block h-full bg-tone-green" style={{ width: `${(sum.done / sum.jobs) * 100}%` }} />
                </span>
              )}
            </div>
            {[...byFacility].map(([facility, jobs]) => (
              <div key={facility}>
                <div className="flex items-center gap-1.5 border-t border-card-border bg-row-group px-3.5 py-2 text-xs leading-natural font-semibold text-text-body">
                  <MapPin className="size-3.25" aria-hidden />{facility || 'No facility'}
                </div>
                {jobs.map((t) => row(t, [t.location_detail, shortNo(t)].filter(Boolean).join(' · '), 'border-t border-divider'))}
              </div>
            ))}
          </div>
        )];
      })}
    </div>
  );
}

/** Late live work says how late; anything else its status. */
function State({ ticket }: { ticket: Ticket }) {
  const due = dueLabel(ticket);
  return due.late
    ? <span className="shrink-0 text-xs leading-natural font-semibold text-pill-critical">{due.text}</span>
    : <Pill tone={ticket.status} />;
}
