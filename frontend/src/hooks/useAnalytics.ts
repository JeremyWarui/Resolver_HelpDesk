// Every hook that reads figures from `/analytics/`.

import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getAnalytics, getCover, getDashboard, getHotspots, getOverview, getQuality } from '@/lib/api/analytics';
import { getSectionRatings } from '@/lib/api/tickets';
import { useFacilities } from '@/hooks/useOrganizations';
import { periodKey, periodParams, type ReportPeriod } from '@/constants/analytics';
import type { AnalyticsEnvelope, AnalyticsParams, CoverEnvelope, DashboardEnvelope, DashboardParams, Facility, HotspotsEnvelope, OverviewEnvelope, OverviewParams, QualityEnvelope, QualityParams } from '@/types';

/** The figures for what the signed-in user covers. */
export function useAnalytics(params?: AnalyticsParams) {
  const { data, isLoading } = useQuery<AnalyticsEnvelope>({
    queryKey: ['analytics', params],
    queryFn: () => getAnalytics(params),
    staleTime: 2 * 60 * 1000,
  });
  return { data: data ?? null, loading: isLoading };
}

/** The overview report for a period, and one campus when given. */
export function useOverview(params: OverviewParams) {
  const { data, isLoading, error } = useQuery<OverviewEnvelope>({
    queryKey: ['analytics', 'overview', params],
    queryFn: () => getOverview(params),
    staleTime: 2 * 60 * 1000,
  });
  return { data: data ?? null, loading: isLoading, error };
}

/** Service quality for the period, campus and trade picked. The old figures stay on screen until the new ones arrive. */
export function useQuality(params: QualityParams) {
  const { data, isLoading, error } = useQuery<QualityEnvelope>({
    queryKey: ['analytics', 'quality', params],
    queryFn: () => getQuality(params),
    staleTime: 2 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
  return { data: data ?? null, loading: isLoading, error };
}

/** Facilities and recurring issues for the period, campus and trade picked. */
export function useHotspots(params: QualityParams) {
  const { data, isLoading, error } = useQuery<HotspotsEnvelope>({
    queryKey: ['analytics', 'hotspots', params],
    queryFn: () => getHotspots(params),
    staleTime: 2 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
  return { data: data ?? null, loading: isLoading, error };
}

/** The dashboard's figures, refreshed every minute while it is open. */
export function useDashboard(params: DashboardParams) {
  const { data, isLoading, error } = useQuery<DashboardEnvelope>({
    queryKey: ['analytics', 'dashboard', params],
    queryFn: () => getDashboard(params),
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
    placeholderData: keepPreviousData,
  });
  return { data: data ?? null, loading: isLoading, error };
}

/** Average ratings by section and campus over a period. A new rating refreshes it. */
export function useSectionRatings(period: ReportPeriod) {
  return useQuery({ queryKey: ['tickets', 'feedback', 'sections', periodKey(period)], queryFn: () => getSectionRatings(periodParams(period)) });
}

/** Who can work each trade at each campus the caller reads. */
export function useCover() {
  const { data } = useQuery<CoverEnvelope>({
    queryKey: ['analytics', 'cover'],
    queryFn: getCover,
    staleTime: 60 * 1000,
  });
  return { cover: data ?? null };
}

export interface FacilityHealthRow {
  id: number;
  name: string;
  campus: string;
  type: string;
  /** The register row itself, for the edit form. */
  facility: Facility;
  total: number;
  open: number;
  /** The trade with the most jobs here; null when two tie or there are none. */
  topTrade: string | null;
}

/** Every facility with the jobs raised at it, busiest first. One with no jobs still has a row. */
export function useFacilityHealth(params?: AnalyticsParams) {
  const register = useFacilities();
  const facilities = register.facilities;
  const { data, loading } = useAnalytics({ ...params, group_by: 'facility,trade' });

  const rows = useMemo<FacilityHealthRow[]>(() => {
    type Figures = Pick<FacilityHealthRow, 'total' | 'open'> & { trades: { trade: string; total: number }[] };
    const byFacility = new Map<number, Figures>();
    for (const row of data?.breakdown ?? []) {
      const id = Number(row.key);
      const entry = byFacility.get(id) ?? { total: 0, open: 0, trades: [] };
      entry.total += row.total;
      entry.open += row.open;
      entry.trades.push({ trade: row.label_2 ?? '—', total: row.total });
      byFacility.set(id, entry);
    }

    return facilities
      .map((f) => {
        const figures = byFacility.get(f.id);
        const trades = [...(figures?.trades ?? [])].sort((a, b) => b.total - a.total);
        return {
          id: f.id,
          name: f.name,
          campus: f.campus_name,
          type: f.facility_type_name,
          facility: f,
          total: figures?.total ?? 0,
          open: figures?.open ?? 0,
          topTrade:
            trades.length && (trades.length === 1 || trades[0].total > trades[1].total)
              ? trades[0].trade
              : null,
        };
      })
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }, [facilities, data]);

  return {
    rows,
    /** Re-read the register after a create or an edit. */
    refetch: register.refetch,
    loading: loading || register.loading,
  };
}
