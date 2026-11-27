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
