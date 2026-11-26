import { useQueries, useQuery } from '@tanstack/react-query';
import { getTechnicians } from '@/lib/api/users';
import { getTickets } from '@/lib/api/tickets';
import type { Technician, Ticket } from '@/types';

/**
 * The technician roster for the caller's scope, optionally narrowed.
 *
 * GET /technicians/ derives scope from the JWT role and fails closed — admin
 * sees every campus, an HOS their own. `campus` and `trade` only narrow it.
 *
 * Both halves of the pair matter when picking an assignee: a Nairobi plumber
 * is no more an option for a Nairobi carpentry job than a Mombasa carpenter
 * is, and the server refuses the assignment either way.
 *
 * Includes idle technicians: a trade with nobody in it still routes work, and
 * that gap is worth seeing.
 */
export function useTechnicians(
  params?: { campus?: number | null; trade?: number | null },
  options?: { enabled?: boolean },
) {
  const campus = params?.campus ?? undefined;
  const trade = params?.trade ?? undefined;

  const query = useQuery<Technician[]>({
    queryKey: ['technicians', campus ?? null, trade ?? null],
    queryFn: () => getTechnicians({ campus, trade }),
    enabled: options?.enabled ?? true,
    staleTime: 2 * 60 * 1000,
  });

  return {
    technicians: query.data ?? [],
    loading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}

/**
 * Who can take every one of `jobs`: technicians covering each job's trade at its
 * campus, with how many live jobs each holds now (`active`, once it has loaded).
 */
export function useFitTechnicians(jobs: Pick<Ticket, 'requester_campus' | 'trade'>[]) {
  const campuses = [...new Set(jobs.map((t) => t.requester_campus?.id).filter((id): id is number => id != null))];
  const trades = [...new Set(jobs.map((t) => t.trade?.id).filter((id): id is number => id != null))];
  const { technicians } = useTechnicians(
    { campus: campuses.length === 1 ? campuses[0] : null, trade: trades.length === 1 ? trades[0] : null },
    { enabled: jobs.length > 0 },
  );
  const fit = technicians.filter((t) => trades.every((id) => t.trade_ids.includes(id)) && campuses.every((id) => t.campus_ids.includes(id)));
  const loads = useQueries({
    queries: fit.map((t) => ({
      queryKey: ['tickets', 'count', { assigned_to: t.id, status: 'active' }],
      queryFn: () => getTickets({ assigned_to: t.id, status: 'active', page_size: 1 }).then((r) => r.count),
    })),
  });
  return fit.map((t, i) => ({ ...t, active: loads[i]?.data }));
}
