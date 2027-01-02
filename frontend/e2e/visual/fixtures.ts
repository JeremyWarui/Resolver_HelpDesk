import { expect, type Page } from '@playwright/test';
import { DEV } from '../ports.mjs';
import { SHOWN_IN } from '../../src/constants/catalogue';
import type {
  AppNotification, DashboardEnvelope, EscalationStatus, Facility, Gap, HotspotsEnvelope, OverviewEnvelope,
  SessionUser, StandingBy, StandingRow, SystemFeedbackEntry, Technician, Ticket, Trade, User, UserRole,
} from '../../src/types';
import type { FeedbackSummary, TicketFeedbackRow } from '../../src/lib/api/tickets';

// One small, fixed school, served in place of the API, so a screen and its baseline show the same people and
// numbers. Every list of tickets is narrowed here as the server would, so a tab, its count and its rows agree.

const API = `http://localhost:${DEV.api}/api/v1`;
/** A Wednesday at noon, Kenyan time. */
const NOW = new Date('2026-11-25T12:00:00+03:00').getTime();
const HOUR = 60;
const DAY = 24 * HOUR;
/** So many minutes from now; before it when negative. */
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();

const CAMPUSES = ['Nairobi', 'Mombasa', 'Baringo', 'Embu', 'Matuga'].map((name, i) => ({ id: i + 1, name, code: ['NRB', 'MSA', 'BRG', 'EMB', 'MTG'][i], location: '' }));
const SECTIONS = ['Carpentry', 'Masonry', 'Painting', 'Plumbing', 'Electrical'].map((name, i) => ({ id: i + 1, name, code: ['CARP', 'MAS', 'PAINT', 'PLUMB', 'ELEC'][i] }));
const section = (name: string) => SECTIONS.find((s) => s.name === name)!;
const PRIORITIES = ([['Low', 1440, 10080, 11520, 17280], ['Medium', 480, 2880, 3600, 5760], ['High', 120, 720, 1080, 2160], ['Critical', 30, 240, 360, 720]] as const)
  .map(([name, response, resolution, hos, hod], i) => ({ id: i + 1, name, rank: i + 1, response_minutes: response, resolution_minutes: resolution, escalate_to_hos_minutes: hos, escalate_to_hod_minutes: hod }));

let people = 0;
function person(name: string, role: UserRole, campus: number | null, trades: string[] = [], extra: Partial<SessionUser> = {}): SessionUser {
  people += 1;
  return {
    id: people, full_name: name, first_name: name.split(' ')[0], email: `${name.replace(' ', '.').toLowerCase()}@ksg.ac.ke`, role,
    home_campus_id: campus, home_campus_name: CAMPUSES.find((c) => c.id === campus)?.name ?? null, phone: `+2547${String(12_345_678 + people * 101).padStart(8, '0')}`,
    is_active: true, problems: [], last_login: at(-people * 190), trade_ids: trades.map((t) => section(t).id), trade_names: trades, ...extra,
  };
}
const CAROLINE = person('Caroline Wafula', 'user', 1);
const BRIAN = person('Brian Ochieng', 'user', 1);
const IRENE = person('Irene Nduta', 'user', 2);
const ESTHER = person('Esther Wairimu', 'technician', 1, ['Plumbing']);
const ANTHONY = person('Anthony Gitau', 'technician', 1, ['Carpentry', 'Painting']);
const JOHN = person('John Mutiso', 'technician', 1, ['Electrical']);
const MOSES = person('Moses Kariuki', 'technician', 2, ['Plumbing', 'Masonry']);
const NANCY = person('Nancy Atieno', 'technician', 2, ['Electrical']);
const PETER = person('Peter Kimani', 'hos', 1);
const AISHA = person('Aisha Wanjiru', 'hod', 1);
const WANJIKU = person('Wanjiku Kamau', 'manager', null);
const ADMIN = person('System Administrator', 'admin', null);
const FELIX = person('Felix Onyango', 'technician', 5, ['Plumbing'], { is_active: false });
const USERS = [
  CAROLINE, BRIAN, IRENE, ESTHER, ANTHONY, JOHN, MOSES, NANCY, PETER, AISHA, WANJIKU, ADMIN,
  person('Mary Atieno', 'technician', 3, [], { problems: [{ code: 'technician_without_trade', label: 'No section', effect: 'They get no jobs.' }] }),
  person('Samuel Kiptoo', 'hos', 2), person('Henry Mwaura', 'user', 4, [], { last_login: null }), FELIX,
];
/** Who each role's screens are signed in as. */
const AS = { requester: CAROLINE, technician: ESTHER, hos: PETER, manager: WANJIKU, admin: ADMIN };
export type Who = keyof typeof AS;
const ref = (u: SessionUser) => ({ id: u.id, full_name: u.full_name });

