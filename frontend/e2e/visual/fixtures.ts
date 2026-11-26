import type { Page } from '@playwright/test';
import type { User } from '../../src/types';
import type { Ticket } from '../../src/types/ticket.types';

// The people and numbers the design kit draws, served in place of the API, so
// a page and its baseline show the same data. The clock starts at NOW, so ages
// such as "12m" read the same on every run, and `still` stops it before a
// screenshot.

const API = 'http://localhost:8001/api/v1';
export const NOW = new Date('2026-11-25T09:00:00+03:00').getTime();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
/** A time on the day the panels are drawn, Nairobi time. */
const at = (hhmm: string) => new Date(`2026-11-25T${hhmm}:00+03:00`).toISOString();

const person = (id: number, first: string, last: string, role: User['role']): User => ({
  id, username: `${first}.${last}`.toLowerCase(), first_name: first, last_name: last, full_name: `${first} ${last}`,
  email: `${first}.${last}@ksg.ac.ke`.toLowerCase(), role,
  primary_campus_id: 1, primary_campus_name: 'Nairobi', home_campus_id: 1, home_campus_name: 'Nairobi',
});

export const ESTHER = person(7, 'Esther', 'Wairimu', 'technician');
export const PETER = person(3, 'Peter', 'Kimani', 'hos');
const KEVIN = person(9, 'Kevin', 'Barasa', 'technician');
const CAROLINE = person(21, 'Caroline', 'Wafula', 'user');
const BRIAN = person(22, 'Brian', 'Ochieng', 'user');

const TRADES = [
  { id: 4, name: 'Plumbing', code: 'PLUMB' }, { id: 5, name: 'Electrical', code: 'ELEC' },
  { id: 1, name: 'Carpentry', code: 'CARP' }, { id: 2, name: 'Masonry', code: 'MAS' }, { id: 3, name: 'Painting', code: 'PAINT' },
];
const PLUMBING = TRADES[0];
const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'].map((name, i) => ({ id: i + 1, name, rank: i + 1 }));
const priority = (name: string) => PRIORITIES.find((p) => p.name === name)!;
const NAIROBI = { id: 1, name: 'Nairobi', code: 'NRB' };

let nextId = 9000;
/** One list row, with the fields a table cell reads. */
function job(no: string, issue: string, facility: string, detail: string, options: Partial<Ticket> & { minutes?: number; by?: User; trade?: typeof PLUMBING; pri?: string } = {}): Ticket {
  const { minutes = 12, by = CAROLINE, trade = PLUMBING, pri = 'Medium', ...rest } = options;
  return {
    id: nextId++, ticket_no: no, job_card_no: no.includes('/') ? no.slice(0, no.indexOf('/')) : null,
    description: issue, status: 'open', priority: priority(pri), trade, service_item: { id: 1, name: issue },
    raised_by: by, requester_campus: NAIROBI, facility, location_detail: detail, assigned_to: null,
    current_level: 'technician', is_breaching: false, created_at: ago(minutes), updated_at: ago(minutes),
    ...rest,
  } as unknown as Ticket;
}

const paged = (results: Ticket[], count = results.length) => ({ count, next: null, previous: null, results });

/** S1: the HOS's unassigned Plumbing, three groups. */
const S1_ROWS = [
  job('JC-NRB-00042/1', 'Leaking tap or pipe', 'Mekatilili', 'Room 12'),
  job('JC-NRB-00042/2', 'Leaking tap or pipe', 'Mekatilili', 'Room 14'),
  job('JC-NRB-00042/3', 'Blocked toilet, sink or drain', 'Administration Block', 'GF washroom'),
  job('JC-NRB-00042/4', 'Burst pipe', 'Main Kitchen', 'Under the sink', { pri: 'High' }),
  job('JC-NRB-00051/1', 'Leaking tap or pipe', 'Wamalwa', 'Room 3', { minutes: 20, by: BRIAN, pri: 'Low' }),
  job('JC-NRB-00051/2', 'No water supply', 'Staff Quarters B', 'Block C', { minutes: 20, by: BRIAN, pri: 'Low' }),
  job('TKT-NRB-00611', 'Water heater fault', 'Wamalwa', 'Room 9', { minutes: 120, by: BRIAN, pri: 'Low', is_breaching: true }),
];

