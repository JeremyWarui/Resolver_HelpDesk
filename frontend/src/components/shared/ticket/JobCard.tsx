import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { CardProgress } from '@/components/shared/data/CardProgress';
import { firstRaised, kept, placeOf, toRate } from '@/components/shared/data/groups';
import { Pill } from '@/components/shared/ticket/Pill';
import { RateJob } from '@/components/shared/ticket/RateJob';
import { TicketNo } from '@/components/shared/ticket/TicketNo';
import { Stars } from '@/components/shared/ticket/Stars';
import { isDone } from '@/constants/tickets';
import { cn } from '@/lib/utils';
import type { Ticket } from '@/types';
import { lately } from '@/utils/date';

/** One job card for whoever sent it: how far it has got, and its tickets folded under it. */
export function JobCard({ no, jobs, startsOpen, onOpen }: {
  /** The card's number, or the ticket's when it was raised alone. */
  no: string;
  jobs: Ticket[];
  startsOpen: boolean;
  onOpen: (ticket: Ticket, list: number[]) => void;
}) {
  const [open, setOpen] = useState(startsOpen);
  const id = useId();
  const counted = kept(jobs);
  const fixed = counted.filter(isDone).length;
  const waiting = jobs.filter(toRate).length;
  const list = jobs.map((t) => t.id);
  return (
    <section aria-label={no} className="@container/card overflow-hidden rounded-lg border border-card-border bg-card">
      <h2>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
          className="flex min-h-19 w-full items-center gap-4 p-4 text-left hover:bg-row-group focus-visible:-outline-offset-3 @max-[560px]/card:flex-wrap @max-[560px]/card:gap-x-3 @max-[560px]/card:gap-y-2">
          <span className="min-w-0 flex-1 @max-[560px]/card:basis-[calc(100%-32px)]">
            <b className="block text-value leading-snug"><TicketNo no={no} /></b>
            <span className="block truncate text-sm text-text-muted">{[...new Set(jobs.map((t) => t.service_item))].join(', ')}</span>
          </span>
          {waiting > 0 && <Pill colours="bg-pill-medium-bg text-pill-medium" className="@max-[560px]/card:order-2">{waiting} to rate</Pill>}
          <span className="text-ui whitespace-nowrap text-text-muted @max-[560px]/card:order-2">{lately(firstRaised(jobs))}</span>
          <span className="flex flex-col gap-1.5 whitespace-nowrap @max-[560px]/card:order-2 @max-[560px]/card:ml-auto @max-[560px]/card:flex-row @max-[560px]/card:items-center @max-[560px]/card:gap-2.5">
            <b className="text-sm font-semibold tabular-nums">{fixed} of {counted.length} fixed</b>
            <CardProgress done={fixed} of={counted.length} className="w-24 @max-[560px]/card:w-14" />
          </span>
          <ChevronDown className={cn('size-5 shrink-0 text-text-muted transition-transform motion-reduce:transition-none @max-[560px]/card:order-1', open && 'rotate-180')} aria-hidden />
        </button>
      </h2>
      {open && (
        <ul id={id}>
          {jobs.map((t) => (
            <li key={t.id} className="grid min-h-13 grid-cols-[104px_minmax(0,1.1fr)_minmax(0,1.2fr)_160px] items-center gap-x-3 gap-y-0.5 border-t border-divider px-4 py-1.5 text-lead @max-[560px]/card:grid-cols-[minmax(0,1fr)_auto] @max-[560px]/card:py-2.75">
              <span className="@max-[560px]/card:hidden"><TicketNo no={t.ticket_no} /></span>
              <button type="button" onClick={() => onOpen(t, list)} className="text-left font-semibold hover:underline">{t.service_item}</button>
              <span className="text-text-body @max-[560px]/card:col-start-1 @max-[560px]/card:row-start-2 @max-[560px]/card:text-sm @max-[560px]/card:text-text-muted">{placeOf(t)}</span>
              <span className="@max-[560px]/card:col-start-2 @max-[560px]/card:row-span-2 @max-[560px]/card:row-start-1">
                {toRate(t) ? <RateJob job={t} /> : t.rating != null ? <Stars value={t.rating} /> : <Pill tone={t.status} />}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