const TYPES = ([['hostel', 'Hostel'], ['office_block', 'Office Block'], ['building', 'Building'], ['residential', 'Staff Quarters'], ['grounds', 'Grounds / Field']] as const)
  .map(([code, name], i) => ({ id: i + 1, code, name }));
const place = (id: number, name: string, campus: number, type: number, detail = '', last_used_at: string | null = null): Facility => ({
  id, name, campus, campus_name: CAMPUSES[campus - 1].name, facility_type: TYPES[type].id, facility_type_code: TYPES[type].code, facility_type_name: TYPES[type].name, detail, last_used_at,
});
const FACILITIES = [
  place(1, 'Administration Block', 1, 1, 'Four floors', at(-2 * DAY)), place(2, 'Wamalwa', 1, 0, '120 rooms', at(-5 * DAY)), place(3, 'Mekatilili', 1, 0, '96 rooms'),
  place(4, 'Main Kitchen', 1, 2), place(5, 'Lower Staff Estate', 1, 3, 'Houses 1 to 24'), place(6, 'Sports Field', 1, 4),
  place(7, 'Galana', 2, 0, '64 rooms'), place(8, 'Standby Generator', 2, 2), place(9, 'Tuition Block', 3, 2), place(10, 'Sagana', 4, 0, '40 rooms'), place(11, 'Kaya', 5, 0, '48 rooms'),
];

