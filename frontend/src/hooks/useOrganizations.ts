// The campuses and their facilities. The server sends each role only what it covers.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCampusRoster, getCampuses, getFacilities } from '@/lib/api/organizations';
import { EVERY_CAMPUS_ROLES } from '@/constants/roles';
import { useRole } from '@/lib/auth/permissions';
import { loadOf } from '@/hooks/load';
import type { Campus, CampusRosterRow, Facility } from '@/types';

const CAMPUSES_KEY = ['campuses'] as const;
const ROSTER_KEY = ['campus-roster'] as const;
const FACILITIES_KEY = ['facilities'] as const;

/** Every campus, for the roles that read them all; empty for the rest. */
export const useCampuses = () => {
  const everyCampus = EVERY_CAMPUS_ROLES.includes(useRole() ?? 'user');
  const { data } = useQuery<Campus[]>({
    queryKey: CAMPUSES_KEY,
    queryFn: () => getCampuses(),
    staleTime: 10 * 60 * 1000,
    enabled: everyCampus,
  });

  return { campuses: data ?? [] };
};

/** The campus register with its staffing, for the Campuses screen. `refetch`
 *  refreshes the plain campus list too, which every campus dropdown reads. */
export const useCampusRoster = () => {
  const queryClient = useQueryClient();
  const query = useQuery<CampusRosterRow[]>({
    queryKey: ROSTER_KEY,
    queryFn: () => getCampusRoster(),
  });

  return {
    campuses: query.data ?? [],
    ...loadOf(query),
    refetch: () => {
      queryClient.invalidateQueries({ queryKey: ROSTER_KEY });
      queryClient.invalidateQueries({ queryKey: CAMPUSES_KEY });
    },
  };
};

/** The facility register; with `campus`, the facilities at that campus, and with null, none until there is one. */
export const useFacilities = (campus?: number | null) => {
  const queryClient = useQueryClient();
  const query = useQuery<Facility[]>({
    queryKey: [...FACILITIES_KEY, campus ?? 'all'],
    queryFn: () => getFacilities(campus ?? undefined),
    enabled: campus !== null,
    staleTime: 5 * 60 * 1000,
  });

  return {
    facilities: query.data ?? [],
    ...loadOf(query),
    refetch: () => queryClient.invalidateQueries({ queryKey: FACILITIES_KEY }),
  };
};
