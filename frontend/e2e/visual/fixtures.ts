import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { DEV } from '../ports.mjs';
import type { User } from '../../src/types';
import { SHOWN_IN, type FacilityTypeValue } from '../../src/constants/catalogue';
import type { Ticket } from '../../src/types/ticket.types';

// The people and numbers the design kit draws, served in place of the API, so
// a page and its baseline show the same data. The clock starts at NOW, so ages
// such as "12m" read the same on every run, and `still` stops it before a
// screenshot.

const API = `http://localhost:${DEV.api}/api/v1`;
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
  job('TKT-NRB-00611', 'Water heater fault', 'Wamalwa', 'Room 9', { minutes: 120, by: BRIAN, pri: 'Low', is_breaching: true, resolution_due_at: ago(120) }),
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
const COUNTS: Record<string, number> = { all: 112, open: 9, in_progress: 13, pending: 7, overdue: 4, escalated: 6, resolved: 14 };

/** R6: the four jobs just assigned, one of them taken by Kevin first. */
const R6_ROWS = [
  job('JC-NRB-00042/1', 'Leaking tap or pipe', 'Mekatilili', 'Room 12', { id: 4201, status: 'assigned', assigned_to: ESTHER }),
  job('JC-NRB-00042/2', 'Leaking tap or pipe', 'Mekatilili', 'Room 14', { id: 4202, status: 'assigned', assigned_to: ESTHER }),
  job('JC-NRB-00042/3', 'Blocked toilet, sink or drain', 'Admin Block', 'GF washroom', { id: 4203, status: 'assigned', assigned_to: KEVIN }),
  job('JC-NRB-00042/4', 'Burst pipe', 'Main Kitchen', 'Under the sink', { id: 4204, status: 'assigned', assigned_to: ESTHER }),
];

type Query = URLSearchParams;
type Handler = (path: string, q: Query) => unknown;

const shell = (user: User, unread: number, feed: unknown[] = []): Handler => (path) => {
  if (path === '/auth/me/') return user;
  if (path === '/notifications/') return { results: feed, unread_count: unread, has_more: false };
  return undefined;
};

/** Ticket lists for the HOS's pages: S1 and R6. */
const hosTickets: Handler = (path, q) => {
  if (path === '/tickets/filter-options/') return { trades: TRADES.map(({ id, name }) => ({ id, name })), pending_reasons: [] };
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

// ── The technician: Esther's My Jobs, on a computer (S3) and a phone (S4) ──

const HANDOVER = 'Start with the kitchen, it is flooding';
const mine = (n: number, issue: string, facility: string, detail: string, status: Ticket['status'], extra: Partial<Ticket> = {}) =>
  job(`JC-NRB-00042/${n}`, issue, facility, detail, {
    id: 4200 + n, status, assigned_to: ESTHER, minutes: 245, handover_note: HANDOVER, resolution_due_at: at('17:00'), ...extra,
  } as Partial<Ticket>);
/** Her four live jobs: three on Caroline's card, and one raised alone, ten days late. */
const S3_ROWS = [
  mine(1, 'Leaking tap or pipe', 'Mekatilili', 'Room 12', 'in_progress'),
  mine(2, 'Leaking tap or pipe', 'Mekatilili', 'Room 14', 'in_progress'),
  mine(3, 'Blocked toilet, sink or drain', 'Administration Block', 'GF washroom', 'assigned'),
  job('TKT-NRB-00036', 'Faulty cistern', 'Conference Centre', '', {
    id: 4036, status: 'in_progress', assigned_to: ESTHER, by: PETER, minutes: 60 * 24 * 12, is_breaching: true,
    resolution_due_at: new Date(PANEL_NOW - 10 * 86_400_000).toISOString(),
  } as Partial<Ticket>),
];
/** Her part of the card: the three above, and the burst pipe she finished this morning. */
const S3_CARD = [...S3_ROWS.slice(0, 3), mine(4, 'Burst pipe', 'Main Kitchen', 'Under the sink', 'resolved', { pri: 'High', resolved_at: at('10:20') } as Partial<Ticket>)];
/** A chip's count, by what it narrows to. */
const S3_COUNTS: Record<string, number> = { active: 4, open: 3, pending: 1, escalated: 2, overdue: 1, all: 41 };

const S3_DETAIL = {
  ...(S3_ROWS[0] as object),
  description: 'Drips all night.',
  contact_phone: '+254712345678',
  priority: { ...priority('Medium'), resolution_minutes: 495 },
  service_item: { id: 1, name: 'Leaking tap or pipe', trade: PLUMBING },
  created_at: at('08:45'), clock_started_at: at('08:45'), updated_at: at('10:40'),
  sla_outcome: null, viewer_is_requester: false, feedback: null,
  location: { facility_type: { id: 1, name: 'Hostel' }, facility: { id: 1, name: 'Mekatilili' }, detail: 'Room 12' },
};

export const S3: Handler[] = [shell(ESTHER, 2), (path, q) => {
  if (path === '/tickets/filter-options/') return { trades: [{ id: PLUMBING.id, name: PLUMBING.name }], pending_reasons: [] };
  if (path === '/tickets/4201/') return S3_DETAIL;
  if (path === '/tickets/4201/logs/') return paged(S2_LOGS.slice(1) as unknown as Ticket[]);
  if (path === '/tickets/4201/attachments/') return S2_PHOTOS.slice(0, 1);
  if (path === '/tickets/4201/comments/') return paged([{ id: 1, author: PETER, body: 'Parts are in the store.', created_at: at('09:10') }] as unknown as Ticket[]);
  if (path !== '/tickets/') return undefined;
  if (q.get('search') === 'JC-NRB-00042') return paged(S3_CARD);
  if (q.get('page_size') === '1') {
    const key = q.get('overdue') ? 'overdue' : q.get('escalated') ? 'escalated' : q.get('status') ?? 'all';
    return paged([], S3_COUNTS[key] ?? 0);
  }
  return q.get('status') === 'active' ? paged(S3_ROWS) : paged([]);
}];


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
  // Far enough ahead that a busy machine has not already passed it.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000));
}

/** Opens a route once the page and its fonts have settled. */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
}

// ── The requester: Caroline's new request (S5, R5, R3) and her job card (S6, R4) ──

const CATALOG = ([
  [4, 'Plumbing', 'PLUMB', ['Leaking tap or pipe', 'Blocked toilet, sink or drain', 'Burst pipe', 'No water supply']],
  [5, 'Electrical', 'ELEC', ['Lighting fault', 'Power outage in room', 'Faulty appliance', 'Socket not working']],
  [1, 'Carpentry', 'CARP', ['Broken door handle', 'Loose window hinge']],
  [2, 'Masonry', 'MAS', ['Plaster repair', 'Cracked floor tile']],
  [3, 'Painting', 'PAINT', ['Peeling paint']],
] as const).map(([id, name, code, items]) => ({
  id, name, code, is_active: true, items: items.map((item, i) => ({ id: id * 100 + i, name: item, is_active: true })),
}));

