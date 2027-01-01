import { readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { PORTS } from './ports.mjs';

// Accounts created by `backend/manage.py seed`. Every seeded user shares one
// password — the SEED_DEFAULT_PASSWORD the seed was run with — so the suite
// takes a single env var rather than one per role:
//
//   E2E_PASSWORD=<seed password> npm run test:e2e
//
// The password is never committed.
//
// Sign-in is by email, and a seeded person's address is their name
// (first.last@ksg.ac.ke) — the role cannot be read off the login, so
// each one is labelled here. `manage.py seed` prints the same list when it
// finishes.
export const USERS = {
  /** System Administrator. */
  admin: 'system.administrator@ksg.ac.ke',
  /** Wanjiku Kamau, the Corporate Director — Administration at every campus. */
  manager: 'wanjiku.kamau@ksg.ac.ke',
  /** Peter Kimani, HOS over Maintenance at Nairobi — assigns and sets priority. */
  hos: 'peter.kimani@ksg.ac.ke',
  /** Aisha Wanjiru, HOD at Nairobi — the HOS's pages, one escalation level up. */
  hod: 'aisha.wanjiru@ksg.ac.ke',
  /** Esther Wairimu, plumbing technician at Nairobi. Pairs with PLUMBING below. */
  technician: 'esther.wairimu@ksg.ac.ke',
  /** Caroline Wafula, at Nairobi (the seed deals requesters round-robin from NRB). */
  requester: 'caroline.wafula@ksg.ac.ke',
  /** Anthony Gitau — Nairobi like the technician above, but Carpentry and
   *  Painting only. The negative case for pairwise (campus AND trade) scope. */
  technicianOtherTrade: 'anthony.gitau@ksg.ac.ke',
} as const;

/** The trade `USERS.technician` is linked to, and one of its catalogue problems, offered at an office block and a hostel. */
export const PLUMBING = { trade: 'Plumbing', item: 'Tap dripping', of: 'Hand wash basin' };

/** A trade `USERS.technicianOtherTrade` holds and `USERS.technician` does not.
 *  Anthony Gitau is (Nairobi, Carpentry) and (Nairobi, Painting); Esther
 *  Wairimu is (Nairobi, Plumbing) only. Routing a ticket through this pair
 *  runs pairwise scope in the direction the other specs do not. */
export const CARPENTRY = { trade: 'Carpentry', item: 'Key not opening', of: 'Door lock' };

/** A Nairobi office block from the seed — the facility dropdown must offer it. */
export const NRB_OFFICE_BLOCK = 'Administration Block';
/** A Nairobi hostel: rooms there split, so "12, 14" is two jobs. */
export const NRB_HOSTEL = 'Wamalwa';

export function seedPassword(): string {
  const password = process.env.E2E_PASSWORD;
  if (!password) {
    throw new Error(
      'E2E_PASSWORD is not set. Export the SEED_DEFAULT_PASSWORD that ' +
        "`backend/manage.py seed` was run with before running the e2e suite.",
    );
  }
  return password;
}

/** A signed-in session as `/auth/login/` answers it, and when it was made. */
interface Session { user: unknown; accessToken: string; at: number }

/** One session per account, shared by every test in this worker. */
const sessions = new Map<string, Session>();

/**
 * Within the access token's fifteen minutes, with room for a test to run, so
 * no page ever refreshes a shared session: a refresh rotates its cookie.
 */
const SESSION_MS = 10 * 60_000;

async function sessionFor(request: APIRequestContext, email: string, fresh: boolean): Promise<Session> {
  const kept = sessions.get(email);
  if (kept && !fresh && Date.now() - kept.at < SESSION_MS) return kept;
  const res = await request.post(`${API}/auth/login/`, { data: { email, password: seedPassword() } });
  expect(res.ok(), `login as ${email}`).toBeTruthy();
  const { user, accessToken } = await res.json();
  const session = { user, accessToken, at: Date.now() };
  sessions.set(email, session);
  return session;
}

/** API calls each page has in flight, and when that last changed, for `settled`. */
const traffic = new WeakMap<Page, { inFlight: number; changed: number }>();

function track(page: Page) {
  if (traffic.has(page)) return;
  const state = { inFlight: 0, changed: Date.now() };
  traffic.set(page, state);
  const api = (r: { url(): string }) => r.url().includes('/api/v1/');
  page.on('request', (r) => { if (api(r)) { state.inFlight += 1; state.changed = Date.now(); } });
  const done = (r: { url(): string }) => { if (api(r)) { state.inFlight = Math.max(0, state.inFlight - 1); state.changed = Date.now(); } };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
}

/** Resolves once a signed-in page has had no API call in flight for 300ms: what it fetched has landed. */
export async function settled(page: Page): Promise<void> {
  const state = traffic.get(page);
  expect(state, 'settled() reads a page signed in with login()').toBeTruthy();
  await expect.poll(() => state!.inFlight === 0 && Date.now() - state!.changed >= 300, { intervals: [100], timeout: 20_000 }).toBe(true);
}

/**
 * Signs `email` in and lands on their home page. The session is made over the
 * API once per account and handed to the page before it loads, so no test
 * types a password; the sign-in form itself is password-reset.spec's.
 *
 * `fresh` makes a session of its own, with its refresh cookie in the page's
 * context, for a test that refreshes it.
 */
export async function login(page: Page, email: string, { fresh = false } = {}): Promise<void> {
  const { user, accessToken } = await sessionFor(page.request, email, fresh);
  // Once per sign-in: a later page load, or a sign-out, is left alone.
  const once = `${email} ${Date.now()}`;
  await page.addInitScript(({ user, accessToken, once }) => {
    if (sessionStorage.getItem('e2e-signed-in') === once) return;
    sessionStorage.setItem('e2e-signed-in', once);
    localStorage.setItem('authToken', accessToken);
    localStorage.setItem('currentUser', JSON.stringify(user));
  }, { user, accessToken, once });
  track(page);
  await page.goto('/');
  // Roles land on different paths: admin on /dashboard, everyone else on their own prefix.
  await page.waitForURL((url) => url.pathname !== '/' && !url.pathname.startsWith('/login'));
}

/** Unique suffix so a failed earlier run's leftovers never collide. */
export function uniqueSuffix(): string {
  return Date.now().toString(36);
}

/** The e2e backend's API, from e2e/backend.mjs. */
export const API = `http://localhost:${PORTS.api}/api/v1`;

/** GET `path` under the API as whoever this page is signed in as. */
export async function apiGet<T = any>(page: Page, path: string): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return page.evaluate(async (url) => {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` } });
    return r.json();
  }, `${API}${path}`);
}

/** The access token this signed-in page is using, for a request made outside it. */
export async function bearer(page: Page): Promise<string> {
  const token = await page.evaluate(() => localStorage.getItem('authToken'));
  expect(token, 'the signed-in page must hold an access token').toBeTruthy();
  return token as string;
}

/** The headers that carry `email`'s session, for a request made outside any page. */
export async function authHeaders(request: APIRequestContext, email: string): Promise<{ Authorization: string }> {
  return { Authorization: `Bearer ${(await sessionFor(request, email, false)).accessToken}` };
}

/** An issue as the request sheet takes it: its row number, the fault, the room or rooms, and a word on it. */
type IssueLine = [n: number, issue: string, rooms: string, description?: string];

/**
 * Fills facility block `nth` of a kind of work on the request sheet, as a
 * person would: the facility picked from the one search field, then each
 * issue. The location field is labelled by the facility's type.
 */
export async function fillFacility(page: Page, section: Locator, nth: number, facility: string, issues: IssueLine[]) {
  await section.getByRole('button', { name: 'Facility', exact: true }).nth(nth).click();
  await page.getByRole('combobox', { name: 'Facility' }).fill(facility);
  await page.getByRole('option').filter({ has: page.getByText(facility, { exact: true }) }).click();
  for (const [i, [n, issue, where, description]] of issues.entries()) {
    if (i > 0) await section.getByRole('button', { name: 'Add issue' }).nth(nth).click();
    await pickIssue(page, section, n, issue);
    await section.getByRole('textbox', { name: new RegExp(`^(Room|Office|Area|Tenant|Item|Spot) for row ${n}$`) }).fill(where);
    if (description) await section.getByRole('textbox', { name: `Description for row ${n}` }).fill(description);
  }
}

/** Picks `problem` for row `n` as a person would: opens the issue field, types it, and takes its option, under `item` when given. */
export async function pickIssue(page: Page, section: Locator, n: number, problem: string, item?: string) {
  await section.getByRole('button', { name: `Issue for row ${n}`, exact: true }).click();
  await page.getByRole('combobox', { name: `Issue for row ${n}` }).fill(problem);
  // An option reads "Problem · Item"; an issue from before the catalogue has no item.
  const options = page.getByRole('option').filter({ hasText: item ? `${problem} · ${item}` : problem });
  await options.first().click();
}

/** Opens the request sheet and adds a kind of work to it; returns its section. */
export async function startRequest(page: Page, trade: string): Promise<Locator> {
  await page.getByRole('button', { name: 'New Ticket' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'New Ticket' });
  const phone = (page.viewportSize()?.width ?? 1440) < 640;
  await sheet.getByRole('button', { name: phone ? trade : `Add ${trade}`, exact: true }).click();
  return sheet.getByRole('region', { name: trade });
}

/** Reviews and sends what the sheet holds, a new card or jobs added to one; returns what the server answered. */
export async function sendRequest(page: Page): Promise<{ card_no: string; jobs: { id: number; ticket_no: string }[] }> {
  const phone = (page.viewportSize()?.width ?? 1440) < 640;
  await page.getByRole('dialog').getByRole('button', { name: phone ? 'Review' : 'Review and submit', exact: true }).click();
  const created = page.waitForResponse(
    (r) => /\/job-cards\/([^/]+\/jobs\/)?$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST' && r.ok(),
  );
  await page.getByRole('dialog').getByRole('button', { name: /^(Send \d+ jobs?|Add \d+ jobs? to the card)$/ }).click();
  const body = await (await created).json();
  await expect(page.getByRole('dialog', { name: 'Request sent' })).toBeVisible();
  return body;
}

/** Raise one job, on a card of its own, as whoever is signed in, at an office in
 *  Nairobi. Returns what the server answered for the job: its number and id. */
export async function raiseTicket(
  page: Page,
  { trade, item, description, where, beforeReview }: {
    trade: string; item: string; description: string; where: string;
    /** Runs with the job written, before it is reviewed. */
    beforeReview?: (sheet: Locator) => Promise<void>;
  },
): Promise<{ ticket_no: string; id: number }> {
  const section = await startRequest(page, trade);
  await fillFacility(page, section, 0, NRB_OFFICE_BLOCK, [[1, item, where, description]]);
  await beforeReview?.(page.getByRole('dialog'));
  const card = await sendRequest(page);
  expect(card.jobs?.[0]?.ticket_no, 'the backend must allocate a ticket number').toBeTruthy();
  await page.keyboard.press('Escape');
  return card.jobs[0];
}

/** As the technician, with the job's panel open on a job under way: resolve it with `note`. */
export async function resolveFromSheet(page: Page, note: string): Promise<void> {
  const panel = page.getByRole('dialog').first();
  await expect(panel.getByRole('radio', { name: 'Resolve' })).toHaveAttribute('aria-checked', 'true');
  await panel.getByLabel('What was done').fill(note);
  const saved = page.waitForResponse((r) => r.url().includes('/status/') && r.request().method() === 'POST');
  await panel.getByRole('button', { name: /^Resolve( only)?$/ }).click();
  expect((await saved).status(), 'in progress must move to resolved').toBe(204);
  await expect(panel.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Resolved');
}

/** Where e2e/backend.mjs has Django write each email, one file per send. */
const MAIL_DIR = join(tmpdir(), `resolver-e2e-mail-${PORTS.api}`);

/** The newest password reset link emailed to `email`, or null if none was sent. */
export function latestResetLink(email: string): string | null {
  let files: string[];
  try {
    files = readdirSync(MAIL_DIR).map((f) => join(MAIL_DIR, f));
  } catch {
    return null;
  }
  files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const file of files) {
    for (const raw of readFileSync(file, 'utf-8').split(/^-{70,}$/m).reverse()) {
      if (!new RegExp(`^To: ${email}$`, 'mi').test(raw)) continue;
      // Decoded as a mail client would: the body is quoted-printable, so `=` is
      // written `=3D` and a long link wraps with a trailing `=`.
      const message = raw.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      const link = message.match(/https?:\/\/\S+\/reset-password\?uid=[\w-]+&token=[\w-]+/);
      if (link) return link[0];
    }
  }
  return null;
}

/** Every job row in the ticket table on screen; a job card's header row is not one. */
export const jobRows = (page: Page) => page.locator('[role="row"][data-job]');

/** Opens a ticket list already searched for `q`, as the top bar's search leaves it. */
export async function openSearched(page: Page, path: string, q: string): Promise<void> {
  await page.goto(`${path}?search=${encodeURIComponent(q)}`);
  await expect(jobRows(page).filter({ hasText: q }).first()).toBeVisible({ timeout: 20_000 });
}

/** The technician's My Jobs on one of its chips, searched for `q` when given, with that job's row shown. */
export async function myJobs(page: Page, chip: 'Active' | 'Available' | 'On hold' | 'Escalated' | 'All my jobs', q?: string): Promise<void> {
  await page.goto(q ? `/tech?search=${encodeURIComponent(q)}` : '/tech');
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: new RegExp(`^${chip}`) }).click();
  if (q) await expect(jobRows(page).filter({ hasText: q }).first()).toBeVisible({ timeout: 20_000 });
}

/** Ticks a job in the table; the bulk bar appears with it. */
export async function tickJob(page: Page, ticketNo: string): Promise<Locator> {
  await page.getByRole('checkbox', { name: `Select ${ticketNo}` }).click();
  return page.getByRole('toolbar', { name: 'Bulk actions' });
}

/** Assigns the ticked jobs from the bulk bar; returns whether each was assigned, in order, as the server answered. */
export async function assignTicked(page: Page, technician: RegExp, priority?: string): Promise<boolean[]> {
  const bar = page.getByRole('toolbar', { name: 'Bulk actions' });
  await bar.getByRole('combobox', { name: 'Assign to' }).click();
  await page.getByRole('option', { name: technician }).click();
  if (priority) {
    await bar.getByRole('combobox', { name: 'Priority' }).click();
    await page.getByRole('option', { name: priority, exact: true }).click();
  }
  const answered = page.waitForResponse((r) => r.url().endsWith('/tickets/bulk-assign/') && r.request().method() === 'POST');
  await bar.getByRole('button', { name: /^Assign \d+ jobs?$/ }).click();
  const response = await answered;
  expect(response.status(), 'the bulk assign must be answered').toBe(200);
  await expect(page.getByRole('status').filter({ hasText: / assigned to / })).toBeVisible({ timeout: 20_000 });
  return ((await response.json()).jobs as { ok: boolean }[]).map((j) => j.ok);
}

/** A row's job number cell, wherever the row's tick box puts it. */
export const jobCell = (row: Locator) => row.getByRole('cell').filter({ hasText: /^(TKT|JC)-/ }).first();

/** Raises a job card, one job per room, and returns its number and its jobs. The requester sends it unless `sender` says who. */
export async function raiseCard(request: APIRequestContext, trade: { trade: string; item: string }, rooms: string[], sender: string = USERS.requester) {
  const headers = await authHeaders(request, sender);
  const catalog = await (await request.get(`${API}/catalog/`, { headers })).json();
  const item = catalog.results.find((t: { name: string }) => t.name === trade.trade)
    .items.find((i: { name: string }) => i.name === trade.item);
  const places = await (await request.get(`${API}/facilities/`, { headers })).json();
  const facility = places.results.find((f: { name: string }) => f.name === NRB_OFFICE_BLOCK).id;
  const res = await request.post(`${API}/job-cards/`, {
    headers,
    data: { jobs: rooms.map((detail) => ({ service_item: item.id, description: `E2E ${detail}`, location: { facility, detail } })) },
  });
  expect(res.status(), 'the card must be raised').toBe(201);
  return (await res.json()) as { card_no: string; jobs: { id: number; ticket_no: string }[] };
}

/** Raises a card of plumbing jobs, one per room, assigned to the technician, and started if asked. */
export async function assignedCard(
  request: APIRequestContext,
  rooms: string[],
  { start = false, note, sender }: { start?: boolean; note?: string; sender?: string } = {},
) {
  const technician = await authHeaders(request, USERS.technician);
  const hos = await authHeaders(request, USERS.hos);
  const card = await raiseCard(request, PLUMBING, rooms, sender);
  const me = await (await request.get(`${API}/auth/me/`, { headers: technician })).json();
  for (const job of card.jobs) {
    expect((await assignJob(request, hos, job, me.id, { note })).ok).toBeTruthy();
    if (start) expect((await request.post(`${API}/tickets/${job.id}/status/`, { headers: technician, data: { status: 'in_progress' } })).ok()).toBeTruthy();
  }
  return card;
}

/** How long a bulk assign holds its messages back for its undo. Mirrors `UNDO_SECONDS` in `tickets/lifecycle.py`. */
const UNDO_MS = 10_000;

/**
 * The HOS hands one job to a technician through bulk assign, as the table
 * does; returns what became of it. With `messages`, waits out the undo
 * window so the messages it sent have arrived.
 */
export async function assignJob(
  request: APIRequestContext,
  hos: { Authorization: string },
  job: { id: number },
  technician: number,
  { note, messages = false }: { note?: string; messages?: boolean } = {},
): Promise<{ ok: boolean; reason?: string }> {
  const res = await request.post(`${API}/tickets/bulk-assign/`, {
    headers: hos,
    data: { jobs: [{ id: job.id, holder: null }], assigned_to: technician, ...(note ? { note } : {}) },
  });
  expect(res.ok(), 'the bulk assign must answer').toBeTruthy();
  const [result] = (await res.json()).jobs;
  if (messages) await new Promise((done) => setTimeout(done, UNDO_MS + 500));
  return result;
}

/** Jobs on one card, one a room, worked by the plumbing technician and waiting for `sender` to rate them. */
export async function resolvedCard(request: APIRequestContext, rooms: string[], sender: string = USERS.requester) {
  const card = await assignedCard(request, rooms, { start: true, sender });
  const headers = await authHeaders(request, USERS.technician);
  for (const job of card.jobs) {
    const moved = await request.post(`${API}/tickets/${job.id}/status/`, { headers, data: { status: 'resolved', reason: 'Replaced the washer.' } });
    expect(moved.ok(), 'the job is resolved').toBeTruthy();
  }
  return card;
}
