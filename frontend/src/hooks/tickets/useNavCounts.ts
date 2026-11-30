/**
 * The supervisors' sidebar count: the jobs escalated in their scope, on Tickets.
 *
 * `page_size: 1` on purpose: only `count` is read. The query is role-scoped
 * server-side like every other ticket read, so a HOS's badge counts their
 * campus. A technician's sidebar has no counted item: their counts are the
 * My Jobs tabs.
 */
import { useQuery } from '@tanstack/react-query';
import { getTickets } from '@/lib/api/tickets';

/** Long enough that navigating between pages does not refetch on every click.
 *  The poll picks up what changes server-side, like a scheduled escalation. */
const STALE_MS = 60_000;

const ESCALATED_PARAMS = { escalated: '1' as const, page_size: 1 };

export function useNavCounts(enabled = true): { escalated: number } {
  const escalated = useQuery({
    queryKey: ['tickets', 'nav-count', 'escalated'],
    queryFn: () => getTickets(ESCALATED_PARAMS),
    enabled,
    staleTime: STALE_MS,
    refetchInterval: STALE_MS,
  });
  return { escalated: escalated.data?.count ?? 0 };
}