const FACILITY_TYPE: Record<string, [number, string]> = {
  hostel: [1, 'Hostel'], office_block: [2, 'Office Block'], building: [3, 'Building'], residential: [4, 'Staff Quarters'], grounds: [6, 'Grounds / Field'],
};
const place = (id: number, name: string, code: string, extra: { detail?: string; last_used_at?: string } = {}) => ({
  id, name, campus: 1, campus_name: 'Nairobi', facility_type: FACILITY_TYPE[code][0], facility_type_code: code, facility_type_name: FACILITY_TYPE[code][1], ...extra,
});
/** Nairobi's 46 facilities: the ones the screens name, and offices to make up the register. */
const FACILITIES = [
  place(11, 'Mekatilili', 'hostel', { detail: '96 rooms' }), place(12, 'Wamalwa', 'hostel', { detail: '80 rooms' }),
  place(13, 'Administration Block', 'office_block'), place(14, 'Main Kitchen', 'building', { last_used_at: ago(60 * 24 * 2) }),
  place(15, 'Conference Centre', 'building'), place(16, 'Lower Staff Estate', 'residential'),
  place(17, 'Staff Canteen Kitchen', 'building', { detail: 'Block C' }), place(18, 'Kibaki Hostel', 'hostel', { detail: '120 rooms' }),
  place(19, 'Kilimanjaro House', 'hostel', { detail: '64 rooms' }), place(20, 'Kitengela Gate', 'grounds', { detail: 'North entrance' }),
  ...Array.from({ length: 36 }, (_, i) => place(30 + i, `Annex ${i + 1}`, 'office_block')),
];

const requesterShell: Handler = (path) => {
  if (path === '/catalog/') return CATALOG;
  if (path === '/facilities/') return FACILITIES;
  if (path === '/job-cards/') return { id: 42, card_no: 'JC-NRB-00042', jobs: Array.from({ length: 12 }, (_, i) => ({ id: 4201 + i, ticket_no: `JC-NRB-00042/${i + 1}` })) };
  return undefined;
};

export const S5: Handler[] = [shell(CAROLINE, 4), requesterShell];
/** N1: the same, with the phone on her profile filling the card's contact. */
export const N1: Handler[] = [shell({ ...CAROLINE, phone: '+254712345678' }, 4), requesterShell];

// ── S5d: the issue field searching the catalogue at Mekatilili ──

const HOSTEL_ROOMS = ['hostel', 'office_block', 'building', 'residential'];
const problem = (id: number, name: string, item: string, extra: { urgent?: boolean } = {}) => ({
  id, name, item, is_active: true, shown_in: HOSTEL_ROOMS, urgent: false, asks_description: false, ...extra,
});
const S5D_CATALOG = CATALOG.map((t) => (t.code !== 'PLUMB' ? t : {
  ...t,
  items: [
    problem(401, 'Tap dripping', 'Hand wash basin'), problem(402, 'Tap loose', 'Hand wash basin'), problem(403, 'Tap blocked', 'Hand wash basin'),
    problem(404, 'Shower tap leaking', 'Shower'), problem(405, 'Hot water tap dry', 'Hot water'),
    problem(406, 'Tap faulty or dripping', 'Laundry sink'), problem(407, 'Bathroom or room flooding', 'Leaks & flooding', { urgent: true }),
  ],
}));
export const S5D: Handler[] = [shell({ ...CAROLINE, phone: '+254712345678' }, 4), (path, q) => {
  if (path === '/catalog/') return S5D_CATALOG;
  // How often each was raised at Mekatilili.
  if (path === '/catalog/counts/') return q.get('facility') === '11' ? { 401: 38, 404: 14 } : {};
  return undefined;
}, requesterShell];

/** One job on Caroline's card, as her job card lists it. */
const cardJob = (n: number, issue: string, trade: typeof PLUMBING, facility: string, detail: string, status: Ticket['status'], who: User | null, extra: Partial<Ticket> = {}) =>
  job(`JC-NRB-00042/${n}`, issue, facility, detail, { id: 4200 + n, trade, status, assigned_to: who, created_at: at('21:40'), ...extra } as Partial<Ticket>);
const [, ELECTRICAL, CARPENTRY, MASONRY, PAINTING] = TRADES;

/** S6: the card well under way, four jobs waiting for a rating. */
const S6_JOBS = [
  cardJob(1, 'Leaking tap or pipe', PLUMBING, 'Mekatilili', 'Room 12', 'resolved', ESTHER),
  cardJob(2, 'Leaking tap or pipe', PLUMBING, 'Mekatilili', 'Room 14', 'resolved', ESTHER),
  cardJob(3, 'Blocked toilet, sink or drain', PLUMBING, 'Admin Block', 'GF washroom', 'in_progress', ESTHER),
  cardJob(4, 'Burst pipe', PLUMBING, 'Main Kitchen', 'Under the sink', 'closed', ESTHER, { rating: 5 }),
  cardJob(5, 'Lighting fault', ELECTRICAL, 'Mekatilili', 'Room 14', 'resolved', KEVIN),
  cardJob(6, 'Power outage in room', ELECTRICAL, 'Admin Block', 'Office 3', 'resolved', KEVIN),
  cardJob(7, 'Faulty appliance', ELECTRICAL, 'Main Kitchen', 'Cooking area', 'in_progress', KEVIN),
  cardJob(8, 'Broken door handle', CARPENTRY, 'Wamalwa', 'Room 4', 'closed', KEVIN, { rating: 4 }),
  cardJob(9, 'Loose window hinge', CARPENTRY, 'Wamalwa', 'Room 6', 'closed', KEVIN, { rating: 5 }),
  cardJob(10, 'Plaster repair', MASONRY, 'Main Kitchen', 'Store', 'assigned', KEVIN),
  cardJob(11, 'Cracked floor tile', MASONRY, 'Main Kitchen', 'Store', 'assigned', KEVIN),
  cardJob(12, 'Peeling paint', PAINTING, 'Admin Block', 'Office 3', 'assigned', KEVIN),
];

/** R4: the morning it was sent, Carpentry still waiting for its section head. */
const R4_JOBS = [
  cardJob(1, 'Leaking tap or pipe', PLUMBING, 'Mekatilili', 'Room 12', 'closed', ESTHER, { created_at: at('08:45') }),
  cardJob(2, 'Leaking tap or pipe', PLUMBING, 'Mekatilili', 'Room 14', 'in_progress', ESTHER),
  cardJob(3, 'Blocked toilet, sink or drain', PLUMBING, 'Admin Block', 'GF washroom', 'in_progress', ESTHER),
  cardJob(4, 'Lighting fault', ELECTRICAL, 'Mekatilili', 'Room 14', 'assigned', KEVIN),
  cardJob(5, 'Power outage in room', ELECTRICAL, 'Admin Block', 'Office 3', 'assigned', KEVIN),
  cardJob(6, 'Faulty appliance', ELECTRICAL, 'Main Kitchen', 'Cooking area', 'assigned', KEVIN),
  cardJob(7, 'Plaster repair', MASONRY, 'Main Kitchen', 'Store', 'in_progress', KEVIN),
  cardJob(8, 'Broken door handle', CARPENTRY, 'Wamalwa', 'Room 4', 'open', null),
  cardJob(9, 'Loose window hinge', CARPENTRY, 'Wamalwa', 'Room 6', 'open', null),
  cardJob(10, 'Cracked floor tile', MASONRY, 'Main Kitchen', 'Store', 'in_progress', KEVIN),
  cardJob(11, 'Cracked floor tile', MASONRY, 'Main Kitchen', 'Kitchen door', 'in_progress', KEVIN),
];

