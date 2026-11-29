import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { lazyPage } from '@/lib/lazyPage';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { JobPanel } from '@/components/shared/ticket/JobPanel';
import type { UpdateAction } from '@/constants/tickets';
import { NewRequestSheet, type RequestStart } from '@/components/shared/request/NewRequestSheet';
import { NewRequestButton } from '@/components/shared/request/NewRequestButton';
import { useAuthStore } from '@/stores/authStore';
import { DataTable } from '@/components/shared/data/DataTable';
import { ROLE_NAV, sectionFromPath, sectionHref } from '@/constants/roleNav';
import { EVERY_CAMPUS_ROLES, ROLE_BASE } from '@/constants/roles';
import Dashboard from '@/features/shared/Dashboard';
import UsersPage, { UsersLine } from '@/features/admin/UsersPage';
import CataloguePage, { CatalogueLine } from '@/features/admin/Catalogue/CataloguePage';
import { SetupAdd } from '@/components/shared/data/SetupPage';
import ReportsPage, { ReportsActions, ReportsLine } from '@/features/shared/ReportsPage';
import SectionRatingsPage, { SectionRatingsLine } from '@/features/shared/SectionRatingsPage';
import TechnicianReportsPage, { TechnicianReportsActions, TechnicianReportsLine } from '@/features/technician/TechnicianReportsPage';
import { MyJobsLine } from '@/features/technician/MyJobsLine';
import UserDashboard from '@/features/user/UserDashboard';
import MyTicketsPage from '@/features/user/MyTicketsPage';
import NotificationsPage from '@/features/shared/NotificationsPage';
import JobCardView from '@/features/shared/JobCardView';
import type { UserRole } from '@/types';

const RoleTicketsPage = lazyPage(() => import('@/features/shared/RoleTicketsPage'));
const TechniciansPage = lazyPage(() => import('@/features/shared/Technicians/TechniciansPage'));
const FacilitiesPage = lazyPage(() => import('@/features/shared/Facilities/FacilitiesPage'));
const CampusesPage = lazyPage(() => import('@/features/admin/CampusesPage'));
const SLARulesPage = lazyPage(() => import('@/features/admin/SLARulesPage'));
const SystemFeedbackPage = lazyPage(() => import('@/features/admin/SystemFeedbackPage'));
const PendingWorkView = lazyPage(() => import('@/features/shared/PendingWorkView'));
const EscalatedWorkView = lazyPage(() => import('@/features/shared/EscalatedWorkView'));
const RatingsPage = lazyPage(() => import('@/features/shared/RatingsPage'));
/** Fetched once the signed-in page is idle, so opening a menu item never waits on its code. */
const PAGES = [RoleTicketsPage, TechniciansPage, FacilitiesPage, CampusesPage, SLARulesPage, SystemFeedbackPage, PendingWorkView, EscalatedWorkView, RatingsPage];
// Development only, so the production build never contains it.
const StatesPage = import.meta.env.DEV ? lazy(() => import('@/app/dev/StatesPage')) : () => null;
const BulkResultPage = import.meta.env.DEV ? lazy(() => import('@/app/dev/BulkResultPage')) : () => null;

interface SectionCtx {
  /** Opens a job in the side panel; `action` opens its Update tab with that chosen. */
  onTicketSelect: (id: number | null, action?: UpdateAction) => void;
  /** What the role's ticket figures and rows cover, for the Tickets page's header. */
  scope: string;
  /** "Nairobi campus", or "Every campus" above one. */
  where: string;
  /** Move to another of this role's sections, by nav id. A section that opens
   *  the request sheet takes where to start it; the shell owns the only sheet. */
  onNavigate: (sectionId: string, start?: RequestStart) => void;
  userId?: number;
  /** The job card the address names, under `cards/`. */
  cardNo: string;
  /** Opens one of the account's job cards. */
  onCardOpen: (cardNo: string) => void;
  /** What the account is called to its face. */
  firstName: string;
}

/** A page with a header of its own: a line under the title, or a title other than its section's name. */
interface OwnHeader { page: ReactNode; title?: string; subtitle?: ReactNode; actions?: ReactNode }

