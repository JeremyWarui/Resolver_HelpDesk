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
import { ROLE_NAV, cardHref, sectionFromPath, sectionHref } from '@/constants/roleNav';
import { EVERY_CAMPUS_ROLES, ROLE_BASE } from '@/constants/roles';
import Dashboard from '@/features/shared/Dashboard';
import UsersPage, { UsersLine } from '@/features/admin/UsersPage';
import CataloguePage, { CatalogueActions, CatalogueLine } from '@/features/admin/Catalogue/CataloguePage';
import { SetupAdd } from '@/components/shared/data/SetupPage';
import ReportsPage, { ReportsActions, ReportsLine } from '@/features/shared/ReportsPage';
import SectionRatingsPage, { SectionRatingsLine } from '@/features/shared/SectionRatingsPage';
import TechnicianReportsPage, { TechnicianReportsActions, TechnicianReportsLine } from '@/features/technician/TechnicianReportsPage';
import { MyJobsLine } from '@/features/technician/MyJobsLine';
import UserDashboard from '@/features/user/UserDashboard';
import NotificationsPage from '@/features/shared/NotificationsPage';
import JobCardView from '@/features/shared/JobCardView';
import type { UserRole } from '@/types';
import { withParam } from '@/utils/address';

const RoleTicketsPage = lazyPage(() => import('@/features/shared/RoleTicketsPage'));
const TechniciansPage = lazyPage(() => import('@/features/shared/Technicians/TechniciansPage'));
const FacilitiesPage = lazyPage(() => import('@/features/shared/Facilities/FacilitiesPage'));
const CampusesPage = lazyPage(() => import('@/features/admin/CampusesPage'));
const SLARulesPage = lazyPage(() => import('@/features/admin/SLARulesPage'));
const SystemFeedbackPage = lazyPage(() => import('@/features/admin/SystemFeedbackPage'));
const RatingsPage = lazyPage(() => import('@/features/shared/RatingsPage'));
/** Fetched once the signed-in page is idle, so opening a menu item never waits on its code. */
const PAGES = [RoleTicketsPage, TechniciansPage, FacilitiesPage, CampusesPage, SLARulesPage, SystemFeedbackPage, RatingsPage];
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

/** The dashboard of the admin, the manager, the HOD and the HOS, saying what it covers. */
const dashboardPage = (covers: string): OwnHeader => ({ page: <Dashboard />, subtitle: `${covers} · last seven days against the seven before, up to the same time` });

/** The Reports page of the admin, manager, HOD and HOS, its period and downloads in the header. */
const reportsPage = (covers: string): OwnHeader => ({ page: <ReportsPage />, subtitle: <ReportsLine where={covers} />, actions: <ReportsActions /> });

/** Ratings by section and campus, the administration's: under the admin's and the manager's Ratings item. */
const sectionRatings = (): OwnHeader => ({ page: <SectionRatingsPage />, title: 'Ratings by section', subtitle: <SectionRatingsLine /> });

/** Every message the account has had. */
const notificationsPage = ({ onTicketSelect, onCardOpen }: SectionCtx) => (
  <NotificationsPage onTicketSelect={onTicketSelect} onCardOpen={onCardOpen} />
);

