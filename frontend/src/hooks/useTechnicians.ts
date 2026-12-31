import { useQuery } from '@tanstack/react-query';
import { getTechnicians } from '@/lib/api/users';
import type { Technician, Ticket } from '@/types';

/** The technicians the viewer can see, idle ones included; `campus` and `trade` narrow the list. */
export function useTechnicians(
  { campus, trade }: { campus?: number; trade?: number } = {},
  { enabled = true }: { enabled?: boolean } = {},
) {
  const { data, isLoading } = useQuery<Technician[]>({
    queryKey: ['technicians', { campus, trade }],
    queryFn: () => getTechnicians({ campus, trade }),
    enabled,
    staleTime: 2 * 60 * 1000,
  });
  return { technicians: data ?? [], loading: isLoading };
}

/** The technicians who cover the trade and campus of every one of `jobs`. */
export function useFitTechnicians(jobs: Pick<Ticket, 'requester_campus' | 'trade'>[]) {
  const campuses = [...new Set(jobs.map((t) => t.requester_campus.id))];
  const trades = [...new Set(jobs.map((t) => t.trade.id))];
  const { technicians, loading } = useTechnicians(
    {
      campus: campuses.length === 1 ? campuses[0] : undefined,
      trade: trades.length === 1 ? trades[0] : undefined,
    },
    { enabled: jobs.length > 0 },
  );
  const fit = technicians.filter((t) => trades.every((id) => t.trade_ids.includes(id)) && campuses.every((id) => t.campus_ids.includes(id)));
  return { fit, loading };
}
