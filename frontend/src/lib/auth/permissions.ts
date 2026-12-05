// What a role may do to a ticket it can already see. Guards the action buttons
// on the ticket detail; the API is the authoritative layer and refuses the same
// things.
//
// Actions only — which sections a role reaches is `ROLE_NAV`.

import { useAuthStore } from '@/stores/authStore';
import type { UserRole } from '@/types';

interface PermissionMap {
  canAssignTicket: boolean;
  canReopenTicket: boolean;
}

/** Signed out, or a role the map does not know: refuse everything. */
const NONE: PermissionMap = {
  canAssignTicket: false,
  canReopenTicket: false,
};

const ROLE_PERMISSIONS: Record<UserRole, PermissionMap> = {
  user: {
    canAssignTicket: false,
    canReopenTicket: true,   // reopens a job that was not fixed
  },

  technician: {
    canAssignTicket: false,
    canReopenTicket: false,
  },

  hos: {
    canAssignTicket: true,
    canReopenTicket: false,
  },

  hod: {
    canAssignTicket: true,
    canReopenTicket: false,
  },

  // The manager reads figures only and acts on no ticket.
  manager: NONE,

  admin: {
    canAssignTicket: true,
    canReopenTicket: true,
  },
};

/** What the signed-in role may do. */
export function usePermissions(): PermissionMap {
  const role = useAuthStore((s) => s.user?.role);
  return (role && ROLE_PERMISSIONS[role]) ?? NONE;
}

/** The signed-in role, or null when signed out. */
export function useRole(): UserRole | null {
  return useAuthStore((s) => s.user?.role) ?? null;
}
