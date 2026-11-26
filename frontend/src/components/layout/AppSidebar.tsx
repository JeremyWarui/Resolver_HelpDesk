import { useState, type ElementType } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { LogOut, Menu, PanelLeft, Send, User, Wrench } from 'lucide-react';
import { SendFeedbackDialog } from '@/components/shared/feedback/SendFeedbackDialog';
import { cn } from '@/lib/utils';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useRole } from '@/lib/auth/permissions';
import { useUIStore } from '@/stores/uiStore';
import { useLogout } from '@/hooks/useAuth';
import { ROLE_NAV, sectionFromPath, sectionHref, sidebarSection, type SidebarCount } from '@/constants/roleNav';
import { useNavCounts } from '@/hooks/tickets/useNavCounts';
import { useNotifications } from '@/hooks/useNotifications';
import { useNewSystemFeedbackCount } from '@/hooks/useSystemFeedback';
import { ROLE_BASE } from '@/constants/roles';

/** Each counted queue's badge, in the colour of what it counts. */
const COUNT_TONE: Record<SidebarCount, string> = {
  escalated: 'bg-tone-red',
  pending: 'bg-tone-violet',
  notifications: 'bg-tone-red',
  systemFeedback: 'bg-tone-blue',
};

/** The floating brown rail. The desktop sidebar and the phone drawer both wear it. */
const RAIL = 'bg-linear-to-b from-sidebar-from to-sidebar-to shadow-sidebar';