/** Every job on JC-NRB-00042: twelve across trades and four facilities, one done. */
const CARD_42 = [
  ...S1_ROWS.slice(0, 4),
  ...['/5', '/6', '/7', '/8', '/9', '/10', '/11', '/12'].map((n, i) =>
    job(`JC-NRB-00042${n}`, 'Broken door handle', i < 4 ? 'Mekatilili' : 'Wamalwa', 'Room 4', {
      trade: TRADES[1 + (i % 4)], ...(i === 0 ? { status: 'closed' as const } : {}),
    })),
];

const assigned = (n: number, technicians: number) =>
  Array.from({ length: n }, (_, i) => job(`TKT-NRB-0${700 + i}`, 'Fault', 'Wamalwa', 'Room 1', {
    status: 'in_progress', assigned_to: person(30 + (i % technicians), 'Tech', `Number${i % technicians}`, 'technician'),
  }));

/** The S1 figures: what each live queue holds, as its card details read it. */
const QUEUES: Record<string, Ticket[]> = {
  // Nine waiting on three cards, the oldest two hours.
  open: [S1_ROWS[6], ...S1_ROWS.slice(0, 6), job('JC-NRB-00060/1', 'Fault', 'Wamalwa', 'Room 2', { minutes: 30 }), job('TKT-NRB-00612', 'Fault', 'Wamalwa', 'Room 5', { minutes: 40 })],
  in_progress: assigned(13, 6),
  pending: Array.from({ length: 7 }, (_, i) => job(`TKT-NRB-0${800 + i}`, 'Fault', 'Wamalwa', 'Room 1', {
    status: 'pending', paused_at: ago(i < 2 ? 60 * 24 * 9 : 60 * 24 * 2),
  } as Partial<Ticket>)),
  overdue: Array.from({ length: 4 }, (_, i) => job(`TKT-NRB-0${900 + i}`, 'Fault', 'Wamalwa', 'Room 1', {
    is_breaching: true, current_level: i === 0 ? 'hod' : 'hos',
  })),
};

/** A chip's count, by the one param that sets it. */
const COUNTS: Record<string, number> = { all: 112, open: 9, in_progress: 13, pending: 7, overdue: 4, escalated: 6 };

/** R6: the four jobs just assigned, one of them taken by Kevin first. */
const R6_ROWS = [
  job('JC-NRB-00042/1', 'Leaking tap or pipe', 'Mekatilili', 'Room 12', { id: 4201, status: 'assigned', assigned_to: ESTHER }),
  job('JC-NRB-00042/2', 'Leaking tap or pipe', 'Mekatilili', 'Room 14', { id: 4202, status: 'assigned', assigned_to: ESTHER }),
  job('JC-NRB-00042/3', 'Blocked toilet, sink or drain', 'Admin Block', 'GF washroom', { id: 4203, status: 'assigned', assigned_to: KEVIN }),
  job('JC-NRB-00042/4', 'Burst pipe', 'Main Kitchen', 'Under the sink', { id: 4204, status: 'assigned', assigned_to: ESTHER }),
];

type Query = URLSearchParams;
type Handler = (path: string, q: Query) => unknown;

const shell = (user: User, unread: number): Handler => (path) => {
  if (path === '/auth/me/') return user;
  if (path === '/notifications/') return { results: [], unread_count: unread, has_more: false };
  return undefined;
};

