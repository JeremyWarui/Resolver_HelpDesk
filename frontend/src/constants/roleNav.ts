// Each role's sections: what the sidebar shows, the address of each, and its title.

import type { UserRole } from '@/types';
import { ROLE_BASE } from '@/constants/roles';
import {
  Inbox,
  LayoutDashboard,
  ClipboardList,
  PlusCircle,
  FileText,
  Users,
  Building,
  MapPin,
  PenToolIcon as Tool,
  BarChart,
  UserCog,
  Clock,
  MessageSquare,
  Bell,
  MessagesSquare,
  Wrench,
} from 'lucide-react';

/** A live count drawn as a badge beside a nav item. */
export type SidebarCount = 'waiting' | 'notifications' | 'systemFeedback';

/** What each count counts, said after its number: "4 waiting for you". */
export const COUNT_SAYS: Record<SidebarCount, string> = { waiting: 'waiting for you', notifications: 'unread', systemFeedback: 'new' };

interface NavItem {
  /** The section's key, the same one `RoleSections` uses. */
  id: string;
  /** URL sub-segment under the role's base path. '' is the landing section. */
  path: string;
  label: string;
  icon: React.ElementType;
  /** Which live count to append to the label, if any. */
  count?: SidebarCount;
  /** The section this page belongs to. It is not in the sidebar; its parent lights up instead. */
  parent?: string;
  /** Left out of the phone menu. Its address still opens. */
  desktopOnly?: true;
  /** Drawn in the sidebar's lower group, with the profile and logout. */
  account?: true;
}

interface RoleNav {
  items: NavItem[];
  subtitle?: string;
  /** The section the top bar's search opens, filtered by what was typed. */
  search: string;
}

// Items more than one role has.
const REPORTS: NavItem = { id: 'reports', path: 'reports', label: 'Reports', icon: FileText };
const TECHNICIANS: NavItem = { id: 'technicians', path: 'technicians', label: 'Technicians', icon: Users };
const FACILITIES: NavItem = { id: 'facilities', path: 'facilities', label: 'Facilities', icon: Building };
const CAMPUSES: NavItem = { id: 'campuses', path: 'campuses', label: 'Campuses', icon: MapPin };
const NOTIFICATIONS: NavItem = { id: 'notifications', path: 'notifications', label: 'Notifications', icon: Bell, count: 'notifications' };
/** The tickets a staff member raised themselves. */
const MY_REQUESTS: NavItem = { id: 'myRequests', path: 'my-requests', label: 'My Requests', icon: Inbox, account: true };

/** The form that raises tickets. The requester has it in the sidebar; the staff reach it from My Requests. */
const NEW_TICKET: NavItem = { id: 'submitTicket', path: 'new', label: 'New Ticket', icon: PlusCircle };
const STAFF_NEW_TICKET: NavItem = { ...NEW_TICKET, id: 'submitTicket', parent: 'myRequests' };

/** One job card the account sent, at `cards/<card number>`, under the list it belongs to. */
const card = (parent: string): NavItem => ({ id: 'card', path: 'cards', label: 'Job card', icon: ClipboardList, parent });

/** The HOS and the HOD have the same sections. The server decides what each one covers. */
const SUPERVISOR_ITEMS: NavItem[] = [
  { id: 'dashboard',   path: '',            label: 'Dashboard',    icon: LayoutDashboard },
  { id: 'tickets',     path: 'tickets',     label: 'Tickets',      icon: ClipboardList, count: 'waiting' },
  TECHNICIANS,
  FACILITIES,
  REPORTS,
  { id: 'feedback',    path: 'feedback',    label: 'Ratings',      icon: MessageSquare },
  NOTIFICATIONS,
  MY_REQUESTS,
  STAFF_NEW_TICKET,
  card('myRequests'),
  // For a visual test only; left out of the build.
  ...(import.meta.env.DEV ? [{ id: 'bulkResult', path: 'bulk-result', label: 'Tickets', icon: ClipboardList, parent: 'tickets' }] : []),
];

