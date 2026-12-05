// Every analytics read, and the facility register joined to its breakdown.

import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getAnalytics, getCover, getDashboard, getHotspots, getOverview, getQuality } from '@/lib/api/analytics';
import { getSectionRatings } from '@/lib/api/tickets';
import { useFacilities } from '@/hooks/useOrganizations';
import { periodKey, periodParams, type ReportPeriod } from '@/constants/analytics';
import type { AnalyticsEnvelope, AnalyticsParams, CoverEnvelope, DashboardEnvelope, DashboardParams, Facility, HotspotsEnvelope, OverviewEnvelope, OverviewParams, QualityEnvelope, QualityParams } from '@/types';

/** The reporting envelope for the signed-in user. `group_by` is checked server-side. */
export function useAnalytics(params?: AnalyticsParams) {
  const { data, isLoading } = useQuery<AnalyticsEnvelope>({
    queryKey: ['analytics', params],
    queryFn: () => getAnalytics(params),
    staleTime: 2 * 60 * 1000,
  });
  return { data: data ?? null, loading: isLoading };
}

/** The HOD's and HOS's Reports page for a period. */
export function useOverview(params: OverviewParams) {
  const { data, isLoading, error } = useQuery<OverviewEnvelope>({
    queryKey: ['analytics', 'overview', params.days ?? null, params.fy ?? null, params.quarter ?? null, params.bucket, params.campus ?? null],
    queryFn: () => getOverview(params),
    staleTime: 2 * 60 * 1000,
  });
  return { data: data ?? null, loading: isLoading, error };
}

/** Service quality (M1) for the period, campus and trade the header holds; a new filter keeps the last figures until its own arrive. */
export function useQuality(params: QualityParams) {
  const { data, isLoading, error } = useQuery<QualityEnvelope>({
    queryKey: ['analytics', 'quality', params.days ?? null, params.fy ?? null, params.quarter ?? null, params.campus ?? null, params.trade ?? null],
    queryFn: () => getQuality(params),
    staleTime: 2 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
  return { data: data ?? null, loading: isLoading, error };
}

/** Facilities and recurring issues (M2) for the period, campus and trade the header holds. */
export function useHotspots(params: QualityParams) {
  const { data, isLoading, error } = useQuery<HotspotsEnvelope>({
    queryKey: ['analytics', 'hotspots', params.days ?? null, params.fy ?? null, params.quarter ?? null, params.campus ?? null, params.trade ?? null],
    queryFn: () => getHotspots(params),
    staleTime: 2 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
  return { data: data ?? null, loading: isLoading, error };
}

/** The dashboard of the admin, manager, HOD or HOS, refreshed every minute while it
 *  is open. A new chart period keeps the last figures on screen until its own
 *  arrive. */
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

/** Average ratings by section and campus over a period (R2); keyed under the ratings, so a new rating refreshes it. */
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

interface FacilityTradeSlice {
  trade: string;
  total: number;
}

export interface FacilityHealthRow {
  id: number;
  name: string;
  campus: string;
  type: string;
  /** The register row itself, for the details sheet and the edit form. */
  facility: Facility;
  total: number;
  open: number;
  trades: FacilityTradeSlice[];
  /** Null on a tie as well as on silence: a leader drawn from a tie is a claim
   *  the data does not support. */
  topTrade: string | null;
}

/** The facility register joined to the work raised against it, cut by trade; a facility with no tickets still has a row. */
export function useFacilityHealth(params?: AnalyticsParams) {
  const register = useFacilities();
  const facilities = register.facilities;
  const { data, loading } = useAnalytics({ ...params, group_by: 'facility,trade' });

  const rows = useMemo<FacilityHealthRow[]>(() => {
    type Figures = Pick<FacilityHealthRow, 'total' | 'open' | 'trades'>;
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
          trades,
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
