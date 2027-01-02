// Every hook that reads figures from `/analytics/`.

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getDashboard, getGaps, getHotspots, getOverview, getStanding } from '@/lib/api/analytics';
import { loadOf } from '@/hooks/load';
import type { ReportParams, StandingBy, StandingRow } from '@/types';

const FRESH = 2 * 60 * 1000;

/** A report over a period. The old figures stay on screen until the new ones arrive. */
export function useOverview(params: ReportParams) {
  return useQuery({ queryKey: ['analytics', 'overview', params], queryFn: () => getOverview(params), staleTime: FRESH, placeholderData: keepPreviousData });
}

/** Buildings and repeats over a period. */
export function useHotspots(params: ReportParams) {
  return useQuery({ queryKey: ['analytics', 'hotspots', params], queryFn: () => getHotspots(params), staleTime: FRESH, placeholderData: keepPreviousData });
}

/** The dashboard, refreshed every minute while it is open. */
export function useDashboard() {
  return useQuery({ queryKey: ['analytics', 'dashboard'], queryFn: getDashboard, staleTime: 30 * 1000, refetchInterval: 60 * 1000 });
}

/** How each row of a register stands, by its id, for the figures beside its name; `facility` counts the jobs at one building. */
export function useStanding(by: StandingBy, facility?: number) {
  const query = useQuery({ queryKey: ['analytics', 'standing', by, facility], queryFn: () => getStanding(by, facility), staleTime: FRESH });
  return { standing: new Map<number, StandingRow>((query.data ?? []).map((row) => [row.key, row])), ...loadOf(query) };
}

/** The sections with no technician, over the campuses the viewer reads. */
export function useGaps() {
  const query = useQuery({ queryKey: ['analytics', 'gaps'], queryFn: getGaps, staleTime: FRESH });
  return { gaps: query.data ?? [], ...loadOf(query) };
}
