// The catalogue a requester picks from, and the reference rows behind it.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCatalog, getCatalogCounts, getFacilityTypes, getTrades, type CatalogTrade } from '@/lib/api/catalogue';
import type { CodeRef, Trade } from '@/types';

/** Every active trade with its problems. It is the same at every campus. */
export function useCatalog() {
  return useQuery<CatalogTrade[]>({
    queryKey: ['catalog'],
    queryFn: getCatalog,
    staleTime: 5 * 60 * 1000,
  });
}

/** How many jobs were raised on each problem at a facility; nothing until one is picked. */
export function useCatalogCounts(facilityId: number | null) {
  return useQuery({
    queryKey: ['catalog', 'counts', facilityId],
    queryFn: () => getCatalogCounts(facilityId!),
    enabled: facilityId != null,
    staleTime: 5 * 60 * 1000,
  }).data;
}

/** Finds a trade's code from its name, for figures that carry only the name. */
export function useTradeCodes() {
  const catalog = useCatalog().data ?? [];
  return (name: string) => catalog.find((t) => t.name === name)?.code;
}

const TRADES_KEY = ['trades'] as const;

/** Every trade with its whole catalogue, retired problems included. */
export function useTrades() {
  const queryClient = useQueryClient();
  const query = useQuery<Trade[]>({
    queryKey: TRADES_KEY,
    queryFn: getTrades,
    staleTime: 5 * 60 * 1000,
  });

  return {
    trades: query.data ?? [],
    loading: query.isLoading,
    /** Call after a catalogue change: reloads this list and the one New Ticket offers. */
    invalidate: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: TRADES_KEY }),
      queryClient.invalidateQueries({ queryKey: ['catalog'] }),
    ]),
  };
}

/** The facility types with their ids, for the facility form. */
export function useFacilityTypes() {
  const { data, isLoading } = useQuery<CodeRef[]>({
    queryKey: ['facility-types'],
    queryFn: getFacilityTypes,
    staleTime: Infinity,
  });

  return { facilityTypes: data ?? [], loading: isLoading };
}