const cardOf = (jobs: Ticket[]): Handler => (path, q) =>
  (path === '/tickets/' && q.get('search') === 'JC-NRB-00042' ? paged(jobs) : undefined);
export const S6: Handler[] = [shell(CAROLINE, 4), requesterShell, cardOf(S6_JOBS)];
export const R4: Handler[] = [shell(CAROLINE, 4), requesterShell, cardOf(R4_JOBS)];

/** Takes the focus off whatever was last typed in, as a screen at rest has it. */
export async function rest(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(0, 0);
}

// ── Caroline's notifications (S7): one message per card per update ──

const note = (id: number, minutes: number, event_type: string, title: string, body: string, extra: Record<string, unknown> = {}) => ({
  id, event_type, title, body, ticket_id: 4201, actor_name: null, note: '', read: true, created_at: ago(minutes), ...extra,
});
const S7_FEED = [
  note(5, 5, 'ticket_resolved', '3 jobs on JC-NRB-00042 are resolved', 'Ready for you to rate. Rating a job closes it.', {
    read: false, card_no: 'JC-NRB-00042', to_rate: 3, jobs: [
      { no: '/1', item: 'Leaking tap', where: 'Room 12', note: 'Replaced the washer and tested.' },
      { no: '/5', item: 'Lighting fault', where: 'Room 14', note: 'Replaced the bulb holder.' },
      { no: '/6', item: 'Power outage', where: 'Office 3', note: 'Socket rewired.' },
    ],
  }),
  note(4, 40, 'ticket_status_changed', '1 job on hold', 'JC-NRB-00042/2 · Leaking tap, Room 14 · Waiting for parts, expected Friday.', { read: false, to_status: 'pending', card_no: 'JC-NRB-00042' }),
  note(3, 60, 'ticket_status_changed', 'Work started on 7 jobs', 'Esther Wairimu on your 4 plumbing jobs; Kevin Barasa on 3 electrical.', { to_status: 'in_progress', card_no: 'JC-NRB-00042' }),
  note(2, 120, 'ticket_assigned', 'All 12 jobs have a technician', 'Assigned across 5 sections by Peter Kimani.', { card_no: 'JC-NRB-00042' }),
  note(1, 60 * 24, 'ticket_resolved', 'TKT-NRB-00611 is resolved', 'Water heater fault · Wamalwa, Room 9.', { ticket_id: 611, to_rate: 1 }),
];
export const S7: Handler[] = [shell(CAROLINE, 4, S7_FEED)];

// ── Peter's Ratings page (R1): the last 90 days on his campus ──

const stars = (counts: number[]) => counts.map((count, i) => ({ stars: 5 - i, count }));
const rated = (id: number, name: [string, string], rating: number, comment: string, ticket_no: string, minutes: number) => ({
  id, ticket_no, service_item: 'Fault', campus: 'Nairobi', trade: 'Plumbing', assigned_to: person(40 + id, name[0], name[1], 'technician'),
  resolved_at: ago(minutes + 60), rating, comment, created_at: ago(minutes),
});
const R1_TECHNICIANS = ([
  [7, 'Esther Wairimu', 'Plumbing', 64, 4.7, [0, 1, 2, 9, 52], 0],
  [9, 'Kevin Barasa', 'Electrical', 58, 4.5, [1, 1, 3, 14, 39], 1],
  [11, 'James Mutua', 'Carpentry', 31, 4.2, [0, 2, 3, 9, 17], 1],
  [12, 'Ann Otieno', 'Masonry', 27, 3.9, [1, 2, 4, 8, 12], 1],
  [13, 'David Kiprop', 'Painting', 32, 4.1, [0, 1, 5, 12, 14], 0],
] as const).map(([id, full_name, trade, count, average, dist, low]) => ({ id, full_name, trade, count, average, stars: dist, low }));

export const R1: Handler[] = [shell(PETER, 3), (path, q) => {
  // The page asks for two windows: 90 days for its figures, 30 for the low ratings.
  const days = Math.round((Date.parse(q.get('date_to') ?? '') - Date.parse(q.get('date_from') ?? '')) / 86_400_000);
  if (path === '/tickets/feedback/summary/') {
    return days > 30
      ? { count: 212, average: 4.4, commented: 61, stars: stars([150, 40, 12, 6, 4]), rated_pct: 86, waiting: { count: 14, oldest_days: 9 }, technicians: R1_TECHNICIANS }
      : { count: 70, average: 4.5, commented: 20, stars: stars([50, 12, 5, 2, 1]) };
  }
  if (path === '/tickets/feedback/') {
    return paged([
      rated(1, ['Esther', 'Wairimu'], 5, 'Came within the hour and cleaned up after.', 'JC-NRB-00042/4', 120),
      rated(2, ['Ann', 'Otieno'], 2, 'The crack is back after two days.', 'TKT-NRB-00598', 60 * 20),
      rated(3, ['Kevin', 'Barasa'], 5, 'Quick and polite.', 'JC-NRB-00042/5', 60 * 22),
    ] as unknown as Ticket[]);
  }
  return undefined;
}];

// ── Wanjiku, the manager: her dashboard (A1) ──

const WANJIKU = person(5, 'Wanjiku', 'Kamau', 'manager');
const hm = (h: number, m: number) => (h * 60 + m) * 60;
const campusRow = (key: number, label: string, total: number, open_now: number, overdue: number, sla: number, secs: number, rating: number | null) =>
  ({ key, label, total, open_now, overdue, at_hod: 0, resolution_sla_pct: sla, resolution_seconds_avg: secs, rating_avg: rating, technicians: 8, jobs_each: 1.5 });
