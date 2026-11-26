import { useQueries } from '@tanstack/react-query';
import { getTickets } from '@/lib/api/tickets';
import type { CardTotals } from '@/types';

/**
 * Each job card's totals across every trade on it, for the table's group headers.
 *
 * One request per card on screen: a card's jobs share its number as their
 * prefix, so `?search=` finds them. The bulk endpoint of phase 6 is to carry
 * these on the list row instead.
 */
export function useCardTotals(cardNos: string[]): Map<string, CardTotals> {
  const results = useQueries({
    queries: cardNos.map((cardNo) => ({
      queryKey: ['tickets', 'card', cardNo],
      queryFn: () => getTickets({ search: cardNo, page_size: 100 }),
      staleTime: 30_000,
    })),
  });
  const totals = new Map<string, CardTotals>();
  cardNos.forEach((cardNo, i) => {
    const jobs = (results[i].data?.results ?? []).filter((t) => t.job_card_no === cardNo);
    if (jobs.length === 0) return;
    totals.set(cardNo, {
      card_no: cardNo,
      requester: jobs[0].raised_by?.full_name ?? '',
      jobs: jobs.length,
      facilities: new Set(jobs.map((t) => t.facility).filter(Boolean)).size,
      done: jobs.filter((t) => t.status === 'resolved' || t.status === 'closed').length,
      trades: [...new Set(jobs.map((t) => t.trade?.name).filter((n): n is string => !!n))],
    });
  });
  return totals;
}