/** One ticket as a list sends it: where, what, who and how it stands. `due` is minutes from now. */
function ticket(id: number, no: string, issue: string, trade: string, facility: number, room: string, by: SessionUser, status: Ticket['status'], to: SessionUser | null, age: number, due: number, extra: Partial<Ticket> & { pri?: string } = {}): Ticket {
  const { pri = 'Medium', ...rest } = extra;
  const building = FACILITIES[facility - 1];
  const campus = CAMPUSES[building.campus - 1];
  const live = ['open', 'assigned', 'in_progress', 'pending'].includes(status);
  return {
    id, ticket_no: `JC-${campus.code}-${no}`, job_card_no: `JC-${campus.code}-${no.split('/')[0]}`, description: '', status, priority: { name: pri }, current_level: 'technician',
    requester_campus: { id: campus.id, name: campus.name }, trade: section(trade), raised_by: ref(by), assigned_to: to && ref(to),
    clock_started_at: at(-age), resolution_due_at: at(due), paused_at: null, facility: building.name, location_detail: room, new_comments: 0, handover_note: '',
    created_at: at(-age), resolved_at: live ? null : at(-age / 2), rating: null, is_breaching: live && status !== 'pending' && due < 0, service_item: issue, ...rest,
  };
}
const TAP = 'Tap dripping · Hand wash basin';
const TICKETS: Ticket[] = [
  ticket(101, '00042/1', TAP, 'Plumbing', 2, 'Room 12', CAROLINE, 'in_progress', ESTHER, 3 * HOUR, 5 * HOUR, { description: 'Drips all night', handover_note: 'Shut the mains valve first', new_comments: 1 }),
  ticket(102, '00042/2', TAP, 'Plumbing', 2, 'Room 14', CAROLINE, 'assigned', ESTHER, 3 * HOUR, 5 * HOUR, { description: 'Same as room 12', handover_note: 'Shut the mains valve first' }),
  ticket(103, '00042/3', 'Lighting fault · Corridor light', 'Electrical', 2, 'Ground floor', CAROLINE, 'open', null, 3 * HOUR, 21 * HOUR, { description: 'Flickers, then goes off' }),
  ticket(104, '00042/4', 'Key not opening · Door lock', 'Carpentry', 1, 'Office 3', CAROLINE, 'resolved', ANTHONY, 26 * HOUR, 20 * HOUR, { description: 'Key turns but the door stays shut' }),
  ticket(105, '00051/1', 'Blocked · Toilet', 'Plumbing', 3, 'Room 3', BRIAN, 'open', null, 50, 7 * HOUR, { description: 'Water rises when flushed', pri: 'High' }),
  ticket(106, '00051/2', 'No water · Shower', 'Plumbing', 3, 'Room 5', BRIAN, 'open', null, 50, 7 * HOUR, { description: 'None since morning' }),
  ticket(107, '00036/1', 'Roof leaking · Ceiling', 'Masonry', 4, 'Store', BRIAN, 'open', null, 5 * DAY, -2 * DAY, { description: 'Drips on the flour', pri: 'High', current_level: 'hod' }),
  ticket(108, '00037/1', 'Burst pipe · Water pipes', 'Plumbing', 4, 'Under the sink', BRIAN, 'in_progress', ESTHER, 4 * DAY, -1 * DAY, { description: 'Floor is wet', pri: 'Critical', current_level: 'hos' }),
  ticket(109, '00038/1', 'Socket not working · Socket', 'Electrical', 1, 'Office 12', CAROLINE, 'pending', JOHN, 2 * DAY, 1 * DAY, { description: 'Both sockets by the door', pending_reason: 'awaiting_material', pending_reason_display: 'Awaiting material', paused_at: at(-20 * HOUR) }),
  ticket(110, '00033/1', 'Leaking · Kitchen sink', 'Plumbing', 5, 'House 7', CAROLINE, 'pending', ESTHER, 3 * DAY, 1 * DAY, { description: 'Under the sink', pending_reason: 'awaiting_material', pending_reason_display: 'Awaiting material', paused_at: at(-2 * DAY) }),
  ticket(111, '00029/1', 'Peeling paint · Wall', 'Painting', 1, 'Lobby', CAROLINE, 'closed', ANTHONY, 9 * DAY, -4 * DAY, { description: 'Behind the reception desk', rating: 5, pri: 'Low' }),
  ticket(112, '00028/1', 'Broken · Window hinge', 'Carpentry', 2, 'Room 30', BRIAN, 'closed', ANTHONY, 11 * DAY, -5 * DAY, { description: 'Will not shut', rating: 2 }),
  ticket(113, '00027/1', 'Blocked · Kitchen sink', 'Plumbing', 4, 'Cooking area', BRIAN, 'closed', ESTHER, 12 * DAY, -9 * DAY, { description: 'Smells', rating: 4 }),
  ticket(114, '00026/1', TAP, 'Plumbing', 1, 'GF washroom', CAROLINE, 'resolved', ESTHER, 2 * DAY, 1 * HOUR, { description: 'Left tap' }),
  ticket(115, '00061/1', 'No power in room · Power supply', 'Electrical', 8, 'Pump house', IRENE, 'in_progress', NANCY, 2 * DAY, -6 * HOUR, { description: 'Since the storm', pri: 'High', current_level: 'hos' }),
  ticket(116, '00061/2', 'Water running all the time · Toilet', 'Plumbing', 7, 'B-126', IRENE, 'open', null, 2 * DAY, 2 * HOUR, { description: 'Cistern never fills' }),
  ticket(117, '00058/1', 'Plaster damaged · Wall', 'Masonry', 7, 'C-174', IRENE, 'closed', MOSES, 8 * DAY, -3 * DAY, { description: 'By the door', rating: 5, pri: 'Low' }),
  ticket(119, '00063/1', 'Blocked · Toilet', 'Plumbing', 11, 'Room 4', IRENE, 'assigned', FELIX, 30 * HOUR, 20 * HOUR, { description: 'Overflows' }),
  ticket(120, '00063/2', TAP, 'Plumbing', 11, 'Room 9', IRENE, 'in_progress', FELIX, 30 * HOUR, 20 * HOUR),
  ticket(118, '00060/1', 'Cracked · Floor tile', 'Masonry', 9, 'Hall 2', IRENE, 'open', null, 7 * HOUR, 30 * HOUR, { description: 'Three tiles' }),
];