const A1_DASHBOARD = {
  week: { from: ago(60 * 24 * 7), to: ago(0) },
  live: { open_now: 54, waiting: 17, with_technician: 27, on_hold: 10, overdue: 18, at_hod: 17 },
  this_week: { total: 128, settled: 85, resolution_sla_pct: 70.6, resolution_seconds_avg: hm(28, 4), rating_avg: 4.1, rating_count: 41 },
  last_week: { total: 86, settled: 75, resolution_sla_pct: 70.7, resolution_seconds_avg: hm(32, 42), rating_avg: 4.0, rating_count: 37 },
  trend: { bucket: 'day', rows: ([[14, 17], [17, 15], [24, 16], [18, 18], [24, 13], [11, 20], [20, 10]] as const).map(([raised, resolved], i) => ({ start: `2026-11-${19 + i}T00:00:00+03:00`, raised, resolved })) },
  target_pct: 60,
  open_by: 'campus',
  open_work: ([['Baringo', 6, 4, 1], ['Embu', 2, 5, 1], ['Matuga', 5, 4, 1], ['Mombasa', 4, 1, 0], ['Nairobi', 0, 13, 7]] as const)
    .map(([label, waiting, with_technician, on_hold], key) => ({ key, label, waiting, with_technician, on_hold, open_now: waiting + with_technician + on_hold })),
  table: [
    campusRow(1, 'Baringo', 14, 11, 6, 80, hm(17, 32), null), campusRow(2, 'Embu', 23, 8, 3, 52.9, hm(32, 30), 4.1),
    campusRow(3, 'Matuga', 19, 10, 4, 71.4, hm(26, 10), 4.3), campusRow(4, 'Mombasa', 12, 5, 1, 75, hm(22, 5), 3.9),
    campusRow(5, 'Nairobi', 60, 20, 4, 74.2, hm(28, 54), 4.4),
  ],
};
export const A1: Handler[] = [shell(WANJIKU, 3), (path) => (path === '/analytics/dashboard/' ? A1_DASHBOARD : undefined)];

// ── Wanjiku's Tickets, every campus, read only (A4) ──

const CAMPUS: Record<string, { id: number; name: string; code: string }> = {
  NRB: NAIROBI, EMB: { id: 2, name: 'Embu', code: 'EMB' }, BAR: { id: 5, name: 'Baringo', code: 'BAR' }, MSA: { id: 3, name: 'Mombasa', code: 'MSA' },
};
const at4 = (no: string, issue: string, trade: typeof PLUMBING, code: string, facility: string, detail: string, status: Ticket['status'], who: User | null, minutes: number, extra: Partial<Ticket> = {}) =>
  job(no, issue, facility, detail, { trade, status, assigned_to: who, minutes, requester_campus: CAMPUS[code], ...extra } as Partial<Ticket>);
const JOSEPH = person(23, 'Joseph', 'Mwangi', 'user');
const A4_ROWS = [
  at4('JC-NRB-00042/1', 'Leaking tap or pipe', PLUMBING, 'NRB', 'Mekatilili', 'Room 12', 'in_progress', ESTHER, 1440),
  at4('JC-NRB-00042/5', 'Lighting fault', TRADES[1], 'NRB', 'Mekatilili', 'Room 14', 'in_progress', KEVIN, 1440),
  at4('JC-NRB-00042/10', 'Plaster repair', TRADES[3], 'NRB', 'Main Kitchen', 'Store', 'open', null, 1440),
  at4('JC-EMB-00017/1', 'Broken door handle', TRADES[2], 'EMB', 'Hostel A', 'Room 7', 'assigned', person(31, 'John', 'Mutiso', 'technician'), 180, { raised_by: JOSEPH } as Partial<Ticket>),
  at4('JC-EMB-00017/2', 'No water supply', PLUMBING, 'EMB', 'Hostel A', 'Block B', 'open', null, 180, { raised_by: JOSEPH, is_breaching: true, resolution_due_at: ago(60) } as Partial<Ticket>),
  at4('TKT-BAR-00211', 'Ceiling board repair', TRADES[3], 'BAR', 'Staff Quarters', 'Unit 4', 'open', null, 60 * 24 * 4, { is_breaching: true, resolution_due_at: ago(60 * 24 * 3) }),
  at4('TKT-MSA-00098', 'Socket sparks', TRADES[1], 'MSA', 'Library', 'Ground floor', 'in_progress', person(32, 'Samuel', 'Njoroge', 'technician'), 360),
];
/** The whole of each card, for its done count: twelve on Caroline's with five done, three on Joseph's. */
const A4_CARDS: Record<string, Ticket[]> = {
  'JC-NRB-00042': Array.from({ length: 12 }, (_, i) => job(`JC-NRB-00042/${i + 1}`, 'Fault', 'Mekatilili', 'Room', { status: i < 5 ? 'closed' : 'in_progress' })),
  'JC-EMB-00017': Array.from({ length: 3 }, (_, i) => job(`JC-EMB-00017/${i + 1}`, 'Fault', 'Hostel A', 'Room', { raised_by: JOSEPH, requester_campus: CAMPUS.EMB } as Partial<Ticket>)),
};
/** The figures' queues: 31 waiting on 12 cards, 96 with 38 technicians, 22 held (5 over a week), 18 late (17 with the HOD). */
const A4_QUEUES: Record<string, Ticket[]> = {
  open: Array.from({ length: 31 }, (_, i) => job(`JC-NRB-${String(100 + (i % 12)).padStart(5, '0')}/${i}`, 'Fault', 'Wamalwa', 'Room 1', { minutes: i === 0 ? 60 * 24 * 2 : 30 })),
  in_progress: Array.from({ length: 96 }, (_, i) => job(`TKT-NRB-0${1000 + i}`, 'Fault', 'Wamalwa', 'Room 1', {
    status: 'in_progress', assigned_to: person(100 + (i % 38), 'Tech', `Number${i % 38}`, 'technician'),
  })),
  pending: Array.from({ length: 22 }, (_, i) => job(`TKT-NRB-0${2000 + i}`, 'Fault', 'Wamalwa', 'Room 1', { status: 'pending', paused_at: ago(i < 5 ? 60 * 24 * 9 : 60 * 24 * 2) } as Partial<Ticket>)),
  overdue: Array.from({ length: 18 }, (_, i) => job(`TKT-NRB-0${3000 + i}`, 'Fault', 'Wamalwa', 'Room 1', { is_breaching: true, current_level: i < 17 ? 'hod' : 'hos' })),
};
const A4_COUNTS: Record<string, number> = { active: 214, open: 31, pending: 22, overdue: 18 };

export const A4: Handler[] = [shell(WANJIKU, 3), (path, q) => {
  if (path === '/tickets/filter-options/') return { trades: TRADES.map(({ id, name }) => ({ id, name })), pending_reasons: [] };
  if (path === '/catalog/') return TRADES.map((t) => ({ ...t, is_active: true, items: [] }));
  if (path === '/analytics/') return { totals: { resolution_sla_pct: 70.6 }, breakdown: [], window: {} };
  if (path !== '/tickets/') return undefined;
  const search = q.get('search');
  if (search) return paged(A4_CARDS[search] ?? []);
  const key = q.get('overdue') ? 'overdue' : q.get('status') ?? 'all';
  if (q.get('page_size') === '1') return paged([], A4_COUNTS[key] ?? 0);
  if (q.get('page_size') === '100') return paged(A4_QUEUES[key] ?? [], A4_QUEUES[key]?.length);
  return paged(A4_ROWS);
}];

// ── Peter's Reports for this month (A2), the HOS's and HOD's ──

