import { useQueries, useQuery } from '@tanstack/react-query';
import { getTickets } from '@/lib/api/tickets';
import { isDone } from '@/constants/tickets';
import { firstRaised, kept, tradesOn } from '@/components/shared/data/groups';
import type { Page } from '@/lib/api/client';
import type { CardTotals, Ticket } from '@/types';

/** Finds a card's jobs by its number, which starts each of theirs. `mine` asks only for jobs the caller raised. */
const cardQuery = (cardNo: string, mine = false) => ({
  queryKey: ['tickets', 'card', cardNo, mine],
  queryFn: () => getTickets({ search: cardNo, page_size: 100, ...(mine ? { mine: 1 as const } : {}) }),
  staleTime: 30_000,
});

/** The number after a card's slash, so /10 sorts after /9. */
const jobIndex = (t: Ticket) => Number(t.ticket_no.slice(t.ticket_no.lastIndexOf('/') + 1));

/** One card's jobs, in the card's own order. The search may also match another card, so those are dropped. */
const jobsOnCard = (cardNo: string | null | undefined, page: Page<Ticket> | undefined) =>
  (page?.results ?? []).filter((t) => t.job_card_no === cardNo).sort((a, b) => jobIndex(a) - jobIndex(b));

/** Every job on one card the caller can see, or with `mine` the ones they raised. */
export function useCardJobs(cardNo: string | null | undefined, mine = false) {
  const { data, isLoading } = useQuery({ ...cardQuery(cardNo ?? '', mine), enabled: !!cardNo });
  return { jobs: jobsOnCard(cardNo, data), loading: isLoading };
}

/** Every job on each card, by card number. One request per card. */
export function useCards(cardNos: string[], mine = false): Map<string, Ticket[]> {
  const results = useQueries({
    queries: cardNos.map((cardNo) => cardQuery(cardNo, mine)),
  });
  const cards = new Map<string, Ticket[]>();
  cardNos.forEach((cardNo, i) => {
    const jobs = jobsOnCard(cardNo, results[i].data);
    if (jobs.length) cards.set(cardNo, jobs);
  });
  return cards;
}

/** Each job card's totals, for the table's group headers. */
export function useCardTotals(cardNos: string[], mine = false): Map<string, CardTotals> {
  const totals = new Map<string, CardTotals>();
  for (const [cardNo, jobs] of useCards(cardNos, mine)) {
    const counted = kept(jobs);
    totals.set(cardNo, {
      card_no: cardNo,
      requester: jobs[0].raised_by?.full_name ?? '',
      jobs: jobs.length,
      kept: counted.length,
      facilities: new Set(jobs.map((t) => t.facility).filter(Boolean)).size,
      done: counted.filter(isDone).length,
      rated: counted.filter((t) => t.rating != null).length,
      raised: firstRaised(jobs),
      trades: tradesOn(jobs).map((t) => t.name),
    });
  }
  return totals;
}