const LIVE = ['open', 'assigned', 'in_progress', 'pending'];
/** The tickets `q` asks for, of those `me` may list, newest first. */
function listed(me: SessionUser, q: URLSearchParams): Ticket[] {
  const scope = (t: Ticket) => (me.role === 'user' || q.get('mine') ? t.raised_by.id === me.id
    : me.role === 'technician' ? t.requester_campus.id === me.home_campus_id && me.trade_ids.includes(t.trade.id)
      : me.role === 'hos' ? t.requester_campus.id === me.home_campus_id : true);
  const status = q.get('status');
  const wants = [
    status && ((t: Ticket) => (status === 'active' ? LIVE : status.split(',')).includes(t.status)),
    q.get('overdue') && ((t: Ticket) => !!t.is_breaching),
    q.get('escalated') && ((t: Ticket) => LIVE.includes(t.status) && t.current_level !== 'technician'),
    q.get('waiting') && ((t: Ticket) => t.status === 'open' || (LIVE.includes(t.status) && t.current_level === 'hos')),
    q.get('assigned_to') && ((t: Ticket) => String(t.assigned_to?.id) === q.get('assigned_to')),
    q.get('trade') && ((t: Ticket) => String(t.trade.id) === q.get('trade')),
    q.get('campus') && ((t: Ticket) => String(t.requester_campus.id) === q.get('campus')),
    q.get('facility') && ((t: Ticket) => String(FACILITIES.find((f) => f.name === t.facility)!.id) === q.get('facility')),
    q.get('search') && ((t: Ticket) => `${t.ticket_no} ${t.service_item} ${t.facility}`.toLowerCase().includes(q.get('search')!.toLowerCase())),
    q.get('resolved_days') && ((t: Ticket) => !!t.resolved_at),
  ].filter((w): w is (t: Ticket) => boolean => !!w);
  return TICKETS.filter((t) => scope(t) && wants.every((w) => w(t))).sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id - b.id);
}
const paged = <T>(all: T[], q = new URLSearchParams()) => {
  const size = Number(q.get('page_size') ?? 20);
  const page = Number(q.get('page') ?? 1);
  return { count: all.length, next: null, previous: null, results: all.slice((page - 1) * size, page * size) };
};