/** Ticket lists for the HOS's pages: S1 and R6. */
const hosTickets: Handler = (path, q) => {
  if (path === '/tickets/filter-options/') return { trades: TRADES.map(({ id, name }) => ({ id, name })), technicians: [], requesters: [], pending_reasons: [] };
  if (path === '/catalog/') return TRADES.map((t) => ({ ...t, is_active: true, items: [] }));
  if (path === '/priorities/') return PRIORITIES;
  if (path === '/technicians/') return [{ ...ESTHER, trade_ids: [4], trade_names: ['Plumbing'], campus_ids: [1] }];
  if (path === '/analytics/') return { totals: { resolution_sla_pct: 74 }, breakdown: [], window: {} };
  if (path !== '/tickets/') return undefined;
  const search = q.get('search');
  if (search === 'JC-NRB-00042') return paged(CARD_42);
  if (search === 'JC-NRB-00051') return paged(S1_ROWS.slice(4, 6));
  if (q.get('page_size') === '1') {
    if (q.get('assigned_to')) return paged([], 3);
    const key = q.get('overdue') ? 'overdue' : q.get('escalated') ? 'escalated' : q.get('status') ?? 'all';
    return paged([], COUNTS[key] ?? 0);
  }
  if (q.get('page_size') === '100') {
    const key = q.get('overdue') ? 'overdue' : q.get('status') ?? '';
    return paged(QUEUES[key] ?? [], COUNTS[key]);
  }
  return undefined;
};

export const S1: Handler[] = [shell(PETER, 3), hosTickets, (path, q) => (path === '/tickets/' && q.get('status') === 'open' ? paged(S1_ROWS) : undefined)];
export const R6: Handler[] = [shell(PETER, 3), hosTickets, (path) => (path === '/tickets/' ? paged(R6_ROWS) : undefined)];
export const R7: Handler[] = [shell(ESTHER, 2)];