type Section = ReactNode | OwnHeader;

const hasOwnHeader = (s: Section): s is OwnHeader => typeof s === 'object' && s !== null && 'page' in s;

type SupervisorRole = 'hos' | 'hod';

/** The dashboard of the admin, the manager, the HOD and the HOS, saying what it covers. */
const dashboardPage = (covers: string): OwnHeader => ({ page: <Dashboard />, subtitle: `${covers} · last seven days against the seven before` });

/** The Reports page of the admin, manager, HOD and HOS, its period and downloads in the header. */
const reportsPage = (covers: string): OwnHeader => ({ page: <ReportsPage />, subtitle: <ReportsLine where={covers} />, actions: <ReportsActions /> });

/** Ratings by section and campus, the administration's: under the admin's Reports, and the manager's Feedback. */
const sectionRatings = (): OwnHeader => ({ page: <SectionRatingsPage />, title: 'Ratings by section', subtitle: <SectionRatingsLine /> });

/** The Ratings page under a role's Feedback item, saying what it covers. */
const ratings = (covers: string): OwnHeader => ({ page: <RatingsPage />, title: 'Ratings', subtitle: `${covers} · last 90 days` });

/** What the account raised itself, by job card: the requester's My Tickets, and every staff role's My Requests. */
function myRequests({ onTicketSelect, onNavigate, onCardOpen }: SectionCtx): OwnHeader {
  const raise = () => onNavigate('submitTicket');
  return {
    page: <MyTicketsPage onRaise={raise} onTicketSelect={onTicketSelect} onCardOpen={onCardOpen} />,
    subtitle: 'Every request you have raised, newest first',
    actions: <NewRequestButton onClick={raise} />,
  };
}

/** One job card the account sent, under the list it was reached from. */
function cardPage({ cardNo, onTicketSelect, onNavigate }: SectionCtx, under: string): OwnHeader {
  return {
    page: <JobCardView cardNo={cardNo} onTicketSelect={onTicketSelect} onAddJobs={() => onNavigate('submitTicket', { cardNo })} />,
    title: cardNo,
    subtitle: `${under} › Job card`,
  };
}

