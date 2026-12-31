import { useQuery } from '@tanstack/react-query';
import { getTickets } from '@/lib/api/tickets';

const REFRESH_MS = 60_000;

/** The jobs waiting for the supervisor signed in, as the sidebar's Tickets badge. Asks for one row, since only the count is read. */
export function useNavCounts(enabled = true): { waiting: number } {
  const { data } = useQuery({
    queryKey: ['tickets', 'nav-count', 'waiting'],
    queryFn: () => getTickets({ waiting: '1', page_size: 1 }),
    enabled,
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
  });
  return { waiting: data?.count ?? 0 };
}