/** What the account raised itself, by job card. */
function myRequests({ onTicketSelect, onNavigate, onCardOpen }: SectionCtx): OwnHeader {
  const raise = () => onNavigate('submitTicket');
  return {
    page: (
      <div className="px-5 py-4">
        <DataTable view="myTickets" onOpen={(t) => onTicketSelect(t.id)} onCard={onCardOpen}
          empty={{ title: 'No requests yet', body: 'When you report something, you can follow every job here.', action: <NewRequestButton onClick={raise} /> }} />
      </div>
    ),
    subtitle: 'Every request you have raised, latest update first',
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
  admin: (ctx) => ({
    dashboard: dashboardPage('Every campus'),
    tickets: { page: <RoleTicketsPage onTicketSelect={ctx.onTicketSelect} />, subtitle: ctx.scope },
    reports: reportsPage(ctx.where),
    technicians: { page: <TechniciansPage />, actions: <SetupAdd label="Add technician" /> },
    facilities: { page: <FacilitiesPage />, actions: <SetupAdd label="Add facility" /> },
    campuses: { page: <CampusesPage />, actions: <SetupAdd label="Add campus" /> },
    feedback: sectionRatings(),
    inventory: { page: <CataloguePage />, subtitle: <CatalogueLine />, actions: <CatalogueActions /> },
    users: { page: <UsersPage />, subtitle: <UsersLine />, actions: <SetupAdd label="Add user" /> },
    'sla-rules': { page: <SLARulesPage />, subtitle: 'How fast each priority must be assigned and resolved' },
    'system-feedback': { page: <SystemFeedbackPage />, subtitle: 'What people say about Resolver itself' },
    notifications: notificationsPage(ctx),
    myRequests: myRequests(ctx),
    card: cardPage(ctx, 'My Requests'),
  }),
  // Every campus, read only.
  manager: (ctx) => ({
    dashboard: dashboardPage(ctx.where),
    tickets: { page: <RoleTicketsPage view="campusTickets" onTicketSelect={ctx.onTicketSelect} />, subtitle: ctx.scope },
    reports: reportsPage(ctx.where),
    technicians: <TechniciansPage manage={false} />,
    facilities: <FacilitiesPage manage={false} />,
    campuses: <CampusesPage manage={false} />,
    feedback: sectionRatings(),
    notifications: notificationsPage(ctx),
    myRequests: myRequests(ctx),
    card: cardPage(ctx, 'My Requests'),
  }),
  hos: (ctx) => supervisor(ctx),
  hod: (ctx) => supervisor(ctx),
  technician: (ctx) => ({
    dashboard: {
      page: (
        <div className="px-3 py-2.5 sm:px-5 sm:py-4">
          <DataTable view="myJobs" params={{ assigned_to: ctx.userId }} enabled={!!ctx.userId}
            onOpen={(t) => ctx.onTicketSelect(t.id)} actions={{ onUpdate: (t, action) => ctx.onTicketSelect(t.id, action) }}
            empty={{ title: 'No active jobs', body: 'Jobs assigned to you show up here. Available lists the ones free to claim.' }} />
        </div>
      ),
      subtitle: <MyJobsLine />,
    },
    section: {
      page: (
        <div className="px-5 py-4">
          <DataTable view="section" onOpen={(t) => ctx.onTicketSelect(t.id)}
            empty={{ title: 'Nothing in your section', body: 'Jobs in your section at your campus show up here, whoever has them.' }} />
        </div>
      ),
      subtitle: 'Everything in your section at your campus, whoever has it',
    },
    reports: { page: <TechnicianReportsPage />, subtitle: <TechnicianReportsLine />, actions: <TechnicianReportsActions /> },
    feedback: { page: <RatingsPage />, subtitle: 'What requesters said about your work · last 30 days' },
    notifications: notificationsPage(ctx),
    myRequests: myRequests(ctx),
    card: cardPage(ctx, 'My Requests'),
    ...(import.meta.env.DEV
      ? { states: { page: <StatesPage />, title: 'Empty, loading and error states', subtitle: 'One look across the app' } }
      : {}),
  }),
  user: (ctx) => ({
    dashboard: {
      page: <UserDashboard onNavigate={ctx.onNavigate} onTicketSelect={ctx.onTicketSelect} onCardOpen={ctx.onCardOpen} />,
      title: `Hello, ${ctx.firstName}`,
      subtitle: 'What needs fixing today?',
      actions: <NewRequestButton onClick={() => ctx.onNavigate('submitTicket')} />,
    },
    userTickets: myRequests(ctx),
    card: cardPage(ctx, 'My Tickets'),
    notifications: notificationsPage(ctx),
  }),
};

/** The HOS and the HOD have the same sections. The server decides what each one covers. */
function supervisor(ctx: SectionCtx): Record<string, Section> {
  return {
    dashboard: dashboardPage(ctx.where),
    tickets: { page: <RoleTicketsPage onTicketSelect={ctx.onTicketSelect} />, subtitle: ctx.scope },
    technicians: <TechniciansPage manage={false} />,
    facilities: <FacilitiesPage manage={false} />,
    reports: reportsPage(ctx.where),
    feedback: { page: <RatingsPage />, subtitle: `${ctx.where} · last 90 days` },
    notifications: notificationsPage(ctx),
    myRequests: myRequests(ctx),
    card: cardPage(ctx, 'My Requests'),
    ...(import.meta.env.DEV
      ? { bulkResult: { page: <BulkResultPage />, subtitle: 'Nairobi campus · Plumbing' } }
      : {}),
  };
}

/**
 * A role's workspace: the page its address names, plus the job panel and the request sheet.
 * The open job is `?job=<id>`, so Back closes it. `/<base>/jobs/<id>` is the link people share.
 */
export function RoleSections({ role }: { role: UserRole }) {
  const nav = ROLE_NAV[role];
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const userId = user?.id;
  // "Nairobi campus · every trade" for a campus role, "Every campus · every trade" above it.
  const where = EVERY_CAMPUS_ROLES.includes(role) || !user?.home_campus_name ? 'Every campus' : `${user.home_campus_name} campus`;
  const scope = `${where} · every section`;
  const [params, setParams] = useSearchParams();
  const openJob = Number(params.get('job')) || null;
  const [initialAction, setInitialAction] = useState<UpdateAction | undefined>(undefined);
  const selectJob = (id: number | null, action?: UpdateAction) => {
    setInitialAction(action);
    setParams(withParam('job', id == null ? null : String(id)));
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

  const onCardOpen = (no: string) => navigate(cardHref(role, no));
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
