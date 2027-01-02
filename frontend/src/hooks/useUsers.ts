import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { createRoleAssignment, createUser, deactivateUser, getUsers, reactivateUser, updateUser } from '@/lib/api/users';
import { ROLES_REQUIRING_CAMPUS } from '@/constants/roles';
import type { User, UserRole } from '@/types';

const USERS_KEY = ['admin', 'users'] as const;

/** Every account, for the admin. */
export function useUsers(enabled = true) {
  return useQuery({ queryKey: USERS_KEY, queryFn: getUsers, enabled });
}

/** What the admin sets on an account. */
export interface Account { email: string; role: UserRole; campusId: number | null; tradeIds: number[] }

export const accountOf = (u: User): Account => ({ email: u.email, role: u.role, campusId: u.home_campus_id, tradeIds: u.trade_ids });

/** Writes accounts, then reloads the users, the technician lists and the figures that count staff. */
export function useAccounts() {
  const queryClient = useQueryClient();
  const refresh = () => {
    for (const queryKey of [USERS_KEY, ['technicians'], ['campus-roster'], ['analytics']]) void queryClient.invalidateQueries({ queryKey });
  };

  /** Saves an account with its one role, or makes a new one. */
  async function write(user: User | null, { email, role, campusId, tradeIds }: Account): Promise<void> {
    try {
      const { id } = user ? await updateUser(user.id, { email, campus_id: campusId }) : await createUser({ email, campus_id: campusId! });
      // Always sent: the role's write also keeps a technician's sections in step.
      const displaced = await createRoleAssignment(id, {
        role,
        campus_id: ROLES_REQUIRING_CAMPUS.includes(role) ? campusId : null,
        trade_ids: role === 'technician' ? tradeIds : undefined,
      });
      // A post holds one person, so whoever had it is now a requester.
      if (displaced) toast.warning(`${displaced.full_name} is now a requester`, { description: displaced.detail, duration: 10_000 });
    } finally {
      refresh();
    }
  }

  async function setActive(users: User[], active: boolean): Promise<void> {
    try {
      for (const u of users) await (active ? reactivateUser : deactivateUser)(u.id);
    } finally {
      refresh();
    }
  }

  return { write, setActive };
}
