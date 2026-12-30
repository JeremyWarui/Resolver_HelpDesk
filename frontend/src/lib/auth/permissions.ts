// What the signed-in role may do. It decides which buttons show; the server checks again.

import { useAuthStore } from '@/stores/authStore';
import type { UserRole } from '@/types';

const CAN_ASSIGN: UserRole[] = ['admin', 'hod', 'hos'];

/** The signed-in role, or null when signed out. */
export function useRole(): UserRole | null {
  return useAuthStore((s) => s.user?.role) ?? null;
}

/** Whether the signed-in role may assign jobs. */
export function useCanAssign(): boolean {
  const role = useRole();
  return role != null && CAN_ASSIGN.includes(role);
}
