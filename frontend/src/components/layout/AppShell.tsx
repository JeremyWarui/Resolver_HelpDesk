import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronLeft, Monitor, Search, X } from 'lucide-react';
import { AppSidebar, MobileNav } from './AppSidebar';
import { PageHeader } from './PageHeader';
import { TopProgress } from './TopProgress';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { useUIStore } from '@/stores/uiStore';
import { useRole } from '@/lib/auth/permissions';
import { useNotifications } from '@/hooks/useNotifications';
import { DESK_ROLES, ROLE_BASE } from '@/constants/roles';
import { ROLE_NAV, sectionFromPath, sectionHref, sectionTitle, sidebarSection } from '@/constants/roleNav';
import { PAGE_SEARCH_ID } from '@/constants/ticketColumns';
import type { UserRole } from '@/types';
import { initials } from '@/utils/identity';

/** The frame of every signed-in page: the sidebar, the top bar, the page header and the page. */
export function AppShell({ title, subtitle, actions, children }: { title?: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const role = useRole() ?? 'user';
  const user = useAuthStore((s) => s.user);
  const { pathname } = useLocation();
  // The URL's base names the sections on screen: anyone signed in may open the requester's.
  const shown = (Object.keys(ROLE_BASE) as UserRole[]).find((r) => pathname === ROLE_BASE[r] || pathname.startsWith(`${ROLE_BASE[r]}/`));
  const [scrolled, setScrolled] = useState(false);
  const section = shown ? sectionFromPath(ROLE_NAV[shown], pathname) : null;
  const crumb = shown && section ? sectionTitle(ROLE_NAV[shown], section) : 'My Profile';
  const parent = shown && section ? sidebarSection(ROLE_NAV[shown], section) : null;
  const back = shown && parent && parent !== section ? backTo(shown, parent) : null;

  const main = useRef<HTMLElement>(null);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [pathname]);

  // Ctrl K (or ⌘K) goes to the page's search box, whichever it has.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById(PAGE_SEARCH_ID)?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex h-dvh bg-sheet">
      <TopProgress />
      <AppSidebar />
      <div className="relative min-w-0 flex-1">
        <TopBar crumb={crumb} name={user?.full_name ?? ''} search={section === 'dashboard'} misty={scrolled} />
        <main ref={main} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)} className="@container/page h-full scroll-pt-17 overflow-y-auto pt-14.25">
          {DESK_ROLES.includes(role) && !['myRequests', 'submitTicket'].includes(section ?? '') && user && <DeskNotice userId={user.id} />}
          <PageHeader title={title ?? crumb} subtitle={subtitle} actions={actions} back={back} />
          {children}
        </main>
      </div>
    </div>
  );
}

/** The way back to `parent`. A phone, whose menu leaves out a desktop-only section, goes back to the role's first one instead. */
function backTo(role: UserRole, parent: string) {
  const nav = ROLE_NAV[role];
  const onPhone = nav.items.find((i) => i.id === parent)?.desktopOnly ? nav.items[0].id : parent;
  return (
    <>
      <span className="contents max-sm:hidden"><BackLink to={sectionHref(role, parent)} label={sectionTitle(nav, parent)} /></span>
      <span className="contents sm:hidden"><BackLink to={sectionHref(role, onPhone)} label={sectionTitle(nav, onPhone)} /></span>
    </>
  );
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

/** Lies over the top of the page, which scrolls under it: white at the top of the page, frosted once something is beneath. */
function TopBar({ crumb, name, search, misty }: { crumb: string; name: string; search: boolean; misty: boolean }) {
  const role = useRole() ?? 'user';
  const { unreadCount } = useNotifications();
  return (
    <header data-misty={misty || undefined}
      className={cn('group/bar absolute inset-x-0 top-0 z-30 flex h-14.25 items-center gap-3.5 border-b px-5 transition-[background-color,box-shadow] duration-200 max-sm:gap-1.5 max-sm:px-2.5',
        misty ? 'border-mist-border bg-mist shadow-mist backdrop-blur-[14px] backdrop-saturate-150 [@media(prefers-reduced-transparency:reduce)]:bg-card' : 'border-card-border bg-card')}>
      <MobileNav />
      <span className="truncate text-sm text-text-muted">
        <span className="max-sm:hidden">Resolver / </span><span className="font-semibold text-text">{crumb}</span>
      </span>
      {search && <TicketSearch />}
      <span className="flex-1" />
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
          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-pill-resolved-bg text-ui font-bold text-action">{initials(name)}</span>
        </span>
      )}
    </header>
  );
}

/** The dashboard's search, which opens the role's ticket table on what was typed. */
function TicketSearch() {
  const role = useRole() ?? 'user';
  const navigate = useNavigate();
  const [text, setText] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    navigate(sectionHref(role, ROLE_NAV[role].search) + (q ? `?search=${encodeURIComponent(q)}` : ''));
  };

  return (
    <form role="search" onSubmit={submit} className="relative hidden w-97.5 min-w-0 shrink md:block">
      <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-text-muted" aria-hidden />
      <input
        id={PAGE_SEARCH_ID}
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Search"
        placeholder="Search jobs and job cards"
        className="h-9 w-full rounded-full border border-transparent bg-sheet pl-9 pr-16 text-sm text-text group-data-misty/bar:bg-mist-field outline-none placeholder:text-text-muted focus:border-ring focus:ring-3 focus:ring-ring/50"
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