const A2_OVERVIEW = {
  range: { from: ago(60 * 24 * 30), to: ago(0) }, campus: null, target_pct: 60,
  current: { total: 333, settled: 279, resolution_sla_pct: 72.4, resolution_seconds_avg: hm(32, 28), rating_avg: 4.1, rating_count: 177 },
  previous: { total: 78, settled: 78, resolution_sla_pct: 61.5, resolution_seconds_avg: hm(36, 29) },
  insights: [
    { kind: 'trade', text: 'Masonry resolved 54.2% on time, the lowest trade, down from 70.0%.' },
    { kind: 'staffing', text: 'Nobody covers painting here, and 3 painting jobs are open.' },
    { kind: 'facility', text: 'Staff Quarters: ceiling board repair 3 times this month.' },
    { kind: 'escalated', text: '6 jobs are with the HOD.' },
  ],
  facilities: [],
  trades: ([['Plumbing', 96, 88, 78.1, 4.4], ['Electrical', 81, 70, 74, 4.3], ['Carpentry', 62, 49, 69.4, 4.1], ['Masonry', 48, 34, 54.2, 3.9], ['Painting', 46, 38, 73.9, 4.2]] as const)
    .map(([label, total, settled, sla, rating], key) => ({ key, label, total, settled, resolution_sla_pct: sla, rating_avg: rating })),
  trend: ([[71, 60], [84, 70], [92, 77], [86, 72]] as const).map(([total, settled], i) => ({ bucket: `2026-11-0${1 + i}T00:00:00+03:00`, total, settled })),
  bottlenecks: [{ key: 'parts', label: 'Parts', total: 6, since: null, trades: [] }, { key: 'access', label: 'Access', total: 4, since: null, trades: [] }],
};
export const A2: Handler[] = [shell(PETER, 3), (path) => (path === '/analytics/overview/' ? A2_OVERVIEW : undefined), hosTickets];

// ── Wanjiku's Service quality for July to September (M1) ──

const CAMPUSES_M1 = [NAIROBI, CAMPUS.EMB, CAMPUS.MSA, { id: 4, name: 'Matuga', code: 'MTG' }, CAMPUS.BAR];
const quality = (key: number, label: string, requests: number, resolved: number, within: number, late: number, rating: number, ratings: number) => ({
  key, label, requests, resolved, within_pct: within, open_late: late, rating_avg: rating, rating_count: ratings,
});
const M1_QUALITY = {
  period_label: 'July to September', previous_label: 'April to June', target_pct: 75,
  cards: {
    requests: 312, resolved: 287, open: 25, met: 218, measurable: 287, within_pct: 76, within_pct_before: 69,
    late: 69, late_median_seconds: 86_400, overdue: 9, overdue_oldest_seconds: 12 * 86_400,
    rating_avg: 4.2, rating_count: 241, rated_pct: 84,
  },
  months: ([['July', 98, 64, 24], ['August', 104, 74, 22], ['September', 110, 80, 23]] as const).map(([label, total, met, missed]) => ({
    label, total, met, missed, resolution_sla_pct: Math.round((met / (met + missed)) * 100),
  })),
  sections: [
    quality(4, 'Plumbing', 98, 92, 82, 2, 4.4, 81), quality(5, 'Electrical', 86, 80, 79, 1, 4.3, 70), quality(1, 'Carpentry', 61, 55, 70, 3, 4.0, 44),
    quality(2, 'Masonry', 39, 33, 58, 3, 3.8, 26), quality(3, 'Painting', 28, 27, 81, 0, 4.2, 20),
  ],
  campuses: CAMPUSES_M1.map((c, i) => quality(c.id, c.name, [96, 54, 70, 48, 44][i], [90, 49, 62, 45, 41][i], [81, 74, 66, 78, 77][i], [2, 1, 3, 2, 1][i], [4.3, 4.2, 4.0, 4.3, 4.1][i], [72, 40, 55, 39, 35][i])),
  findings: [
    { kind: 'improving', text: 'Resolved within target rose to 76%, from 69% in April to June; September was the best month at 78%.' },
    { kind: 'below_target', text: 'Masonry resolved 58% within target, against a target of 75%, the lowest of the sections with 10 or more resolved jobs; most late jobs were at Mombasa and Matuga.' },
    { kind: 'satisfaction', text: 'Ratings average 4.2 from 241 ratings. Carpentry at Matuga averages 2.9 from 7 ratings, the lowest of any trade at a campus with 5 or more, under the 3.8 line.' },
    { kind: 'unrated', text: '16% of resolved jobs are not yet rated.' },
  ],
  trade: null,
};
// ── Wanjiku's facilities and recurring issues for July to September (M2) ──

const hotspot = (id: number, name: string, type: string, campus: string, jobs: number, issue: string, count: number, repeats: number, trend: number[]) => ({
  id, name, type, campus, jobs, issue: { name: issue, count }, repeats, trend,
});
const M2_HOTSPOTS = {
  period_label: 'July to September',
  cards: {
    facilities_with_repeats: 11, facilities_with_jobs: 68, repeat_pct: 23,
    busiest: { name: 'Administration Block', campus: 'Baringo', jobs: 14 },
    issue: { name: 'Leaking tap or pipe', jobs: 41, facilities: 9 },
  },
  facilities: [
    hotspot(1, 'Administration Block', 'Office Block', 'Baringo', 14, 'Blocked toilet, sink or drain', 5, 3, [2, 3, 4, 5]),
    hotspot(2, 'Ultra Modern', 'Building', 'Mombasa', 9, 'Cracked wall', 3, 3, [1, 2, 2, 4]),
    hotspot(3, 'Staff Quarters', 'Staff Quarters', 'Matuga', 9, 'Leaking tap or pipe', 4, 2, [3, 2, 2, 2]),
    hotspot(4, 'Mekatilili', 'Hostel', 'Nairobi', 8, 'Lighting fault', 3, 1, [4, 2, 1, 1]),
    hotspot(5, 'Main Kitchen', 'Building', 'Nairobi', 7, 'Burst pipe', 2, 1, [1, 1, 2, 3]),
    hotspot(6, 'Water Pump', 'Equipment', 'Mombasa', 6, 'No water supply', 4, 2, [1, 1, 2, 2]),
  ],
  cases: [
    { issue: 'Blocked toilet, sink or drain', facility: 'Administration Block', campus: 'Baringo', location: 'Ground floor washroom', count: 5, span: '5 times in 74 days', note: 'Suggested: plumbing overhaul.' },
    { issue: 'Cracked wall', facility: 'Ultra Modern', campus: 'Mombasa', location: 'East wall', count: 3, span: '3 times in 60 days', note: 'Suggested: masonry and drainage works.' },
    { issue: 'No water supply', facility: 'Water Pump', campus: 'Mombasa', location: 'Pump house', count: 4, span: '4 times in 88 days', note: 'Suggested: plumbing overhaul.' },
  ],
  case_count: 3,
  trend_months: ['June', 'July', 'August', 'September'],
  grid: {
    types: ['Hostel', 'Office Block', 'Staff Quarters', 'Building', 'Grounds / Field'],
    rows: ([['Plumbing', [18, 9, 11, 7, 2]], ['Electrical', [14, 8, 5, 6, 3]], ['Carpentry', [9, 6, 4, 3, 1]], ['Masonry', [2, 4, 3, 6, 2]], ['Painting', [3, 2, 2, 1, 0]]] as const)
      .map(([trade, counts]) => ({ trade, jobs: Object.fromEntries(['Hostel', 'Office Block', 'Staff Quarters', 'Building', 'Grounds / Field'].map((t, i) => [t, counts[i]]).filter(([, n]) => n)) })),
  },
};
export const M2: Handler[] = [shell(WANJIKU, 3), (path) => {
  if (path === '/analytics/hotspots/') return M2_HOTSPOTS;
  if (path === '/catalog/') return TRADES.map((t) => ({ ...t, is_active: true, items: [] }));
  if (path === '/trades/') return TRADES.map((t) => ({ ...t, is_active: true }));
  return undefined;
}];

