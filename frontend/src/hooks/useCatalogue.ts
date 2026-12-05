// The catalogue a requester picks from, and the reference rows behind it.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCatalog, getTrades, getFacilityTypes, type CatalogTrade, getCatalogCounts } from '@/lib/api/catalogue';
import { rows } from '@/lib/api/client';
import type { CodeRef, Trade } from '@/types';

/** Every active trade, with its service items nested.
 *
 *  Takes no campus: all five trades run everywhere, so one cache entry serves
 *  every requester whatever campus they are based at. */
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

/** A trade's icon code by its name, as the catalogue spells it; for figures keyed by trade name. */
export function useTradeCodes() {
  const catalog = useCatalog().data ?? [];
  return (name: string) => catalog.find((t) => t.name === name)?.code;
}

const TRADES_KEY = ['trades'] as const;

/** Every trade with its service items, including trades nobody is assigned to.
 *
 *  A trade with no technicians at a campus still routes tickets there. */
export function useTrades() {
  const queryClient = useQueryClient();
  const query = useQuery<Trade[]>({
    queryKey: TRADES_KEY,
    queryFn: async () => rows<Trade>((await getTrades()).data),
    staleTime: 5 * 60 * 1000,
  });

  return {
    trades: query.data ?? [],
    loading: query.isLoading,
    /** After a catalogue change: the admin's list and the one New Ticket offers. */
    invalidate: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: TRADES_KEY }),
      queryClient.invalidateQueries({ queryKey: ['catalog'] }),
    ]),
  };
}

/** The FacilityType rows, for forms that must send the FK rather than the code.
 *  Fixed reference data — cached for the session. The codes themselves are
 *  enumerated in `constants/catalogue.ts`; these are the database rows. */
export function useFacilityTypes() {
  const { data, isLoading } = useQuery<CodeRef[]>({
    queryKey: ['facility-types'],
    queryFn: getFacilityTypes,
    staleTime: Infinity,
  });

  return { facilityTypes: data ?? [], loading: isLoading };
}
