import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getUsers } from '@/lib/api/users';

const USERS_KEY = ['admin', 'users'] as const;

/** Every account, for the admin's Users page. */
export function useUsers() {
  return useQuery({ queryKey: USERS_KEY, queryFn: getUsers });
}

/** Call after an account changes: reloads the users, the technician lists and the figures that count staff. */
export function useRefreshPeople() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: USERS_KEY });
    queryClient.invalidateQueries({ queryKey: ['technicians'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
  };
}