export const ROLE_NAV: Record<UserRole, RoleNav> = {
  user: {
    items: [
      { id: 'dashboard',    path: '',        label: 'Dashboard',  icon: LayoutDashboard },
      { id: 'userTickets',  path: 'tickets', label: 'My Tickets', icon: ClipboardList, desktopOnly: true },
      NEW_TICKET,
      NOTIFICATIONS,
      card('userTickets'),
    ],
    search: 'userTickets',
  },
  technician: {
    items: [
      { id: 'dashboard',       path: '',          label: 'My Jobs',          icon: Wrench },
      { id: 'section',         path: 'section',   label: 'Section Tickets',  icon: LayoutDashboard, desktopOnly: true },
      { id: 'reports',         path: 'reports',   label: 'My Reports',       icon: FileText },
      { id: 'feedback',        path: 'feedback',  label: 'My Feedback',      icon: MessageSquare },
      NOTIFICATIONS,
      MY_REQUESTS,
      STAFF_NEW_TICKET,
      card('myRequests'),
      // For a visual test only; left out of the build.
      ...(import.meta.env.DEV ? [{ id: 'states', path: 'states', label: 'My Jobs', icon: Wrench, parent: 'dashboard' }] : []),
    ],
    search: 'section',
  },
  hos: {
    items: SUPERVISOR_ITEMS,
    subtitle: 'Section Head Portal',
    search: 'tickets',
  },
  hod: {
    items: SUPERVISOR_ITEMS,
    subtitle: 'Head of Department Portal',
    search: 'tickets',
  },
  // Every campus, read only.
  manager: {
    items: [
      { id: 'dashboard',   path: '',            label: 'Dashboard',   icon: LayoutDashboard },
      { id: 'tickets',     path: 'tickets',     label: 'Tickets',     icon: ClipboardList },
      REPORTS,
      TECHNICIANS,
      FACILITIES,
      CAMPUSES,
      { id: 'feedback',    path: 'feedback',    label: 'Ratings',     icon: MessageSquare },
      NOTIFICATIONS,
      MY_REQUESTS,
      STAFF_NEW_TICKET,
      card('myRequests'),
    ],
    subtitle: 'Manager Portal',
    search: 'tickets',
  },
  admin: {
    items: [
      { id: 'dashboard',   path: '',            label: 'Dashboard',         icon: BarChart },
      { id: 'tickets',     path: 'tickets',     label: 'Tickets',           icon: ClipboardList },
      REPORTS,
      TECHNICIANS,
      FACILITIES,
      CAMPUSES,
      { id: 'feedback',    path: 'ratings',     label: 'Ratings',           icon: MessageSquare },
      { id: 'inventory',   path: 'catalogue',   label: 'Service Catalogue', icon: Tool },
      { id: 'users',       path: 'users',       label: 'Users',             icon: UserCog },
      { id: 'sla-rules',   path: 'sla-rules',   label: 'SLA Rules',         icon: Clock },
      { id: 'system-feedback', path: 'system-feedback', label: 'System Feedback', icon: MessagesSquare, count: 'systemFeedback' },
      NOTIFICATIONS,
      MY_REQUESTS,
      STAFF_NEW_TICKET,
      card('myRequests'),
    ],
    search: 'tickets',
  },
};

/** A section's address under the role's base path. */
export function sectionHref(role: UserRole, id: string): string {
  const path = ROLE_NAV[role].items.find((item) => item.id === id)?.path;
  return ROLE_BASE[role] + (path ? `/${path}` : '');
}

/** One job card's address under the role's base path. */
export function cardHref(role: UserRole, cardNo: string): string {
  return `${ROLE_BASE[role]}/cards/${encodeURIComponent(cardNo)}`;
}

/** The section an address shows. An unknown address shows the role's first section. */
export function sectionFromPath(nav: RoleNav, pathname: string): string {
  const sub = pathname.split('/').filter(Boolean)[1] ?? '';
  return nav.items.find((item) => item.path === sub)?.id ?? nav.items[0].id;
}

/** What the header calls a section. */
export function sectionTitle(nav: RoleNav, id: string): string {
  const item = nav.items.find((i) => i.id === id);
  const named = item?.parent ? nav.items.find((i) => i.id === item.parent) : item;
  return named?.label ?? 'Dashboard';
}

/** The sidebar entry a section lights up: itself, or the section it is a tab of. */
export function sidebarSection(nav: RoleNav, id: string): string {
  return nav.items.find((item) => item.id === id)?.parent ?? id;
}