export const M1: Handler[] = [shell(WANJIKU, 3), (path) => {
  if (path === '/analytics/quality/') return M1_QUALITY;
  if (path === '/catalog/') return TRADES.map((t) => ({ ...t, is_active: true, items: [] }));
  if (path === '/trades/') return TRADES.map((t) => ({ ...t, is_active: true }));
  return undefined;
}];

// ── Jeremy, the admin: the Users setup page with Esther's form open (A3) ──

const JEREMY = person(1, 'Jeremy', 'Mwangi', 'admin');
const CAMPUSES = [NAIROBI, CAMPUS.EMB, CAMPUS.MSA, { id: 4, name: 'Matuga', code: 'MTG' }, CAMPUS.BAR];
const account = (id: number, first: string, last: string, role: User['role'], campus: { id: number; name: string } | null, extra: Record<string, unknown> = {}) => ({
  ...person(id, first, last, role), home_campus_id: campus?.id ?? null, home_campus_name: campus?.name ?? null,
  primary_campus_id: campus?.id ?? null, primary_campus_name: campus?.name ?? null, is_active: true, problems: [], ...extra,
});
const A3_USERS = [
  account(10, 'Esther', 'Wairimu', 'technician', NAIROBI, { trade_names: ['Plumbing'], last_login: at('08:12') }),
  account(11, 'Kevin', 'Barasa', 'technician', NAIROBI, { trade_names: ['Electrical'] }),
  account(12, 'Peter', 'Kimani', 'hos', NAIROBI),
  account(13, 'Ann', 'Njeri', 'hod', CAMPUS.EMB),
  account(14, 'Caroline', 'Wafula', 'user', NAIROBI),
  account(15, 'Wanjiku', 'Kamau', 'manager', NAIROBI),
  account(16, 'Brian', 'Ochieng', 'technician', NAIROBI, { trade_names: ['Painting'], is_active: false }),
];
export const A3: Handler[] = [shell(JEREMY, 3), (path) => {
  if (path === '/users/') return A3_USERS;
  if (path === '/users/10/role-assignments/') return [{ id: 1, role: 'technician', campus_id: 1, trade_ids: [PLUMBING.id] }];
  if (path === '/campuses/') return CAMPUSES;
  if (path === '/trades/') return TRADES.map((t) => ({ ...t, is_active: true }));
  if (path === '/system-feedback/') return { count: 2, next: null, previous: null, results: [] };
  return undefined;
}];

// ── Jeremy reads the ratings by section and campus this quarter (R2) ──

const R2_SECTIONS = {
  period_label: 'July to September', average: 4.3, count: 1046,
  best: { trade: 'Plumbing', average: 4.4 },
  worst: { trade: 'Masonry', campus: 'Mombasa', average: 3.6, count: 18 },
  waiting: { count: 61, campuses: 5 },
  campuses: ['Nairobi', 'Embu', 'Mombasa', 'Matuga', 'Baringo'].map((name, i) => ({ id: i + 1, name })),
  rows: ([
    [PLUMBING, [[4.7, 96], [4.4, 41], [4.1, 38], [4.5, 22], [4.3, 19]]], [TRADES[1], [[4.5, 88], [4.6, 37], [3.8, 30], [4.2, 17], [4.4, 15]]],
    [TRADES[2], [[4.2, 64], [4.0, 26], [4.3, 21], [3.9, 12], [4.1, 9]]],
    [TRADES[3], [[3.9, 41], [4.2, 14], [3.6, 18], [2.0, 1], null]], [TRADES[4], [[4.1, 52], [4.3, 22], [4.0, 19], [4.4, 11], [4.2, 3]]],
  ] as const).map(([trade, cells]) => {
    // The row's average weights each campus by how many rated, as the server's does.
    const rated = cells.map((c) => (c ? { average: c[0], count: c[1] } : null)).filter((c) => c);
    const count = rated.reduce((n, c) => n + c!.count, 0);
    const average = Math.round((rated.reduce((n, c) => n + c!.average * c!.count, 0) / count) * 100) / 100;
    return { trade, cells: cells.map((c) => (c ? { average: c[0], count: c[1] } : null)), average, count };
  }),
  below: 3.8,
  enough: 5,
  low_technicians: [
    { id: 53, full_name: 'Peter Wekesa', trade: 'Masonry', campus: 'Mombasa', average: 3.4, count: 15, low: 4 },
    { id: 50, full_name: 'Samuel Njoroge', trade: 'Electrical', campus: 'Mombasa', average: 3.7, count: 22, low: 3 },
  ],
};
export const R2: Handler[] = [shell(JEREMY, 3), A3[1], (path) => (path === '/tickets/feedback/sections/' ? R2_SECTIONS : undefined)];


// ── Caroline's dashboard (U1): her card under way, a ticket raised alone, two fixes to rate ──