/** What each role's sections render, keyed by the ids in `ROLE_NAV`. `scripts/check-nav.mjs` holds the two together. */
const SECTIONS: Record<UserRole, (ctx: SectionCtx) => Record<string, Section>> = {
  admin: (ctx) => {
    const { onTicketSelect, scope } = ctx;
    return {
    dashboard: dashboardPage('Every campus'),
    tickets: { page: <RoleTicketsPage onTicketSelect={onTicketSelect} />, subtitle: scope },
    reports: reportsPage(ctx.where),
    sectionRatings: sectionRatings(),
    technicians: { page: <TechniciansPage />, actions: <SetupAdd label="Add technician" /> },
    facilities: { page: <FacilitiesPage />, actions: <SetupAdd label="Add facility" /> },
    campuses: { page: <CampusesPage />, actions: <SetupAdd label="Add campus" /> },
    inventory: { page: <CataloguePage />, subtitle: <CatalogueLine />, actions: <span className="flex gap-2"><SetupAdd label="Add kind of work" kind="trade" quiet /><SetupAdd label="Add issue" /></span> },
    users: { page: <UsersPage />, subtitle: <UsersLine />, actions: <SetupAdd label="Add user" /> },
    'sla-rules': { page: <SLARulesPage />, subtitle: 'How fast each priority must be assigned and resolved' },
    'system-feedback': { page: <SystemFeedbackPage />, subtitle: 'What people say about Resolver itself' },
    notifications: <NotificationsPage onTicketSelect={onTicketSelect} />,
    myRequests: myRequests(ctx),
    card: cardPage(ctx, 'My Requests'),
  };
  },
  // Read-only across every campus. The manager opens no ticket, so only
  // Notifications and My Requests, both about tickets they raised, get `onTicketSelect`.
  manager: (ctx) => {
    const { onTicketSelect, scope } = ctx;
    return {
    dashboard: dashboardPage(ctx.where),
    tickets: { page: <RoleTicketsPage view="campusTickets" />, subtitle: scope },
    reports: reportsPage(ctx.where),
    technicians: <TechniciansPage manage={false} />,
    facilities: <FacilitiesPage manage={false} />,
    campuses: <CampusesPage manage={false} />,
    feedback: sectionRatings(),
    notifications: <NotificationsPage onTicketSelect={onTicketSelect} />,
    myRequests: myRequests(ctx),
    card: cardPage(ctx, 'My Requests'),
  };
  },
  hos: (ctx) => supervisor('hos', ctx),
  hod: (ctx) => supervisor('hod', ctx),
  technician: (ctx) => {
    const { onTicketSelect, userId } = ctx;
    return {
    dashboard: {
      page: (
        <div className="px-3 py-2.5 sm:px-5 sm:py-4">
          <DataTable view="myJobs" params={{ assigned_to: userId }} skip={!userId}
            onOpen={(t) => onTicketSelect(t.id)} actions={{ onUpdate: (t, action) => onTicketSelect(t.id, action) }}
            empty={{ title: 'No active jobs', body: 'Jobs assigned to you show up here. Available lists the ones free to claim.' }} />
        </div>
      ),
      subtitle: <MyJobsLine />,
    },
    section: {
      page: (
        <div className="px-5 py-4">
          <DataTable view="section" onOpen={(t) => onTicketSelect(t.id)}
            empty={{ title: 'Nothing in your trades', body: 'Jobs in your trades at your campus show up here, whoever has them.' }} />
        </div>
      ),
      subtitle: 'Everything in your trades at your campus, whoever has it',
    },
    reports: { page: <TechnicianReportsPage />, subtitle: <TechnicianReportsLine />, actions: <TechnicianReportsActions /> },
    feedback: { page: <RatingsPage />, subtitle: 'What requesters said about your work · this month' },
    notifications: <NotificationsPage onTicketSelect={onTicketSelect} />,
    myRequests: myRequests(ctx),
    card: cardPage(ctx, 'My Requests'),
    ...(import.meta.env.DEV
      ? { states: { page: <StatesPage />, title: 'Empty, loading and error states', subtitle: 'One look across the app' } }
      : {}),
  };
  },
  user: (ctx) => {
    const { onTicketSelect, onNavigate } = ctx;
    return {
    dashboard: {
      page: <UserDashboard onNavigate={onNavigate} onTicketSelect={onTicketSelect} onCardOpen={ctx.onCardOpen} />,
      title: `Hello, ${ctx.firstName}`,
      subtitle: 'What needs fixing today?',
      actions: <NewRequestButton onClick={() => onNavigate('submitTicket')} />,
    },
    userTickets: myRequests(ctx),
    card: cardPage(ctx, 'My Tickets'),
    notifications: <NotificationsPage onTicketSelect={onTicketSelect} />,
  };
  },
};

/** The HOS and the HOD read the same sections; the server scopes each to their own. */
function supervisor(role: SupervisorRole, ctx: SectionCtx): Record<string, Section> {
  const { onTicketSelect, scope } = ctx;
  return {
    dashboard: dashboardPage(ctx.where),
    tickets: { page: <RoleTicketsPage onTicketSelect={onTicketSelect} />, subtitle: scope },
    pending: <PendingWorkView role={role} onTicketSelect={onTicketSelect} />,
    escalated: <EscalatedWorkView role={role} onTicketSelect={onTicketSelect} />,
    technicians: <TechniciansPage manage={false} />,
    facilities: <FacilitiesPage manage={false} />,
    reports: reportsPage(ctx.where),
    feedback: ratings(ctx.where),
    notifications: <NotificationsPage onTicketSelect={onTicketSelect} />,
    myRequests: myRequests(ctx),
    card: cardPage(ctx, 'My Requests'),
    ...(import.meta.env.DEV
      ? { bulkResult: { page: <BulkResultPage />, subtitle: 'Nairobi campus · Plumbing' } }
      : {}),
  };
}

