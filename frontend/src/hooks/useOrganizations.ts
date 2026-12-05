// The org register: the campuses, and the facilities on them. Both are served
// by `lib/api/organizations.ts` and both are scoped server-side, so every role
// reads the same call and sees its own rows.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCampusRoster, getCampuses, getFacilities } from '@/lib/api/organizations';
import type { Campus, CampusRosterRow, Facility } from '@/types';

const CAMPUSES_KEY = ['campuses'] as const;
const ROSTER_KEY = ['campus-roster'] as const;
const FACILITIES_KEY = ['facilities'] as const;

export const useCampuses = (options?: { enabled?: boolean }) => {
  const { data } = useQuery<Campus[]>({
    queryKey: CAMPUSES_KEY,
    queryFn: () => getCampuses(),
    staleTime: 10 * 60 * 1000,
    enabled: options?.enabled ?? true,
  });

  return { campuses: data ?? [] };
};

/** The campus register with its staffing, for the Campuses screen. `refetch`
 *  refreshes the plain campus list too, which every campus dropdown reads. */
export const useCampusRoster = () => {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery<CampusRosterRow[]>({
    queryKey: ROSTER_KEY,
    queryFn: () => getCampusRoster(),
  });

  return {
    campuses: data ?? [],
    loading: isLoading,
    refetch: () => {
      queryClient.invalidateQueries({ queryKey: ROSTER_KEY });
      queryClient.invalidateQueries({ queryKey: CAMPUSES_KEY });
    },
  };
};

/** The facility register; with `campus`, the facilities at that campus, and with null, none until there is one. */
export const useFacilities = (campus?: number | null) => {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery<Facility[]>({
    queryKey: [...FACILITIES_KEY, campus ?? 'all'],
    queryFn: () => getFacilities(campus ?? undefined),
    enabled: campus !== null,
    staleTime: 5 * 60 * 1000,
  });

  return {
    facilities: data ?? [],
    loading: isLoading,
    refetch: () => queryClient.invalidateQueries({ queryKey: FACILITIES_KEY }),
  };
};