const ADMIN_BLOCK = 'Administration Block';
const U1_CARD = [
  cardJob(1, 'Leaking tap or pipe', PLUMBING, 'Mekatilili', 'Room 12', 'resolved', ESTHER, { created_at: at('08:45') }),
  cardJob(2, 'Leaking tap or pipe', PLUMBING, 'Mekatilili', 'Room 14', 'resolved', ESTHER, { created_at: at('08:45') }),
  cardJob(3, 'Blocked toilet, sink or drain', PLUMBING, ADMIN_BLOCK, 'GF washroom', 'in_progress', ESTHER, { created_at: at('08:45') }),
  cardJob(4, 'Burst pipe', PLUMBING, 'Main Kitchen', 'Under the sink', 'closed', ESTHER, { created_at: at('08:45'), rating: 5 }),
  cardJob(5, 'Lighting fault', ELECTRICAL, 'Mekatilili', 'Room 14', 'closed', KEVIN, { created_at: at('08:45'), rating: 4 }),
  cardJob(6, 'Power outage in room', ELECTRICAL, ADMIN_BLOCK, 'Office 3', 'in_progress', KEVIN, { created_at: at('08:45') }),
  cardJob(7, 'Faulty appliance', ELECTRICAL, 'Main Kitchen', 'Cooking area', 'assigned', KEVIN, { created_at: at('08:45') }),
  cardJob(8, 'Broken door handle', CARPENTRY, 'Wamalwa', 'Room 4', 'closed', KEVIN, { created_at: at('08:45'), rating: 5 }),
  cardJob(9, 'Loose window hinge', CARPENTRY, 'Wamalwa', 'Room 6', 'assigned', KEVIN, { created_at: at('08:45') }),
  cardJob(10, 'Plaster repair', MASONRY, 'Main Kitchen', 'Store', 'open', null, { created_at: at('08:45') }),
  cardJob(11, 'Cracked floor tile', MASONRY, 'Main Kitchen', 'Store', 'open', null, { created_at: at('08:45') }),
  cardJob(12, 'Peeling paint', PAINTING, ADMIN_BLOCK, 'Office 3', 'open', null, { created_at: at('08:45') }),
];
const U1_SINGLE = job('TKT-NRB-00187', 'Socket sparks', 'Lower Staff Estate', 'House 7', {
  trade: ELECTRICAL, status: 'assigned', assigned_to: KEVIN, created_at: new Date('2026-11-22T10:00:00+03:00').toISOString(),
});
const U1_FEED = [
  note(13, 0, 'ticket_resolved', '2 plumbing jobs resolved on JC-NRB-00042', '', { created_at: at('11:25'), read: false }),
  note(12, 0, 'ticket_status_changed', 'Kevin Barasa started 1 electrical job', '', { created_at: at('10:52'), to_status: 'in_progress' }),
  note(11, 0, 'ticket_assigned', 'Technicians assigned to 5 jobs on JC-NRB-00042', '', { created_at: at('09:05') }),
];
export const U1: Handler[] = [shell(CAROLINE, 4, U1_FEED), requesterShell, (path, q) => {
  if (path !== '/tickets/') return undefined;
  if (q.get('search') === 'JC-NRB-00042') return paged(U1_CARD);
  if (q.get('status') === 'active') return paged([...U1_CARD.filter((t) => ['open', 'assigned', 'in_progress', 'pending'].includes(t.status)), U1_SINGLE]);
  if (q.get('status') === 'resolved') return paged(U1_CARD.filter((t) => t.status === 'resolved'));
  return undefined;
}];

// ── Caroline's My Tickets (N2): two cards and two tickets raised alone ──

// /5 back in progress and /9 done in its place, so the card still reads 5 of 12.
const N2_CARD_42 = U1_CARD.map((t, i) => (i === 4 ? { ...t, status: 'in_progress', rating: null } as Ticket : i === 8 ? { ...t, status: 'closed', rating: 5 } as Ticket : t));
const NOV_2 = new Date('2026-11-02T10:00:00+03:00').toISOString();
const N2_CARD_31 = [1, 2, 3, 4].map((n) => job(`JC-NRB-00031/${n}`, 'Fault', 'Wamalwa', 'Room 2', {
  status: 'closed', rating: 5, assigned_to: KEVIN, created_at: NOV_2,
} as Partial<Ticket>));
const N2_ROWS = [
  N2_CARD_42[0], N2_CARD_42[4], N2_CARD_42[9], ...N2_CARD_31, U1_SINGLE,
  job('TKT-NRB-00142', 'Door lock stuck', ADMIN_BLOCK, 'Office 12', { trade: CARPENTRY, status: 'closed', rating: 4, assigned_to: KEVIN }),
];
const N2_COUNTS: Record<string, number> = { all: 19, active: 8, resolved: 2, closed: 9, cancelled: 1 };
export const N2: Handler[] = [shell(CAROLINE, 4), requesterShell, (path, q) => {
  if (path !== '/tickets/') return undefined;
  if (q.get('search') === 'JC-NRB-00042') return paged(N2_CARD_42);
  if (q.get('search') === 'JC-NRB-00031') return paged(N2_CARD_31);
  if (q.get('page_size') === '1') return paged([], N2_COUNTS[q.get('status') ?? 'all'] ?? 0);
  return paged(N2_ROWS, 19);
}];

// ── Caroline's profile (N9) ──
export const N9: Handler[] = [shell({ ...CAROLINE, phone: '+254712345678' }, 4)];

// ── Caroline sends feedback from her dashboard (N7) ──
export const N7 = U1;

// ── Jeremy's System Feedback inbox, Caroline's message open (N8) ──

const said = (id: number, who: [string, string, User['role'], string], category: string, message: string, minutes: number, extra: Record<string, unknown> = {}) => ({
  id, category, message, page: '/user', device: 'computer', screenshot_url: null, status: 'new', reply: '', replied_at: null,
  created_at: ago(minutes), author_name: `${who[0]} ${who[1]}`, author_role: who[2], author_campus: who[3], ...extra,
});
const N8_FEEDBACK = [
  said(1, ['Caroline', 'Wafula', 'user', 'Nairobi'], 'problem', 'The Rate all button does nothing on my phone.', 10, {
    page: '/user/tickets', device: 'phone', screenshot_url: photo('#a1a1aa', '#d4d4d8'),
  }),
  said(2, ['Esther', 'Wairimu', 'technician', 'Nairobi'], 'idea', 'Let me add a second photo after resolving.', 120),
  said(3, ['Peter', 'Kimani', 'hos', 'Nairobi'], 'question', 'Can I move a job to another section?', 60 * 24),
  said(4, ['Ann', 'Njeri', 'hod', 'Embu'], 'praise', 'Bulk assign saved my morning.', 60 * 24 * 3),
  ...Array.from({ length: 36 }, (_, i) => said(10 + i, ['Brian', 'Ochieng', 'user', 'Nairobi'], 'idea', 'An older note.', 60 * 24 * (5 + i), {
    status: i < 5 ? 'answered' : 'closed',
  })),
];
export const N8: Handler[] = [shell(JEREMY, 3), (path, q) => {
  if (path !== '/system-feedback/') return undefined;
  if (q.get('status') === 'new') return { count: 4, next: null, previous: null, results: [] };
  return { count: N8_FEEDBACK.length, next: null, previous: null, results: N8_FEEDBACK };
}];

// ── Jeremy's SLA Rules (N4): the four targets, the share on time, and the check running ──

const N4_PRIORITIES = ([
  ['Low', 1, 1440, 4320, 5760, 7200], ['Medium', 2, 240, 1440, 2160, 2880],
  ['High', 3, 60, 480, 600, 720], ['Critical', 4, 30, 240, 300, 360],
] as const).map(([name, rank, response_minutes, resolution_minutes, escalate_to_hos_minutes, escalate_to_hod_minutes]) => ({
  id: rank, name, rank, response_minutes, resolution_minutes, escalate_to_hos_minutes, escalate_to_hod_minutes,
}));
const N4_ON_TIME = [[1, 'Low', 83], [2, 'Medium', 74], [3, 'High', 68], [4, 'Critical', 61]].map(([key, label, pct]) => ({ key, label, resolution_sla_pct: pct }));
const N4_RUN = { id: 1, started_at: at('08:44'), finished_at: at('08:45'), scheduled: true, started_by: null, to_hos: 0, to_hod: 0, seconds: 0.4, error: '', outcome: 'finished' };
export const N4: Handler[] = [shell(JEREMY, 3), A3[1], (path) => {
  if (path === '/priorities/') return N4_PRIORITIES;
  if (path === '/analytics/') return { totals: {}, previous: {}, breakdown: N4_ON_TIME, trend: [] };
  if (path === '/escalations/') return { state: 'running', interval_minutes: 15, stale_after_minutes: 45, last_run: N4_RUN, due: { hos: 0, hod: 0 }, runs: [N4_RUN] };
  return undefined;
}];