/**
 * A role's workspace: the section its URL names, in the shell, with the two
 * things reachable from anywhere: a job's panel and the request sheet.
 *
 * The open job is `?job=<id>`, so Back closes it. `/<base>/jobs/<id>` is the
 * link to one job, and opens it over the role's first section.
 */
export function RoleSections({ role }: { role: UserRole }) {
  const nav = ROLE_NAV[role];
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const userId = user?.id;
  // "Nairobi campus · every trade" for a campus role, "Every campus · every trade" above it.
  const where = EVERY_CAMPUS_ROLES.includes(role) || !user?.home_campus_name ? 'Every campus' : `${user.home_campus_name} campus`;
  const scope = `${where} · every trade`;
  const [params, setParams] = useSearchParams();
  const openJob = Number(params.get('job')) || null;
  const [initialAction, setInitialAction] = useState<UpdateAction | undefined>(undefined);
  const selectJob = (id: number | null, action?: UpdateAction) => {
    setInitialAction(action);
    setParams((p) => {
      if (id == null) p.delete('job');
      else p.set('job', String(id));
      return p;
    });
  };
  const linked = location.pathname.startsWith(`${ROLE_BASE[role]}/jobs/`)
    ? location.pathname.split('/')[3]?.match(/^\d+$/)?.[0]
    : undefined;

  const active = sectionFromPath(nav, location.pathname);
  // A section that opens the sheet is an address, not a page: /user/new is the sheet.
  const opensSheet = nav.items.find((item) => item.id === active)?.opensSheet ?? false;
  const [sheetOpen, setSheetOpen] = useState(opensSheet);
  const [start, setStart] = useState<RequestStart | undefined>(undefined);
  const cardNo = active === 'card' ? decodeURIComponent(location.pathname.split('/')[3] ?? '') : '';
  const [prevPathname, setPrevPathname] = useState(location.pathname);

  if (prevPathname !== location.pathname) {
    setPrevPathname(location.pathname);
    if (opensSheet) setSheetOpen(true);
  }

  useEffect(() => {
    const preload = () => PAGES.forEach((page) => void page.preload());
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(preload);
      return () => cancelIdleCallback(id);
    }
    const timer = setTimeout(preload, 1000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (linked) navigate(`${sectionHref(role, nav.items[0].id)}?job=${linked}`, { replace: true });
  }, [linked, role, nav, navigate]);

  // The sheet is a dialog, so its address is rewritten away once it has opened.
  useEffect(() => {
    if (opensSheet) navigate(sectionHref(role, nav.items[0].id), { replace: true });
  }, [opensSheet, role, nav, navigate]);

  // Raising a request is open to every role, from anywhere, whether or not its sidebar has a link for it.
  const handleNavigate = (sectionId: string, from?: RequestStart) => {
    if (sectionId === 'submitTicket' || nav.items.find((i) => i.id === sectionId)?.opensSheet) {
      setStart(from);
      setSheetOpen(true);
      return;
    }
    navigate(sectionHref(role, sectionId));
  };

  const onCardOpen = (no: string) => navigate(`${ROLE_BASE[role]}/cards/${encodeURIComponent(no)}`);
  const firstName = user?.first_name || 'there';
  const sections = SECTIONS[role]({ onTicketSelect: selectJob, onNavigate: handleNavigate, userId, scope, where, cardNo, onCardOpen, firstName });
  const section = sections[active] ?? sections[nav.items[0].id];
  const own = hasOwnHeader(section) ? section : null;

  return (
    <AppShell title={own?.title} subtitle={own?.subtitle} actions={own?.actions}>
      <Suspense fallback={<SkeletonRows label="Loading…" />}>{own ? own.page : (section as ReactNode)}</Suspense>

      {openJob != null && (
        <JobPanel ticketId={openJob} initial={initialAction} onOpen={(id) => selectJob(id)} onClose={() => selectJob(null)} />
      )}

      <NewRequestSheet
        open={sheetOpen}
        start={start}
        onOpenChange={(open) => {
          setSheetOpen(open);
          // Cleared on close so the next plain "New Ticket" opens at the start.
          if (!open) setStart(undefined);
        }}
      />
    </AppShell>
  );
}
