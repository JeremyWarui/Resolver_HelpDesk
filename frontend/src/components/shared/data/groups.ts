import { isDone } from '@/constants/tickets';
import type { CardTotals, Ticket } from '@/types';

/** "Caroline Wafula · “Start with the kitchen”": who sent the card, and what the HOS said handing it over. */
export function cardNote(group: Group, totals?: CardTotals): string {
  const handover = group.jobs.find((t) => t.handover_note)?.handover_note;
  return [totals?.requester ?? group.jobs[0]?.raised_by?.full_name, handover && `“${handover}”`].filter(Boolean).join(' · ');
}

export interface Group {
  key: string;
  /** The job card's number; none for the tickets raised alone. */
  card: string | null;
  /** Drawn only when grouping and some row is on a card. */
  header: boolean;
  jobs: Ticket[];
}

/** The page's rows under their job cards, in order of first appearance, the tickets raised alone last. */
export function groupByCard(tickets: Ticket[], grouped: boolean): Group[] {
  if (!grouped || !tickets.some((t) => t.job_card_no)) return [{ key: 'all', card: null, header: false, jobs: tickets }];
  const byCard = new Map<string, Ticket[]>();
  const singles: Ticket[] = [];
  for (const t of tickets) {
    if (!t.job_card_no) singles.push(t);
    else byCard.set(t.job_card_no, [...(byCard.get(t.job_card_no) ?? []), t]);
  }
  const groups: Group[] = [...byCard].map(([card, jobs]) => ({ key: card, card, header: true, jobs }));
  if (singles.length) groups.push({ key: 'single', card: null, header: true, jobs: singles });
  return groups;
}

/** When the first of some jobs was raised. */
export const firstRaised = (jobs: Ticket[]) => jobs.reduce((first, t) => (t.created_at < first ? t.created_at : first), jobs[0].created_at);
/** Where a job is: "Block A · Room 12", or the facility alone. */
export const placeOf = (t: Pick<Ticket, 'facility' | 'location_detail'>) => [t.facility, t.location_detail].filter(Boolean).join(' · ');

/** The jobs still on a card: a cancelled one says nothing about where it stands. */
export const kept = (jobs: Ticket[]) => jobs.filter((t) => t.status !== 'cancelled');
/** Resolved and waiting for its requester's stars, which close it. */
export const toRate = (t: Ticket) => t.status === 'resolved' && t.rating == null;

/** A whole card in one word: Open until work starts, then In Progress until every job is done. */
export function cardStatus(all: Ticket[]): Ticket['status'] {
  const jobs = kept(all);
  if (!jobs.length) return 'cancelled';
  if (jobs.every((t) => t.status === 'closed')) return 'closed';
  if (jobs.every(isDone)) return 'resolved';
  return jobs.some((t) => t.status !== 'open') ? 'in_progress' : 'open';
}

/** How far a job card has got: "5/12 done", out of the jobs not cancelled. */
export const doneOf = ({ done, of }: { done: number; of: number }) => `${done}/${of} done`;

/** Each trade on some jobs, once, in order of first appearance. */
export const tradesOn = (jobs: Ticket[]) => [...new Map(jobs.map((t) => [t.trade.code, t.trade])).values()];
