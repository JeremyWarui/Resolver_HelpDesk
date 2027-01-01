import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronLeft, Monitor, Search, X } from 'lucide-react';
import { AppSidebar, MobileNav } from './AppSidebar';
import { PageHeader } from './PageHeader';
import { TopProgress } from './TopProgress';
import { cn } from '@/lib/utils';
import { AVATAR } from '@/constants/colors';
import { Initials } from '@/components/shared/data/Initials';
import { useAuthStore } from '@/stores/authStore';
import { useUIStore } from '@/stores/uiStore';
import { useRole } from '@/lib/auth/permissions';
import { useNotifications } from '@/hooks/useNotifications';
import { DESK_ROLES, ROLE_BASE } from '@/constants/roles';
import { ROLE_NAV, sectionFromPath, sectionHref, sectionTitle, sidebarSection } from '@/constants/roleNav';
import { TICKET_SEARCH_ID } from '@/constants/ticketColumns';
import type { UserRole } from '@/types';

/** The frame of every signed-in page: the sidebar, the top bar, the page header and the page. */
export function AppShell({ title, subtitle, actions, children }: { title?: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const role = useRole() ?? 'user';
  const user = useAuthStore((s) => s.user);
  const { pathname } = useLocation();
  // The URL's base names the sections on screen: anyone signed in may open the requester's.
  const shown = (Object.keys(ROLE_BASE) as UserRole[]).find((r) => pathname === ROLE_BASE[r] || pathname.startsWith(`${ROLE_BASE[r]}/`));
  const section = shown ? sectionFromPath(ROLE_NAV[shown], pathname) : null;
  const crumb = shown && section ? sectionTitle(ROLE_NAV[shown], section) : 'My Profile';
  const parent = shown && section ? sidebarSection(ROLE_NAV[shown], section) : null;
  const back = shown && parent && parent !== section ? backTo(shown, parent) : null;

  return (
    <div className="flex h-dvh bg-sheet">
      <TopProgress />
      <AppSidebar />
      <div className="group/page flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar crumb={crumb} title={title ?? crumb} name={user?.full_name ?? ''} back={back?.phone ?? null} />
        {DESK_ROLES.includes(role) && !['myRequests', 'submitTicket'].includes(section ?? '') && user && <DeskNotice userId={user.id} />}
        <PageHeader title={title ?? crumb} subtitle={subtitle} actions={actions} back={back?.computer} />
        <main className="min-w-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

/** The way back to `parent`. A phone, whose menu leaves out a desktop-only section, goes back to the role's first one instead. */
function backTo(role: UserRole, parent: string) {
  const nav = ROLE_NAV[role];
  const onPhone = nav.items.find((i) => i.id === parent)?.desktopOnly ? nav.items[0].id : parent;
  return {
    computer: <BackLink to={sectionHref(role, parent)} label={sectionTitle(nav, parent)} />,
    phone: <BackLink to={sectionHref(role, onPhone)} label={sectionTitle(nav, onPhone)} />,
  };
}

/** The way back to the section a page was reached from. */
function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} aria-label={`Back to ${label}`}
      className="-ml-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-text-body hover:bg-card">
      <ChevronLeft className="size-5" />
    </Link>
  );
}

/** The crumb on a computer; on a phone, where the page header is hidden, the page's title and the way back. */
function TopBar({ crumb, title, name, back }: { crumb: string; title: string; name: string; back: ReactNode }) {
  const role = useRole() ?? 'user';
  const { unreadCount } = useNotifications();
  return (
    <header className="flex h-13 shrink-0 items-center gap-3 border-b border-card-border bg-card px-4 sm:h-14.25 sm:gap-4 sm:px-5">
      <MobileNav />
      <span className="truncate text-sm text-text-muted max-sm:hidden">
        Resolver<span className="mx-1.5 text-text-faint">/</span>
        <span className="font-semibold text-text">{crumb}</span>
      </span>
      {back && <span className="contents sm:hidden">{back}</span>}
      <span className="flex-1 truncate text-phone-title font-extrabold text-text sm:hidden">{title}</span>
      <TicketSearch />
      <span className="flex-1 max-sm:hidden" />
      <Link
        to={sectionHref(role, 'notifications')}
        className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-full text-text-body hover:bg-subtle"
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
      >
        <Bell className="size-5" />
        {unreadCount > 0 && <span aria-hidden className="absolute right-2.25 top-2 size-2 rounded-full border-2 border-card bg-tone-red" />}
      </Link>
      {name && (
        <span className="inline-flex shrink-0 items-center gap-3 max-sm:hidden">
          <span data-testid="signed-in-as" className="max-w-48 truncate text-ui text-text-muted">{name}</span>
          <Initials name={name} className={cn('size-9 text-ui font-bold', AVATAR.you)} />
        </span>
      )}
    </header>
  );
}

/** Opens the role's ticket table searched, from any page without one: a ticket table has its own box. Ctrl K (or ⌘K) goes to whichever is there. */
function TicketSearch() {
  const role = useRole() ?? 'user';
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        (document.getElementById(TICKET_SEARCH_ID) ?? input.current)?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    navigate(sectionHref(role, ROLE_NAV[role].search) + (q ? `?search=${encodeURIComponent(q)}` : ''));
  };

  return (
    <form role="search" onSubmit={submit} className="relative ml-3 hidden flex-[0_1_420px] md:block md:group-has-[#tickets-panel]/page:hidden">
      <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-text-muted" aria-hidden />
      <input
        ref={input}
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Search"
        placeholder="Search jobs and job cards"
        className="h-9 w-full rounded-full border border-card-border bg-sheet pl-9 pr-16 text-ui text-text outline-none placeholder:text-text-muted focus:border-ring focus:ring-3 focus:ring-ring/50"
      />
      <kbd className="pointer-events-none absolute right-2.5 top-2 rounded-md border border-chip-border bg-page px-1.5 py-px font-sans text-micro font-semibold text-text-muted">Ctrl K</kbd>
    </form>
  );
}

/** A desk role on a phone: the pages open, but are laid out for a computer. Dismissed per account. */
function DeskNotice({ userId }: { userId: number }) {
  const { phoneNoticeDismissedBy, dismissPhoneNotice } = useUIStore();
  if (phoneNoticeDismissedBy.includes(userId)) return null;
  return (
    <div role="note" className="flex items-start gap-2 border-b border-divider bg-subtle px-3 py-2 text-xs text-text-muted sm:hidden">
      <Monitor className="mt-px size-4 shrink-0" aria-hidden />
      <p className="flex-1">These pages are laid out for a computer. They open here too; wide tables scroll sideways.</p>
      <button type="button" onClick={() => dismissPhoneNotice(userId)} className="shrink-0 rounded p-0.5 hover:text-text" aria-label="Dismiss">
        <X className="size-4" />
      </button>
    </div>
  );
}