/** One row of the rail: a nav link, My Profile, Send feedback or Logout. */
function RailRow({ icon: Icon, label, active = false, expanded, count, countTone }: {
  icon: ElementType;
  label: string;
  active?: boolean;
  expanded: boolean;
  count?: number;
  countTone?: string;
}) {
  return (
    <>
      {active && <span aria-hidden className="absolute inset-y-2 left-0 w-0.75 rounded-full bg-lime shadow-lime" />}
      <span className="relative shrink-0">
        <Icon className={cn('size-4.5', active ? 'text-lime' : 'text-sidebar-icon')} />
        {/* Collapsed there is no room for a number, so it becomes a dot and the count moves to the tooltip. */}
        {!expanded && !!count && (
          <span aria-hidden className={cn('absolute -right-1 -top-1 size-2 rounded-full ring-2 ring-sidebar-from', countTone)} />
        )}
      </span>
      {expanded && <span className="truncate">{label}</span>}
      {expanded && !!count && (
        <span
          className={cn('ml-auto inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full px-1.25 text-micro font-semibold tabular-nums text-white', countTone)}
          aria-label={`${count} ${label}`}
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </>
  );
}

function rowClass(active: boolean, expanded: boolean): string {
  return cn(
    'relative flex h-9.5 w-full items-center gap-2.5 rounded-lg px-3 text-sm transition-colors',
    active
      ? 'bg-linear-to-r from-lime/18 to-lime/0 font-bold text-white'
      : 'font-medium text-sidebar-text hover:bg-linear-to-r hover:from-lime/12 hover:to-lime/0 hover:text-white',
    !expanded && 'justify-center px-0',
  );
}

interface RailProps {
  expanded: boolean;
  /** Collapses or expands the desktop rail. Absent in the phone drawer. */
  onToggle?: () => void;
  /** Called after any choice, so the phone drawer can close itself. */
  onNavigate?: () => void;
  /** Drawn in the phone drawer: sections marked `desktopOnly` are left out. */
  phone?: boolean;
}

/** The navigation itself, drawn by the desktop rail and the phone drawer alike. */
function RailContent({ expanded, onToggle, onNavigate, phone = false }: RailProps) {
  const role = useRole() ?? 'user';
  const { handleLogout } = useLogout();
  const { pathname } = useLocation();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const config = ROLE_NAV[role];
  const base = ROLE_BASE[role];

  // The queue counts are fetched only for a sidebar that shows a queue.
  const wantsQueueCounts = config.items.some((item) => item.count === 'escalated' || item.count === 'pending');
  const queueCounts = useNavCounts(wantsQueueCounts);
  const { unreadCount } = useNotifications();
  const newFeedback = useNewSystemFeedbackCount(role === 'admin');
  const counts: Record<SidebarCount, number> = { ...queueCounts, notifications: unreadCount, systemFeedback: newFeedback };

  const current = pathname.startsWith(base) ? sidebarSection(config, sectionFromPath(config, pathname)) : null;
  const listed = config.items.filter((item) => !item.parent && !(phone && item.desktopOnly));

  const link = ({ id, label, icon, count }: (typeof listed)[number]) => {
    const active = current === id;
    const n = count ? counts[count] : 0;
    return (
      <Link
        key={id}
        to={sectionHref(role, id)}
        onClick={onNavigate}
        className={rowClass(active, expanded)}
        aria-current={active ? 'page' : undefined}
        title={expanded ? undefined : n > 0 ? `${label}, ${n}` : label}
      >
        <RailRow icon={icon} label={label} active={active} expanded={expanded} count={n} countTone={count && COUNT_TONE[count]} />
      </Link>
    );
  };

  return (
    <>
      <div className={cn('mb-2 flex h-15 shrink-0 items-center gap-2.5 px-1.5', !expanded && 'justify-center px-0')}>
        {expanded && (
          <>
            <span className="inline-flex size-7.5 shrink-0 items-center justify-center rounded-md bg-lime">
              <Wrench className="size-4 text-sidebar-from" aria-hidden />
            </span>
            <span className="flex-1 truncate text-lg font-bold tracking-[-0.015em] text-white">Resolver</span>
          </>
        )}
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-icon hover:text-white"
            aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            <PanelLeft className="size-4" />
          </button>
        )}
      </div>

      {expanded && config.subtitle && (
        <p className="px-3 pb-2 text-micro font-bold uppercase tracking-[0.08em] text-sidebar-label">{config.subtitle}</p>
      )}

      <nav aria-label="Sections" className="flex flex-col gap-0.5 overflow-y-auto">
        {listed.filter((item) => !item.account).map(link)}
      </nav>

      <span className="flex-1" />
      <div aria-hidden className="mx-1.5 my-2 h-px shrink-0 bg-sidebar-rule" />

      <div className="flex shrink-0 flex-col gap-0.5">
        {listed.filter((item) => item.account).map(link)}
        {/* The admin is who reads it, so the admin has nothing to send. */}
        {role !== 'admin' && (
          <button type="button" onClick={() => setFeedbackOpen(true)} className={rowClass(false, expanded)} title={expanded ? undefined : 'Send feedback'}>
            <RailRow icon={Send} label="Send feedback" expanded={expanded} />
          </button>
        )}
        <NavLink to="/profile" onClick={onNavigate} className={({ isActive }) => rowClass(isActive, expanded)} title={expanded ? undefined : 'My Profile'}>
          {({ isActive }) => <RailRow icon={User} label="My Profile" active={isActive} expanded={expanded} />}
        </NavLink>
        <button type="button" onClick={handleLogout} className={rowClass(false, expanded)} title={expanded ? undefined : 'Logout'}>
          <RailRow icon={LogOut} label="Logout" expanded={expanded} />
        </button>
      </div>

      <SendFeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </>
  );
}

/** The collapsible rail, from the `sm` breakpoint up, floating inset from the window's edges. */
export function AppSidebar() {
  const { sidebarOpen, toggleSidebar } = useUIStore();
  return (
    <aside
      className={cn(
        'my-2.5 ml-2.5 hidden h-[calc(100dvh-20px)] shrink-0 flex-col gap-0.5 overflow-hidden rounded-sidebar px-3 pb-3.5 transition-[width] duration-200 sm:flex',
        RAIL,
        sidebarOpen ? 'w-59' : 'w-15 px-2',
      )}
    >
      <RailContent expanded={sidebarOpen} onToggle={toggleSidebar} />
    </aside>
  );
}

/** Below `sm`: a menu button that opens the same navigation as a drawer. */
export function MobileNav() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="-ml-2 inline-flex size-9 shrink-0 items-center justify-center rounded-md text-text-body hover:bg-subtle sm:hidden"
        onClick={() => setOpen(true)}
        aria-label="Open menu"
      >
        <Menu className="size-5" />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className={cn('flex w-64 flex-col gap-0.5 border-0 px-3 pb-3.5 sm:hidden', RAIL)}>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <RailContent expanded phone onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}
