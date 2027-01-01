import type { GroupBy } from '@/constants/ticketColumns';
import { isDone } from '@/constants/tickets';
import type { CardTotals, Ticket } from '@/types';

/** "Caroline Wafula · “Start with the kitchen”": who sent the card, and what the HOS said handing it over. */
export function cardNote(group: Group, totals?: CardTotals): string {
  const handover = group.jobs.find((t) => t.handover_note)?.handover_note;
  return [totals?.requester ?? group.jobs[0]?.raised_by?.full_name, handover && `“${handover}”`].filter(Boolean).join(' · ');
}

export interface Group {
  key: string;
  /** What its heading says; null draws none. */
  name: string | null;
  /** The job card's number, when that is what the rows are gathered under. */
  card: string | null;
  jobs: Ticket[];
}

const ALONE = 'Single tickets';

/** The page's rows under what they share, in order of first appearance; the tickets with no card go last. */
export function groupRows(tickets: Ticket[], by: GroupBy): Group[] {
  if (by === 'none' || (by === 'card' && !tickets.some((t) => t.job_card_no))) return [{ key: 'all', name: null, card: null, jobs: tickets }];
  // Campuses can have a building of the same name, so above one campus each says whose it is.
  const campuses = new Set(tickets.map((t) => t.requester_campus.id)).size;
  const building = (t: Ticket) => [t.facility || 'No building', campuses > 1 && t.requester_campus.name].filter(Boolean).join(', ');
  const nameOf = (t: Ticket) => (by === 'card' ? t.job_card_no ?? ALONE : by === 'building' ? building(t) : t.trade.name);
  const rows = new Map<string, Ticket[]>();
  for (const t of tickets) rows.set(nameOf(t), [...(rows.get(nameOf(t)) ?? []), t]);
  const groups = [...rows].map(([name, jobs]) => ({ key: name, name, card: by === 'card' && name !== ALONE ? name : null, jobs }));
  return by === 'card' ? [...groups.filter((g) => g.card), ...groups.filter((g) => !g.card)] : groups;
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
