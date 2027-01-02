import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppShell } from '@/components/layout/AppShell';
import { DataTable } from '@/components/shared/data/DataTable';
import { SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { NewRequestButton } from '@/components/shared/request/NewRequestButton';
import { PasteListButton } from '@/components/shared/request/PasteList';
import { TicketPopup } from '@/components/shared/ticket/TicketPopup';
import { ROLE_NAV, cardHref, sectionFromPath, sectionHref } from '@/constants/roleNav';
import { EVERY_CAMPUS_ROLES, ROLE_BASE } from '@/constants/roles';
import type { TicketView } from '@/constants/ticketColumns';
import { CatalogueLine } from '@/features/admin/CataloguePage';
import { UsersLine } from '@/features/admin/UsersPage';
import Dashboard from '@/features/shared/Dashboard';
import JobCardView from '@/features/shared/JobCardView';
import { NewTicketPage } from '@/features/shared/NewTicketPage';
import NotificationsPage, { NotificationsLine } from '@/features/shared/NotificationsPage';
import { FacilitiesLine } from '@/features/shared/registers/FacilitiesPage';
import { ReportControls, ReportLine } from '@/features/shared/reports/ReportHeader';
import MyJobs, { MyJobsLine, useTechnicianPost } from '@/features/technician/MyJobs';
import UserDashboard, { UnfixedLine } from '@/features/user/UserDashboard';
import { useIsPhone } from '@/hooks/useIsPhone';
import { lazyPage } from '@/lib/lazyPage';
import { useAuthStore } from '@/stores/authStore';
import type { UserRole } from '@/types';
import { withParam } from '@/utils/address';

const UsersPage = lazyPage(() => import('@/features/admin/UsersPage'));
const CataloguePage = lazyPage(() => import('@/features/admin/CataloguePage'));
const SLARulesPage = lazyPage(() => import('@/features/admin/SLARulesPage'));
const SystemFeedbackPage = lazyPage(() => import('@/features/admin/SystemFeedbackPage'));
const TechniciansPage = lazyPage(() => import('@/features/shared/registers/TechniciansPage'));
const FacilitiesPage = lazyPage(() => import('@/features/shared/registers/FacilitiesPage'));
const CampusesPage = lazyPage(() => import('@/features/shared/registers/CampusesPage'));
const ReportsPage = lazyPage(() => import('@/features/shared/reports/ReportsPage'));
const OwnReportPage = lazyPage(() => import('@/features/shared/reports/OwnReportPage'));
const RatingsPage = lazyPage(() => import('@/features/shared/RatingsPage'));
/** Fetched once the signed-in page is idle, so opening a menu item never waits on its code. */
const PAGES = [UsersPage, CataloguePage, SLARulesPage, SystemFeedbackPage, TechniciansPage, FacilitiesPage, CampusesPage, ReportsPage, OwnReportPage, RatingsPage];

interface SectionCtx {
  /** Opens a ticket over the page; `list` is the ids it was opened among, to step through. */
  onOpen: (id: number, list?: number[]) => void;
  /** Opens one of the account's job cards. */
  onCardOpen: (cardNo: string) => void;
  /** Moves to another of this role's sections, by nav id, with what its address says after the `?`. */
  onNavigate: (sectionId: string, query?: Record<string, string>) => void;
  /** What the address says after the `?`. */
  params: URLSearchParams;
  /** "Nairobi campus", or "Every campus" above one. */
  where: string;
  phone: boolean;
  /** The job card the address names, under `cards/`. */
  cardNo: string;
  /** What the account is called to its face. */
  firstName: string;
}

/** A page, and what its header says: a line under the title, a button, or a title other than the section's name. */
interface Section { page: ReactNode; title?: string; subtitle?: ReactNode; actions?: ReactNode }

const dashboard = ({ where }: SectionCtx): Section => ({ page: <Dashboard />, subtitle: `${where}, the last seven days` });

const reports = ({ where }: SectionCtx): Section => ({ page: <ReportsPage />, subtitle: <ReportLine where={where} />, actions: <ReportControls /> });

const technicians = ({ where }: SectionCtx): Section => ({ page: <TechniciansPage />, subtitle: `${where}, every section` });

const facilities = (): Section => ({ page: <FacilitiesPage />, subtitle: <FacilitiesLine /> });

const campuses = (): Section => ({ page: <CampusesPage />, subtitle: 'Who runs each one, and how it is doing' });

const notifications = ({ onOpen, onCardOpen }: SectionCtx): Section => ({ page: <NotificationsPage onOpen={onOpen} onCardOpen={onCardOpen} />, subtitle: <NotificationsLine /> });

/** The tickets a role oversees: the admin's, the HOD's and the HOS's to run, the manager's to read. */
const tickets = ({ onOpen, where }: SectionCtx, view: TicketView, { opens = true } = {}): Section => ({
  page: <DataTable view={view} onOpen={opens ? (t, list) => onOpen(t.id, list) : undefined} empty="No tickets yet." />,
  subtitle: `${where}, every section`,
});

/** What the account raised itself. */
const myRequests = ({ onOpen, onNavigate }: SectionCtx): Section => ({
  page: <DataTable view="myTickets" action={<NewRequestButton onClick={() => onNavigate('submitTicket')} />} onOpen={(t, list) => onOpen(t.id, list)} empty="You have not reported anything yet." />,
  subtitle: 'Every request you have raised, newest first',
});

/** The form that raises tickets, on a section when the address names one, or adding to a card already sent. */
function newTicket({ params, onNavigate, onCardOpen }: SectionCtx, list: string): Section {
  const card = params.get('card') ?? undefined;
  const section = params.get('section') ?? undefined;
  return {
    page: <NewTicketPage key={`${card}/${section}`} cardNo={card} tradeCode={section} onLeave={() => (card ? onCardOpen(card) : onNavigate(list))} />,
    title: card ? `Add to ${card}` : 'New Ticket',
    subtitle: 'One row for each problem. Add as many as you need.',
    actions: <PasteListButton />,
  };
}

/** One job card the account sent. */
const jobCard = ({ cardNo, onOpen, onNavigate }: SectionCtx): Section => ({
  page: <JobCardView cardNo={cardNo} onOpen={onOpen} />,
  title: cardNo,
  subtitle: 'Job card',
  actions: <Button variant="outline" onClick={() => onNavigate('submitTicket', { card: cardNo })}><Plus />Add jobs</Button>,
});

/** What every member of staff has besides their own work: their messages, and the tickets they raise. */
const ownSections = (ctx: SectionCtx) => ({
  notifications: notifications(ctx),
  myRequests: myRequests(ctx),
  submitTicket: newTicket(ctx, 'myRequests'),
  card: jobCard(ctx),
});

/** The HOS and the HOD have the same sections. The server decides what each one covers. */
const supervisor = (ctx: SectionCtx): Record<string, Section> => ({
  dashboard: dashboard(ctx),
  tickets: tickets(ctx, 'tickets'),
  technicians: technicians(ctx),
  facilities: facilities(),
  reports: reports(ctx),
  feedback: { page: <RatingsPage onOpen={ctx.onOpen} />, subtitle: `${ctx.where}, last 30 days` },
  ...ownSections(ctx),
});

/** What each role's sections render, keyed by the ids in `ROLE_NAV`. `scripts/check-nav.mjs` holds the two together. */
const SECTIONS: Record<UserRole, (ctx: SectionCtx) => Record<string, Section>> = {
  admin: (ctx) => ({
    dashboard: { ...dashboard(ctx), actions: <AddUser /> },
    tickets: tickets(ctx, 'campusTickets'),
    reports: reports(ctx),
    technicians: technicians(ctx),
    facilities: facilities(),
    campuses: campuses(),
    feedback: { page: <RatingsPage onOpen={ctx.onOpen} />, subtitle: `${ctx.where}, last 30 days` },
    inventory: { page: <CataloguePage />, subtitle: <CatalogueLine /> },
    users: { page: <UsersPage />, subtitle: <UsersLine /> },
    'sla-rules': { page: <SLARulesPage />, subtitle: 'How fast each priority must be assigned and resolved' },
    'system-feedback': { page: <SystemFeedbackPage />, subtitle: 'What people say about Resolver itself' },
    ...ownSections(ctx),
  }),
  // Every campus, read only.
  manager: (ctx) => ({
    dashboard: dashboard(ctx),
    tickets: tickets(ctx, 'campusTickets', { opens: false }),
    reports: reports(ctx),
    technicians: technicians(ctx),
    facilities: facilities(),
    campuses: campuses(),
    feedback: { page: <RatingsPage />, subtitle: `${ctx.where}, last 30 days` },
    ...ownSections(ctx),
  }),
  hos: supervisor,
  hod: supervisor,
  technician: (ctx) => ({
    dashboard: { page: <MyJobs onOpen={ctx.onOpen} />, subtitle: <MyJobsLine /> },
    section: { page: <DataTable view="section" onOpen={(t, list) => ctx.onOpen(t.id, list)} empty="Nothing in your section yet." />, subtitle: <><Post />, whoever has it</> },
    reports: { page: <OwnReportPage />, subtitle: <ReportLine where={<Post />} />, actions: <ReportControls /> },
    feedback: { page: <RatingsPage onOpen={ctx.onOpen} />, subtitle: 'What people said about your work, last 30 days' },
    ...ownSections(ctx),
  }),
  user: (ctx) => ({
    dashboard: {
      page: <UserDashboard onOpen={ctx.onOpen} onCardOpen={ctx.onCardOpen} />,
      title: `Hello, ${ctx.firstName}`,
      subtitle: <UnfixedLine />,
      actions: <NewRequestButton onClick={() => ctx.onNavigate('submitTicket')} />,
    },
    userTickets: myRequests(ctx),
    // A phone's menu leaves My Tickets out; its home page follows every request.
    submitTicket: newTicket(ctx, ctx.phone ? 'dashboard' : 'userTickets'),
    card: jobCard(ctx),
    notifications: notifications(ctx),
  }),
};

const Post = () => <>{useTechnicianPost().post}</>;

/** The admin dashboard's button. The panel it opens is the dashboard's, as `?open=new`. */
function AddUser() {
  const [, setParams] = useSearchParams();
  return <Button onClick={() => setParams(withParam('open', 'new'))}><Plus />Add user</Button>;
}

/**
 * A role's workspace: the page its address names, and the ticket open over it.
 * The open ticket is `?job=<id>`, so Back closes it. `/<base>/jobs/<id>` is the link people share.
 */
export function RoleSections({ role }: { role: UserRole }) {
  const nav = ROLE_NAV[role];
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const [params, setParams] = useSearchParams();
  const phone = useIsPhone();
  const [list, setList] = useState<number[]>([]);
  const ticketId = Number(params.get('job')) || null;
  const onOpen = (id: number, among: number[] = []) => { setList(among); setParams(withParam('job', String(id))); };

  const where = EVERY_CAMPUS_ROLES.includes(role) || !user?.home_campus_name ? 'Every campus' : `${user.home_campus_name} campus`;
  const linked = location.pathname.startsWith(`${ROLE_BASE[role]}/jobs/`) ? location.pathname.split('/')[3]?.match(/^\d+$/)?.[0] : undefined;
  const active = sectionFromPath(nav, location.pathname);
  const cardNo = active === 'card' ? decodeURIComponent(location.pathname.split('/')[3] ?? '') : '';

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
    if (linked) navigate(sectionHref(role, nav.items[0].id, { job: linked }), { replace: true });
  }, [linked, role, nav, navigate]);

  const sections = SECTIONS[role]({
    onOpen, params, where, phone, cardNo, firstName: user?.first_name || 'there',
    onNavigate: (id, query) => navigate(sectionHref(role, id, query)),
    onCardOpen: (no) => navigate(cardHref(role, no)),
  });
  const { page, ...header } = sections[active] ?? sections[nav.items[0].id];

  return (
    <AppShell {...header}>
      <Suspense fallback={<SkeletonRows label="Loading…" />}>{page}</Suspense>
      {ticketId != null && (
        <TicketPopup ticketId={ticketId} list={list} onOpen={(id) => onOpen(id, list)} onClose={() => setParams(withParam('job', null))} />
      )}
    </AppShell>
  );
}
