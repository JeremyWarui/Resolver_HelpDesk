import { useQueries, useQuery } from '@tanstack/react-query';
import { getTickets } from '@/lib/api/tickets';
import type { CardTotals, Ticket } from '@/types';

/** A card's jobs share its number as their prefix, so `?search=` finds them. `mine` asks for the caller's own, whatever their scope. */
const cardQuery = (cardNo: string, mine = false) => ({
  queryKey: ['tickets', 'card', cardNo, mine],
  queryFn: () => getTickets({ search: cardNo, page_size: 100, ...(mine ? { mine: 1 as const } : {}) }),
  staleTime: 30_000,
});

/** The number after a card's slash, so /10 sorts after /9. */
const jobIndex = (t: Ticket) => Number(t.ticket_no.slice(t.ticket_no.lastIndexOf('/') + 1));

/** Every job on one card the caller can see, or with `mine` the ones they raised, in the card's own order. */
export function useCardJobs(cardNo: string | null | undefined, mine = false) {
  const { data, isLoading } = useQuery({ ...cardQuery(cardNo ?? '', mine), enabled: !!cardNo });
  const jobs = (data?.results ?? []).filter((t) => t.job_card_no === cardNo).sort((a, b) => jobIndex(a) - jobIndex(b));
  return { jobs, loading: isLoading };
}

/** Every job on each card, keyed by card number; with `mine`, the ones the caller raised. One request per card. */
export function useCards(cardNos: string[], mine = false): Map<string, Ticket[]> {
  const results = useQueries({
    queries: cardNos.map((cardNo) => cardQuery(cardNo, mine)),
  });
  const cards = new Map<string, Ticket[]>();
  cardNos.forEach((cardNo, i) => {
    const jobs = (results[i].data?.results ?? []).filter((t) => t.job_card_no === cardNo).sort((a, b) => jobIndex(a) - jobIndex(b));
    if (jobs.length) cards.set(cardNo, jobs);
  });
  return cards;
}

/** Each job card's totals across every trade on it, for the table's group headers; with `mine`, across the jobs the caller raised. */
export function useCardTotals(cardNos: string[], mine = false): Map<string, CardTotals> {
  const totals = new Map<string, CardTotals>();
  for (const [cardNo, jobs] of useCards(cardNos, mine)) {
    totals.set(cardNo, {
      card_no: cardNo,
      requester: jobs[0].raised_by?.full_name ?? '',
      jobs: jobs.length,
      facilities: new Set(jobs.map((t) => t.facility).filter(Boolean)).size,
      done: jobs.filter((t) => t.status === 'resolved' || t.status === 'closed').length,
      rated: jobs.filter((t) => t.rating != null).length,
      raised: jobs.reduce((first, t) => (t.created_at < first ? t.created_at : first), jobs[0].created_at),
      trades: [...new Set(jobs.map((t) => t.trade?.name).filter((n): n is string => !!n))],
    });
  }
  return totals;
}