// ── Jeremy's Service Catalogue (N3): the maintenance team's catalogue, Bathroom or room flooding open ──

/** The catalogue CSV the backend imports, read as it stands: every count on the page is the real one. */
function catalogueRows(): { trade: string; item: string; problem: string; shown_in: FacilityTypeValue[]; urgent: boolean }[] {
  const text = readFileSync(new URL('../../../backend/apps/org/data/issue_catalogue.csv', import.meta.url), 'utf-8');
  const cells = (line: string) => [...line.matchAll(/("([^"]*)"|[^,]*)(,|$)/g)].map((m) => m[2] ?? m[1]).slice(0, 6);
  const codes = new Map(SHOWN_IN.map((s) => [s.label.toLowerCase(), s.code]));
  const code = (label: string) => {
    const found = codes.get(label.trim().toLowerCase());
    if (!found) throw new Error(`The catalogue CSV shows an item in ${label}, which Shown in does not name`);
    return found;
  };
  return text.trim().split(/\r?\n/).slice(1).map((line) => {
    const [, trade, item, problem, shown, notes] = cells(line);
    return { trade, item, problem, shown_in: shown.split(',').map(code), urgent: /safety risk/i.test(notes ?? '') };
  });
}
/** As `/trades/` serves it: kinds of work, items and problems by name, each numbered in the CSV's order as the import adds them. */
const N3_TRADES = (() => {
  const rows = catalogueRows();
  const itemNames = [...new Set(rows.map((r) => `${r.trade}|${r.item}`))];
  const itemId = new Map(itemNames.map((k, i) => [k, 700 + i]));
  const priorityOf = (problem: string, item: string) => (problem === 'Bathroom or room flooding' ? 3 : item.toLowerCase().includes('seat') ? 1 : 2);
  return [...TRADES].sort((a, b) => a.name.localeCompare(b.name)).map((t) => {
    const mine = rows.filter((r) => r.trade === t.name);
    return {
      ...t, is_active: true,
      catalogue_items: [...new Set(mine.map((r) => r.item))].sort().map((name) => ({ id: itemId.get(`${t.name}|${name}`)!, name, shown_in: mine.find((r) => r.item === name)!.shown_in })),
      items: mine.map((r, n) => ({
        id: t.id * 1000 + n, name: r.problem, is_active: true, default_priority: priorityOf(r.problem, r.item),
        jobs_total: 9, item_id: itemId.get(`${t.name}|${r.item}`)!,
        urgent: r.urgent, asks_description: r.item.startsWith('Other'),
      })).sort((x, y) => x.name.localeCompare(y.name)),
    };
  });
})();
/** The flooding problem the design opens in the side form. */
export const N3_OPEN = N3_TRADES.flatMap((t) => t.items).find((i) => i.name === 'Bathroom or room flooding')!.id;
export const N3: Handler[] = [shell(JEREMY, 3), (path) => {
  if (path === '/trades/') return N3_TRADES;
  if (path === '/priorities/') return N4_PRIORITIES;
  return undefined;
}, A3[1]];

// ── Esther's My Reports this month (N5) ──

const figures = (settled: number, sla: number, secs: number, rating: number | null, rated: number) =>
  ({ total: settled + 4, settled, open_backlog: 4, overdue: 0, resolution_sla_pct: sla, resolution_seconds_avg: secs, rating_avg: rating, rating_count: rated });
const byIssue = (key: number, label: string, settled: number, sla: number, secs: number, rating: number) =>
  ({ key, label, total: settled, settled, open: 0, resolution_sla_pct: sla, resolution_seconds_avg: secs, rating_avg: rating });
export const N5: Handler[] = [shell(ESTHER, 2), (path, q) => {
  if (path === '/tickets/filter-options/') return { trades: [{ id: PLUMBING.id, name: PLUMBING.name }], pending_reasons: [] };
  if (path !== '/analytics/') return undefined;
  if (q.get('group_by') === 'service_item') {
    return { totals: {}, previous: {}, trend: [], breakdown: [
      byIssue(1, 'Leaking tap or pipe', 14, 93, hm(4, 5), 4.8), byIssue(2, 'Blocked toilet, sink or drain', 11, 82, hm(5, 30), 4.6),
      byIssue(3, 'Burst pipe', 4, 75, hm(3, 10), 4.9), byIssue(4, 'No water supply', 5, 60, hm(9, 40), 4.4),
      byIssue(5, 'Water heater not working', 4, 75, hm(12, 5), 4.5),
    ] };
  }
  return {
    totals: figures(38, 84, hm(6, 12), 4.7, 29), previous: figures(31, 76, hm(8, 40), 4.6, 22), breakdown: [],
    trend: ([[9, 8], [11, 10], [10, 9], [12, 11]] as const).map(([total, settled], i) => ({ bucket: `2026-11-0${1 + i * 7}T00:00:00+03:00`, total, settled })),
  };
}];

// ── Esther's My Feedback this month (N6) ──

const N6_ROWS = [
  { id: 1, ticket_no: 'JC-NRB-00042/4', service_item: 'Burst pipe', rating: 5, comment: 'Came within the hour and cleaned up after.', requester: 'Caroline Wafula', facility: 'Main Kitchen', created_at: ago(120) },
  { id: 2, ticket_no: 'TKT-NRB-00179', service_item: 'Leaking tap or pipe', rating: 5, comment: '', requester: 'Peter Kimani', facility: 'Wamalwa', created_at: ago(60 * 24) },
  { id: 3, ticket_no: 'TKT-NRB-00171', service_item: 'No water supply', rating: 3, comment: 'Fixed, but it took two visits.', requester: 'Ann Njeri', facility: 'Hostel B', created_at: ago(60 * 24 * 3) },
  { id: 4, ticket_no: 'TKT-NRB-00166', service_item: 'Broken cistern or flush', rating: 5, comment: 'Very polite.', requester: 'John Otieno', facility: 'Lower Staff Estate', created_at: ago(60 * 24 * 5) },
].map((r) => ({ ...r, campus: 'Nairobi', trade: 'Plumbing', assigned_to: ESTHER, resolved_at: r.created_at }));
export const N6: Handler[] = [shell(ESTHER, 2), (path) => {
  if (path === '/tickets/feedback/summary/') {
    return { count: 29, average: 4.7, commented: 11, stars: stars([22, 5, 1, 1, 0]), rated_pct: null, waiting: { count: 0, oldest_days: null }, trades: [{ trade: 'Plumbing', average: 4.4, count: 64 }] };
  }
  if (path === '/tickets/feedback/') return paged(N6_ROWS as unknown as Ticket[], 29);
  return undefined;
}];