/** A flat colour photo, drawn the way the kit draws one. */
const photo = (from: string, to: string) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="84" height="60"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="84" height="60" fill="url(#g)"/></svg>`);

/** S2: JC-NRB-00042 under way, its /1 resolved this morning and open in the panel. */
const S2_JOB = 4201;
const ROWS_42 = [
  job('JC-NRB-00042/4', 'Burst pipe', 'Main Kitchen', 'Under the sink', { id: 4204, pri: 'High', status: 'closed', assigned_to: ESTHER, minutes: 1440 }),
  job('JC-NRB-00042/1', 'Leaking tap or pipe', 'Mekatilili', 'Room 12', { id: S2_JOB, status: 'resolved', assigned_to: ESTHER, minutes: 1440 }),
  job('JC-NRB-00042/2', 'Leaking tap or pipe', 'Mekatilili', 'Room 14', { id: 4202, status: 'pending', assigned_to: ESTHER, minutes: 1440 }),
  job('JC-NRB-00042/5', 'Lighting fault', 'Mekatilili', 'Room 14', { id: 4205, trade: TRADES[1], status: 'resolved', assigned_to: KEVIN, minutes: 1440 }),
  job('JC-NRB-00042/10', 'Plaster repair', 'Main Kitchen', 'Store', { id: 4210, trade: TRADES[3], pri: 'Low', minutes: 1440 }),
];
const ROWS_51 = [TRADES[0], TRADES[1], TRADES[2]].map((trade, i) =>
  job(`JC-NRB-00051/${i + 1}`, 'Fault', 'Wamalwa', `Room ${i + 3}`, { by: BRIAN, trade, minutes: 1500 }));
/** The whole card: the five above and seven more, over four facilities. */
const CARD_42_S2 = [
  ...ROWS_42,
  ...[3, 6, 7, 8, 9, 11, 12].map((n, i) => job(`JC-NRB-00042/${n}`, 'Broken door handle', i < 3 ? 'Administration Block' : 'Wamalwa', 'Room 4', { trade: TRADES[2], minutes: 1440 })),
];

const S2_DETAIL = {
  ...(ROWS_42[1] as object),
  description: 'Drips all night.',
  priority: { ...priority('Medium'), resolution_minutes: 1440 },
  service_item: { id: 1, name: 'Leaking tap or pipe', trade: PLUMBING },
  created_at: at('08:45'), clock_started_at: at('08:45'), resolved_at: at('11:25'), updated_at: at('11:25'),
  resolution_due_at: at('20:45'), sla_outcome: 'met', viewer_is_requester: false, feedback: null,
  location: { facility_type: { id: 1, name: 'Hostel' }, facility: { id: 1, name: 'Mekatilili' }, detail: 'Room 12' },
};

const log = (id: number, event_type: string, time: string, actor: User, extra: Record<string, unknown> = {}) => ({
  id, event_type, actor, created_at: at(time), from_value: '', to_value: '', reason: '', level_user: null, ...extra,
});
const S2_LOGS = [
  log(4, 'resolved', '11:25', ESTHER, { from_value: 'in_progress', to_value: 'resolved', reason: 'Replaced the washer and tested. No more dripping.' }),
  log(3, 'status_changed', '10:40', ESTHER, { from_value: 'assigned', to_value: 'in_progress', reason: 'Started work' }),
  log(2, 'assigned', '09:05', PETER, { to_value: 'Esther Wairimu', reason: 'Start with the kitchen, it is flooding' }),
  log(1, 'created', '08:45', CAROLINE),
];
const S2_PHOTOS = [
  { id: 1, original_name: 'before.jpg', mime_type: 'image/jpeg', stored_size: 1, url: photo('#78716c', '#a8a29e'), uploaded_by: CAROLINE, created_at: at('08:45'), stage: 'before' },
  { id: 2, original_name: 'after.jpg', mime_type: 'image/jpeg', stored_size: 1, url: photo('#0e7490', '#67e8f9'), uploaded_by: ESTHER, created_at: at('11:25'), stage: 'after' },
];

export const S2: Handler[] = [shell(PETER, 3), (path, q) => {
  if (path === `/tickets/${S2_JOB}/`) return S2_DETAIL;
  if (path === `/tickets/${S2_JOB}/logs/`) return paged(S2_LOGS as unknown as Ticket[]);
  if (path === `/tickets/${S2_JOB}/attachments/`) return S2_PHOTOS;
  if (path === `/tickets/${S2_JOB}/comments/`) return paged([{ id: 1, author: ESTHER, body: 'Washer was worn through.', created_at: at('11:00') }] as unknown as Ticket[]);
  if (path !== '/tickets/') return undefined;
  if (q.get('search') === 'JC-NRB-00042') return paged(CARD_42_S2);
  if (q.get('search') === 'JC-NRB-00051') return paged(ROWS_51);
  // Counts and the figures' queues are S1's.
  if (q.get('page_size') === '1' || q.get('page_size') === '100') return undefined;
  return paged([...ROWS_42, ...ROWS_51]);
}, hosTickets];
/** The moment the panels are drawn: after the morning's work on JC-NRB-00042. */
export const PANEL_NOW = new Date('2026-11-25T12:50:00+03:00').getTime();

/** Signs `user` in from storage, freezes the clock, and answers every API call from `handlers`, in order. */
export async function serve(page: Page, handlers: Handler[], now = NOW) {
  const user = handlers[0]('/auth/me/', new URLSearchParams()) as User;
  await page.clock.install({ time: now });
  await page.addInitScript((u) => {
    localStorage.setItem('authToken', 'visual-fixture');
    localStorage.setItem('currentUser', JSON.stringify(u));
  }, user);
  await page.route(`${API}/**`, (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    for (const handle of handlers) {
      const body = handle(path, url.searchParams);
      if (body !== undefined) return route.fulfill({ json: body });
    }
    return route.fulfill({ json: path === '/tickets/' ? paged([]) : [] });
  });
}

/** Stops the page's clock where it is, so a countdown holds still for the screenshot. */
export async function still(page: Page) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 300));
}

/** Opens a route once the page and its fonts have settled. */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
}
