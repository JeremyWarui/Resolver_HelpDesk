import { useQueries, useQuery } from '@tanstack/react-query';
import { getTickets } from '@/lib/api/tickets';
import { loadOf } from '@/hooks/load';
import type { Page } from '@/lib/api/client';
import type { Ticket } from '@/types';

/** Finds a card's jobs by its number, which starts each of theirs. `mine` asks only for jobs the caller raised. */
const cardQuery = (cardNo: string, mine = false) => ({
  queryKey: ['tickets', 'card', cardNo, mine],
  queryFn: () => getTickets({ search: cardNo, page_size: 100, ...(mine ? { mine: 1 as const } : {}) }),
  staleTime: 30_000,
});

/** One card's jobs, in the server's order: as numbered. The search may also match another card, so those are dropped. */
const jobsOnCard = (cardNo: string | null | undefined, page: Page<Ticket> | undefined) =>
  (page?.results ?? []).filter((t) => t.job_card_no === cardNo);

/** Every job on one card the caller can see, or with `mine` the ones they raised. */
export function useCardJobs(cardNo: string | null | undefined, mine = false) {
  const query = useQuery({ ...cardQuery(cardNo ?? '', mine), enabled: !!cardNo });
  return { jobs: jobsOnCard(cardNo, query.data), ...loadOf(query) };
}

/** Every job on each card, by card number. One request a card. */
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
