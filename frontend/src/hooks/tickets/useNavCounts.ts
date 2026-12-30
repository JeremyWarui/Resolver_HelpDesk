import { useQuery } from '@tanstack/react-query';
import { getTickets } from '@/lib/api/tickets';

const REFRESH_MS = 60_000;

/** The escalated jobs the viewer can see, as the sidebar's Tickets badge. Asks for one row, since only the count is read. */
export function useNavCounts(enabled = true): { escalated: number } {
  const { data } = useQuery({
    queryKey: ['tickets', 'nav-count', 'escalated'],
    queryFn: () => getTickets({ escalated: '1', page_size: 1 }),
    enabled,
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
  });
  return { escalated: data?.count ?? 0 };
}
