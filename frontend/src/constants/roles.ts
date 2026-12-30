// Everything the frontend knows about a role: what it is called, how it sorts,
// what it covers, and where it lives.

import type { UserRole } from '@/types';

/** A role's pill: its short name and colours, in the status pills' tokens. */
export const ROLE_BADGE_STYLES: Record<UserRole, string> = {
  user: 'bg-pill-closed-bg text-pill-closed',
  technician: 'bg-pill-assigned-bg text-pill-assigned',
  hos: 'bg-pill-hold-bg text-pill-hold',
  hod: 'bg-pill-hold-bg text-pill-hold',
  manager: 'bg-pill-open-bg text-pill-open',
  admin: 'bg-pill-overdue-bg text-pill-overdue',
};

/** A role as a pill or a filter says it. */
export const ROLE_SHORT: Record<UserRole, string> = {
  user: 'Requester', technician: 'Technician', hos: 'HOS', hod: 'HOD', manager: 'Manager', admin: 'Admin',
};

export const ROLE_ORDER: UserRole[] = ['admin', 'manager', 'hod', 'hos', 'technician', 'user'];

/** The first part of each role's addresses. App.tsx writes its routes out by hand, so change both. */
export const ROLE_BASE: Record<UserRole, string> = {
  user: '/user',
  technician: '/tech',
  hos: '/hos',
  hod: '/hod',
  manager: '/director',
  admin: '/dashboard',
};

/** Who a ticket has climbed to, keyed by Ticket.current_level: short for a badge, full to finish "Escalated to …". */
export const ESCALATION_LEVEL: Record<string, { short: string; full: string }> = {
  technician: { short: 'Tech', full: 'the technician' },
  hos:        { short: 'HOS',  full: 'the head of section' },
  hod:        { short: 'HOD',  full: 'the head of department' },
};

/** The roles that belong to one campus. Matches `CAMPUS_ROLES` in `accounts/models.py`. */
export const ROLES_REQUIRING_CAMPUS: UserRole[] = ['technician', 'hos', 'hod'];

/** Whether the scheduled escalation check is alive (`schedule_state` from the
 *  server). `alert` is every state but running. */
export const ESCALATION_SCHEDULE: Record<'never' | 'failing' | 'stale' | 'running', { label: string; alert: boolean }> = {
  never:   { label: 'Not scheduled', alert: true },
  failing: { label: 'Failing',       alert: true },
  stale:   { label: 'Stopped',       alert: true },
  running: { label: 'Running',       alert: false },
};

/** The roles that see every campus. Matches `EVERY_CAMPUS_ROLES` in `common/roles.py`. */
export const EVERY_CAMPUS_ROLES: UserRole[] = ['admin', 'manager'];

/** The roles that work at a desk. Their pages are laid out for a computer. */
export const DESK_ROLES: UserRole[] = ['admin', 'manager', 'hod', 'hos'];