/** One ticket as its pop-up reads it. */
const detail = (t: Ticket, me: SessionUser) => ({
  ...t, contact_phone: '+254712345678', priority: { name: t.priority!.name, resolution_minutes: 2880 }, viewer_is_requester: me.id === t.raised_by.id,
  sla_outcome: t.resolved_at ? 'met' : t.is_breaching ? 'overdue' : null,
});
const logs = (t: Ticket) => {
  const row = (id: number, event_type: string, minutes: number, actor: SessionUser, extra = {}) => ({ id, event_type, actor: ref(actor), created_at: at(minutes), from_value: '', to_value: '', reason: '', level_user: null, ...extra });
  const to = USERS.find((u) => u.id === t.assigned_to?.id);
  return [
    ...(t.resolved_at && to ? [row(4, 'resolved', -40, to, { from_value: 'in_progress', to_value: 'resolved', reason: 'Replaced the washer and tested. No more dripping.' })] : []),
    ...(to ? [
      row(3, 'status_changed', -95, to, { from_value: 'assigned', to_value: 'in_progress' }),
      row(2, 'assigned', -150, PETER, { to_value: to.full_name, reason: t.handover_note }),
    ] : []),
    row(1, 'created', -180, USERS.find((u) => u.id === t.raised_by.id)!),
  ];
};
/** A flat colour photo. */
const photo = (from: string, to: string) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="168" height="120"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="168" height="120" fill="url(#g)"/></svg>`);

/** How one row of a table of figures stands: open now in its parts, then the period's. */
const stands = (key: number, label: string, [waiting, with_technician, on_hold, overdue, total, settled, pct, hours, rating]: number[]): StandingRow => ({
  key, label, waiting, with_technician, on_hold, overdue, open_now: waiting + with_technician + on_hold, total, settled,
  resolution_sla_pct: pct, resolution_seconds_avg: hours * 3600, rating_avg: rating, rating_count: Math.round(settled / 2),
});
const BY_SECTION = [
  stands(1, 'Carpentry', [1, 2, 0, 0, 14, 12, 92, 21, 4.1]), stands(2, 'Masonry', [2, 1, 0, 1, 9, 6, 67, 52, 3.9]), stands(3, 'Painting', [0, 1, 0, 0, 6, 6, 100, 33, 4.7]),
  stands(4, 'Plumbing', [3, 3, 1, 1, 27, 22, 86, 18, 4.5]), stands(5, 'Electrical', [1, 2, 1, 1, 18, 15, 80, 15, 4.3]),
];
const BY_CAMPUS = [
  stands(1, 'Nairobi', [4, 4, 2, 2, 31, 25, 84, 20, 4.4]), stands(2, 'Mombasa', [1, 2, 0, 1, 18, 14, 79, 26, 4.2]), stands(3, 'Baringo', [1, 1, 0, 0, 9, 8, 88, 30, 4.5]),
  stands(4, 'Embu', [1, 1, 0, 0, 8, 7, 86, 24, 4.6]), stands(5, 'Matuga', [0, 1, 0, 0, 8, 7, 100, 19, 4.8]),
];
const TECHNICIANS = USERS.filter((u) => u.role === 'technician' && u.is_active);
const BY_TECHNICIAN = TECHNICIANS.map((t, i) => stands(t.id, t.full_name, [0, [3, 1, 1, 7, 0, 0][i], [1, 0, 1, 0, 0, 0][i], [1, 0, 0, 2, 0, 0][i], 12 - i, 11 - i, 90 - i * 4, 18 + i * 3, 4.6 - i / 10]));
const BY_ISSUE = [TAP, 'Blocked · Toilet', 'Burst pipe · Water pipes', 'Leaking · Kitchen sink'].map((label, i) => stands(401 + i, label, [0, 1, 0, 0, 9 - 2 * i, 8 - 2 * i, 88 - 5 * i, 12 + 6 * i, 4.6 - i / 10]));
const BY_BUILDING = FACILITIES.map((f, i) => ({
  ...stands(f.id, f.name, [i % 2, i % 3, i % 4 === 1 ? 1 : 0, i % 5 === 3 ? 1 : 0, 12 - i, 10 - i, 90 - i, 20, 4.3]),
  top_issue: i < 8 ? { name: [TAP, 'Blocked · Toilet', 'Lighting fault · Corridor light'][i % 3], count: 5 - (i % 5) } : null, last_raised_at: at(-(i + 1) * DAY),
}));
const STANDING: Record<StandingBy, StandingRow[]> = {
  campus: BY_CAMPUS, trade: BY_SECTION, technician: BY_TECHNICIAN, facility: BY_BUILDING, service_item: BY_ISSUE, priority: PRIORITIES.map((p, i) => stands(p.id, p.name, [0, 1, 0, 0, 10, 9, [96, 88, 81, 75][i], 20, 4.3])),
};
const everyCampus = (me: SessionUser) => me.role === 'manager' || me.role === 'admin';
const trend = (days: number, step: number) => Array.from({ length: days }, (_, i) => ({
  start: at((i - days + 1) * step * DAY), raised: [3, 5, 2, 6, 4, 1, 0, 7, 5, 4, 6, 3, 2, 4][i % 14], resolved: [2, 4, 3, 5, 3, 1, 0, 4, 6, 5, 4, 5, 2, 3][i % 14],
}));
const TOTALS = { total: 74, settled: 61, resolution_sla_pct: 85, resolution_seconds_avg: 21 * 3600, rating_avg: 4.4, rating_count: 38 };

const overview = (me: SessionUser, q: URLSearchParams): OverviewEnvelope => ({
  period_label: '27 October to 25 November', target_pct: 80, totals: { ...TOTALS, met: 52, measurable: 61, missed: 9, overdue: 3, on_hold: 2 }, trend: { bucket: 'week', rows: trend(5, 7) },
  tables: me.role === 'technician' ? { service_item: BY_ISSUE } : everyCampus(me) ? { trade: BY_SECTION, ...(!q.get('campus') && { campus: BY_CAMPUS }) } : { trade: BY_SECTION, technician: BY_TECHNICIAN.slice(0, 3) },
});
const dashboard = (me: SessionUser): DashboardEnvelope => ({
  live: { waiting: 7, overdue: 3 }, this_week: { ...TOTALS, total: 19, settled: 16, rating_count: 9 }, last_week: { total: 22, settled: 18, resolution_sla_pct: 82 },
  trend: trend(14, 1), target_pct: 80, table: everyCampus(me) ? BY_CAMPUS : BY_SECTION,
  notes: [
    { kind: 'unassigned', title: '7 tickets have no technician', line: 'The oldest has waited 5 days' },
    { kind: 'overdue_trade', title: 'Plumbing has overdue tickets', line: '1 of 7 open', trade: 4 },
    { kind: 'behind', title: 'Moses Kariuki is behind', line: '2 of 7 jobs overdue' },
    { kind: 'repeat', title: 'Wamalwa keeps needing plumbing', line: '5 jobs in 30 days', facility: 1 },
  ],
  upkeep: me.role !== 'admin' ? null : {
    fixes: [
      { kind: 'left_behind', user: FELIX.id, jobs: 2, title: '2 jobs left behind', line: 'Felix Onyango' }, { kind: 'account', user: 14, title: 'No section', line: 'Mary Atieno' },
      { kind: 'gap', campus: 3, trade: 1, title: 'No Carpentry technician', line: 'Baringo' }, { kind: 'post', campus: 3, role: 'hos', title: 'No HOS', line: 'Baringo' },
    ],
    escalation: { state: 'running', last_run_at: at(-8), every_minutes: 15 }, emails_on: true, issues: 205,
  },
});
const HOTSPOTS: HotspotsEnvelope = {
  period_label: '27 October to 25 November', with_repeats: 3, with_tickets: 9, busiest: { name: 'Wamalwa', campus: 'Nairobi', count: 12 }, most_reported: { name: TAP, count: 17 },
  buildings: FACILITIES.slice(0, 8).map((f, i) => ({ id: f.id, name: f.name, campus: f.campus_name, tickets: 12 - i, top_issue: { name: [TAP, 'Blocked · Toilet'][i % 2], count: 5 - Math.floor(i / 2) } })),
  repeats: [[2, 4, 6], [3, 4, 4], [8, 5, 3]].map(([f, t, count]) => ({ facility: f, building: FACILITIES[f - 1].name, campus: FACILITIES[f - 1].campus_name, trade_id: t, trade: SECTIONS[t - 1].name, count })),
  grid: { types: TYPES.map((t) => t.name), rows: SECTIONS.map((s, i) => ({ trade: s.name, counts: TYPES.map((_, j) => (i * 3 + j * 5) % 11) })) },
};

const SAID = ['Quick and clean work', '', 'It leaks again after two days', 'He explained what was wrong', '', 'Thank you'];
const RATINGS: TicketFeedbackRow[] = SAID.map((comment, i) => ({
  id: 104 + i, ticket_no: `JC-NRB-000${20 + i}/1`, service_item: [TAP, 'Key not opening · Door lock', 'Blocked · Toilet'][i % 3], assigned_to: ref([ESTHER, ANTHONY][i % 2]),
  requester: [CAROLINE, BRIAN][i % 2].full_name, facility: 'Wamalwa', rating: [5, 4, 2, 5, 4, 5][i], comment, created_at: at(-(i * 1.4 + 0.1) * DAY),
}));
const cell = (average: number | null, count: number) => ({ average, count });
const ratingSummary = (me: SessionUser): FeedbackSummary => ({
  count: 38, average: 4.4, low: 3, rated_pct: 62, waiting: 5, stars: [22, 11, 2, 2, 1].map((count, i) => ({ stars: 5 - i, count })),
  ...(me.role !== 'technician' && { technicians: TECHNICIANS.slice(0, 5).map((t, i) => ({ id: t.id, full_name: t.full_name, trade: t.trade_names.join(', '), campus: t.home_campus_name!, count: 12 - 2 * i, average: 4.7 - i * 0.3, low: i })) }),
  ...(everyCampus(me) && { grid: { campuses: CAMPUSES.map((c) => c.name), rows: SECTIONS.map((s, i) => ({ trade: s.name, cells: CAMPUSES.map((_, j) => ((i + j) % 6 === 5 ? cell(null, 0) : cell(3.5 + ((i * 2 + j * 3) % 14) / 10, 1 + ((i * 3 + j * 2) % 9)))), all: cell(4.1 + i / 10, 20) })) } }),
});

const PLACES = SHOWN_IN.map((s) => s.code);
const ISSUES: [string, string, string, number | null][] = [
  ['Tap dripping', 'Hand wash basin', 'Plumbing', 2], ['Tap loose', 'Hand wash basin', 'Plumbing', null], ['Blocked', 'Toilet', 'Plumbing', 3], ['Shower tap leaking', 'Shower', 'Plumbing', 2],
  ['Burst pipe', 'Water pipes', 'Plumbing', 4], ['Lighting fault', 'Corridor light', 'Electrical', 2], ['Socket not working', 'Socket', 'Electrical', 3],
  ['Key not opening', 'Door lock', 'Carpentry', 3], ['Broken', 'Window hinge', 'Carpentry', 1], ['Plaster damaged', 'Wall', 'Masonry', 1], ['Peeling paint', 'Wall', 'Painting', 1],
];
const TRADES: Trade[] = SECTIONS.map((s) => {
  const mine = ISSUES.map((issue, i) => ({ issue, id: 401 + i })).filter(({ issue }) => issue[2] === s.name);
  const items = [...new Set(mine.map(({ issue }) => issue[1]))].map((name, i) => ({ id: s.id * 100 + i, name, shown_in: i % 3 === 2 ? PLACES.slice(0, 2) : PLACES }));
  return {
    ...s, catalogue_items: items,
    items: mine.map(({ issue: [name, item,, priority], id }) => ({ id, name, item, is_active: name !== 'Tap loose', default_priority: priority, jobs_total: id % 3, item_id: items.find((x) => x.name === item)!.id, shown_in: items.find((x) => x.name === item)!.shown_in, asks_description: false })),
  };
});

const message = (id: number, minutes: number, event_type: AppNotification['event_type'], title: string, body: string, extra: Partial<AppNotification> = {}): AppNotification => ({
  id, event_type, title, body, ticket_id: 101, note: '', read: true, created_at: at(-minutes), to_status: null, card_no: null, jobs: [], to_rate: 0, ...extra,
});
const FEED = [
  message(6, 25, 'ticket_resolved', 'JC-NRB-00042 2 jobs have been resolved', 'Wamalwa, Administration Block', {
    read: false, card_no: 'JC-NRB-00042', to_rate: 2, jobs: [{ no: '/4', item: 'Key not opening · Door lock', where: 'Office 3', note: 'Fitted a new cylinder.' }, { no: '/5', item: TAP, where: 'GF washroom', note: '' }],
  }),
  message(5, 95, 'ticket_status_changed', 'JC-NRB-00042/1 Work has started', `${TAP}, Wamalwa, Room 12`, { read: false, to_status: 'in_progress' }),
  message(4, 20 * HOUR, 'ticket_status_changed', 'JC-NRB-00038/1 is on hold', 'Awaiting material · Socket not working, Administration Block, Office 12', { to_status: 'pending', note: 'The socket comes on Friday.' }),
  message(3, 26 * HOUR, 'ticket_assigned', 'JC-NRB-00042 2 jobs have been assigned', 'Wamalwa', { card_no: 'JC-NRB-00042' }),
  message(2, 4 * DAY, 'feedback_replied', 'Your feedback has a reply', 'You said: “Let me rate several at once.”', { ticket_id: null, note: 'Good idea. It is on the list.' }),
];
const OPINIONS: SystemFeedbackEntry[] = ([['problem', 'The list jumps to the top when I go back.', 'new'], ['idea', 'Show the technician’s phone on the ticket.', 'new'], ['praise', 'Much faster than the paper form.', 'answered']] as const).map(([category, text, status], i) => ({
  id: i + 1, category, message: text, page: '/user/tickets', device: i ? 'computer' : 'phone', screenshot_url: null, status, reply: status === 'answered' ? 'Thank you.' : '', replied_at: null,
  created_at: at(-(i * 30 + 1) * HOUR), author_name: [CAROLINE, BRIAN, IRENE][i].full_name, author_role: 'user', author_campus: [CAROLINE, BRIAN, IRENE][i].home_campus_name,
}));
const CHECK: EscalationStatus = {
  state: 'running', interval_minutes: 15, stale_after_minutes: 45,
  runs: [[8, 1, 0], [23, 0, 0], [38, 2, 1]].map(([minutes, to_hos, to_hod], i) => ({ id: 9 - i, scheduled: i !== 1, outcome: 'finished', started_at: at(-minutes), started_by: i === 1 ? ADMIN.full_name : null, to_hos, to_hod, error: '' })),
};
const GAPS: Gap[] = [{ campus_id: 3, campus: 'Baringo', trade_id: 1, trade: 'Carpentry', open: 2 }, { campus_id: 4, campus: 'Embu', trade_id: 3, trade: 'Painting', open: 0 }];

/** What the API answers `me` for `path`. */
function answer(me: SessionUser, path: string, q: URLSearchParams): unknown {
  const mine = <T extends { campus?: number; home_campus_id?: number | null }>(all: T[]) => (everyCampus(me) ? all : all.filter((x) => (x.campus ?? x.home_campus_id) === me.home_campus_id));
  const one = path.match(/^\/tickets\/(\d+)\/(\w*)/);
  if (one) {
    const t = TICKETS.find((x) => x.id === Number(one[1]))!;
    if (one[2] === 'logs') return paged(logs(t));
    if (one[2] === 'comments') return paged(t.assigned_to ? [{ id: 2, author: ref(ESTHER), body: 'Thank you, I have them.', created_at: at(-100) }, { id: 1, author: ref(PETER), body: 'The washers are in the store.', created_at: at(-120) }] : []);
    if (one[2] === 'attachments') return [{ id: 1, original_name: 'tap.jpg', mime_type: 'image/jpeg', url: photo('#78716c', '#a8a29e'), stage: 'before' }];
    return detail(t, me);
  }
  switch (path) {
    case '/auth/me/': return me;
    case '/notifications/': return { results: q.get('unread') ? FEED.filter((n) => !n.read) : FEED, unread_count: 2, has_more: false };
    case '/tickets/': return paged(listed(me, q), q);
    case '/tickets/filter-options/': return { trades: SECTIONS.map(({ id, name }) => ({ id, name })), pending_reasons: [{ value: 'awaiting_material', label: 'Awaiting material' }, { value: 'other', label: 'Other' }] };
    case '/tickets/feedback/': return paged(RATINGS);
    case '/tickets/feedback/summary/': return ratingSummary(me);
    case '/analytics/dashboard/': return dashboard(me);
    case '/analytics/overview/': return overview(me, q);
    case '/analytics/hotspots/': return HOTSPOTS;
    case '/analytics/gaps/': return mine(GAPS.map((g) => ({ ...g, campus: g.campus_id, name: g.campus }))).map(({ name, ...g }) => ({ ...g, campus: name }));
    case '/analytics/standing/': return STANDING[q.get('by') as StandingBy];
    case '/catalog/': return TRADES.map((t) => ({ ...t, items: t.items?.filter((i) => i.is_active) }));
    case '/trades/': return TRADES;
    case '/catalog/counts/': return { 401: 38, 404: 14 };
    case '/facility-types/': return TYPES;
    case '/facilities/': return mine(FACILITIES);
    case '/campuses/': return CAMPUSES;
    case '/priorities/': return PRIORITIES;
    case '/technicians/': return mine(TECHNICIANS).filter((t) => !q.get('campus') || String(t.home_campus_id) === q.get('campus')).map((t): Technician => ({ ...t, role: 'technician', campus_ids: [t.home_campus_id!], active: BY_TECHNICIAN.find((s) => s.key === t.id)!.open_now, primary_campus_name: t.home_campus_name }));
    case '/users/': return USERS as User[];
    case '/system-feedback/': return paged(OPINIONS.filter((o) => !q.get('status') || o.status === q.get('status')));
    case '/escalations/': return CHECK;
    default: return undefined;
  }
}

/** Opens `path` signed in as `who`, or as nobody, once everything it asked for is drawn. */
export async function open(page: Page, who: Who | null, path: string) {
  await page.clock.install({ time: NOW });
  const unanswered: string[] = [];
  if (who) {
    await page.addInitScript((u) => {
      localStorage.setItem('authToken', 'visual-fixture');
      localStorage.setItem('currentUser', JSON.stringify(u));
    }, AS[who]);
  }
  await page.route(`${API}/**`, (route) => {
    const url = new URL(route.request().url());
    const body = who ? answer(AS[who], url.pathname.replace('/api/v1', ''), url.searchParams) : undefined;
    if (body === undefined) unanswered.push(url.pathname);
    return route.fulfill({ json: body ?? [] });
  });
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  await expect(page.getByText(/^Loading/)).toHaveCount(0);
  expect(unanswered, 'the fixtures answer everything the page asks for').toEqual([]);
}

/** Compares what is on screen with its baseline, the pointer and the clock still. */
export async function matches(page: Page, name: string) {
  await page.mouse.move(0, page.viewportSize()!.height - 1);
  // Far enough ahead that a busy machine has not already passed it.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000));
  await expect(page).toHaveScreenshot(`${name}.png`);
}
