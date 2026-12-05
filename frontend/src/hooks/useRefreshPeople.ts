import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getUsers } from '@/lib/api/users';

/** The admin's account register. */
const USERS_KEY = ['admin', 'users'] as const;

/** Every account, for the admin's register. */
export function useUsers() {
  return useQuery({ queryKey: USERS_KEY, queryFn: getUsers });
}

/** After an account changes: the register, every technician list, and the
 *  figures that count staff, so no page shows the old person. */
export function useRefreshPeople() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: USERS_KEY });
    queryClient.invalidateQueries({ queryKey: ['technicians'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
  };
}
