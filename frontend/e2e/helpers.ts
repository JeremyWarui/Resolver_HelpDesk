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

/** One row of the New Ticket form, as a person fills it: the building and the issue found by typing. */
interface RowFill { building?: string; issue?: string; /** The thing the issue is on, when its name alone is not enough. */ of?: string; where?: string; description?: string }

/** The cells of row `n`. The place is labelled by the building's type. */
export const rowCells = (page: Page, n: number) => ({
  building: page.getByRole('combobox', { name: `Building, row ${n}`, exact: true }),
  issue: page.getByRole('combobox', { name: `Issue, row ${n}`, exact: true }),
  section: page.getByRole('combobox', { name: `Section, row ${n}`, exact: true }),
  where: page.getByRole('textbox', { name: new RegExp(`^(Room|Office|Area|Tenant|Item|Spot|Room/Area), row ${n}$`) }),
  description: page.getByRole('textbox', { name: `Description, row ${n}`, exact: true }),
});

/** Fills row `n`, adding it first when the form does not have it yet. Hostel rooms named together become rows once the cell is left. */
export async function fillRow(page: Page, n: number, { building, issue, of, where, description }: RowFill) {
  const cells = rowCells(page, n);
  const add = page.getByRole('button', { name: 'Add row' });
  await expect(add).toBeVisible();
  if (await cells.building.count() === 0) await add.click();
  if (building) {
    // A click lists every building, so the one already there can be picked again.
    await cells.building.click();
    await cells.building.fill(building);
    await page.getByRole('option').filter({ has: page.getByText(building, { exact: true }) }).first().click();
  }
  if (issue) {
    await cells.issue.fill(issue);
    // An option reads "Problem · Item"; an issue from before the catalogue has no item.
    await page.getByRole('option').filter({ hasText: of ? `${issue} · ${of}` : issue }).first().click();
  }
  if (description) await cells.description.fill(description);
  if (where) await cells.where.fill(where);
}

/** Opens the New Ticket page from the page's own button. */
export async function startRequest(page: Page) {
  await page.getByRole('button', { name: 'New Ticket' }).first().click();
  await expect(page.locator('header h1')).toHaveText('New Ticket');
}

/** Sends what the form holds, a new card or jobs added to one; returns what the server answered, with the confirmation still open. */
export async function sendRequest(page: Page): Promise<{ card_no: string; jobs: { id: number; ticket_no: string }[] }> {
  const created = page.waitForResponse(
    (r) => /\/job-cards\/([^/]+\/jobs\/)?$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST' && r.ok(),
  );
  await page.getByRole('button', { name: /^Send (ticket|\d+ tickets)$/ }).click();
  const body = await (await created).json();
  await expect(page.getByRole('dialog', { name: /sent$/ })).toContainText(body.card_no);
  return body;
}

/** Raise one job, on a card of its own, as whoever is signed in, at an office in
 *  Nairobi. Returns what the server answered for the job: its number and id. */
export async function raiseTicket(
  page: Page,
  { item, of, description, where, beforeSend }: {
    item: string; of: string; description: string; where: string;
    /** Runs with the job written, before it is sent. */
    beforeSend?: () => Promise<void>;
  },
): Promise<{ ticket_no: string; id: number }> {
  await startRequest(page);
  await fillRow(page, 1, { building: NRB_OFFICE_BLOCK, issue: item, of, where, description });
  await beforeSend?.();
  const card = await sendRequest(page);
  expect(card.jobs?.[0]?.ticket_no, 'the backend must allocate a ticket number').toBeTruthy();
  await page.getByRole('button', { name: 'Done' }).click();
  return card.jobs[0];
}

/** The ticket open over the page. */
export const ticketPopup = (page: Page) => page.getByRole('dialog').first();

/** Waits for the open ticket to read `status` beside its number. */
export const expectStatus = (page: Page, status: string) =>
  expect(ticketPopup(page).locator('header').getByText(status, { exact: true })).toBeVisible({ timeout: 20_000 });

/** As the technician, with their own job open and under way: resolves it with `note`. */
export async function resolveOpen(page: Page, note: string): Promise<void> {
  const popup = ticketPopup(page);
  await popup.getByLabel('What was done').fill(note);
  const saved = page.waitForResponse((r) => r.url().includes('/status/') && r.request().method() === 'POST');
  await popup.getByRole('button', { name: 'Resolve', exact: true }).click();
  expect((await saved).status(), 'in progress must move to resolved').toBe(204);
  await expectStatus(page, 'Resolved');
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

/** Every record's row in the tables on screen; a group's heading is not one. */
export const jobRows = (page: Page | Locator) => page.locator('tr[data-row]');

/** Opens a ticket list already searched for `q`, as the top bar's search leaves it. */
export async function openSearched(page: Page, path: string, q: string): Promise<void> {
  await page.goto(`${path}?search=${encodeURIComponent(q)}`);
  await expect(jobRows(page).filter({ hasText: q }).first()).toBeVisible({ timeout: 20_000 });
}

/** A tab above a ticket table, by the words before its count. */
export const ticketTab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}( \\(\\d+\\))?$`) });

/** Gathers the ticket table's rows under what the Group by menu offers. */
export async function groupBy(page: Page, by: 'Nothing' | 'Job card' | 'Building' | 'Section'): Promise<void> {
  await page.getByRole('button', { name: /^Group by:/ }).click();
  await page.getByRole('menuitemradio', { name: by }).click();
  await expect(page.getByRole('button', { name: `Group by: ${by}` })).toBeVisible();
}

/** One of the two tables on the technician's first page. */
export const jobTable = (page: Page, name: 'My jobs' | 'Free to claim') => page.locator(`table[aria-label="${name}"]`);

/** Opens the technician's first page and returns a ticket's row in one of its tables, once it shows. */
export async function findJob(page: Page, name: 'My jobs' | 'Free to claim', ticketNo: string): Promise<Locator> {
  await page.goto('/tech');
  const row = jobRows(jobTable(page, name)).filter({ hasText: ticketNo });
  await expect(row).toBeVisible({ timeout: 20_000 });
  return row;
}

/** Ticks a job in the table; the strip of actions appears with it. */
export async function tickJob(page: Page, ticketNo: string): Promise<Locator> {
  await page.getByRole('checkbox', { name: `Select ${ticketNo}` }).click();
  return page.getByRole('toolbar', { name: 'Bulk actions' });
}

/** Opens the assign dialog for the ticked jobs. */
export async function openAssign(page: Page): Promise<Locator> {
  await page.getByRole('toolbar', { name: 'Bulk actions' }).getByRole('button', { name: /^Assign \d+ tickets?$/ }).click();
  return page.getByRole('dialog', { name: /^Assign \d+ tickets?$/ });
}

/** Assigns the ticked jobs, all of one section, to one technician; returns whether each was assigned, in order, as the server answered. */
export async function assignTicked(page: Page, technician: RegExp): Promise<boolean[]> {
  const dialog = await openAssign(page);
  // One job has only its own row; several have a line that gives them all to one person.
  const everyone = dialog.getByRole('combobox', { name: /^Assign every / });
  await dialog.getByRole('combobox').first().waitFor();
  await ((await everyone.count()) ? everyone : dialog.getByRole('combobox')).click();
  await page.getByRole('option', { name: technician }).click();
  const answered = page.waitForResponse((r) => r.url().endsWith('/tickets/bulk-assign/') && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: /^Assign \d+ tickets?$/ }).click();
  const response = await answered;
  expect(response.status(), 'the bulk assign must be answered').toBe(200);
  await expect(page.getByRole('status').filter({ hasText: / assigned to / })).toBeVisible({ timeout: 20_000 });
  return ((await response.json()).jobs as { ok: boolean }[]).map((j) => j.ok);
}

/** Sets a job's priority from its own row. */
export async function setPriority(page: Page, ticketNo: string, priority: string): Promise<void> {
  await page.getByRole('combobox', { name: `Priority of ${ticketNo}` }).click();
  const saved = page.waitForResponse((r) => r.url().endsWith('/priority/') && r.request().method() === 'POST');
  await page.getByRole('option', { name: priority, exact: true }).click();
  expect((await saved).status(), 'the priority must be saved').toBe(204);
  await expect(page.getByRole('combobox', { name: `Priority of ${ticketNo}` })).toHaveText(priority);
}

/** A row's ticket number cell, wherever the row's tick box puts it. */
export const jobCell = (row: Locator) => row.getByRole('cell').filter({ hasText: /^(TKT|JC)-/ }).first();

/** Chooses in a form's dropdown. */
export async function choose(page: Page, within: Locator, label: string, option: string | RegExp): Promise<void> {
  await within.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, ...(typeof option === 'string' ? { exact: true } : {}) }).first().click();
}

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
    data: { jobs: [{ id: job.id, holder: null, assigned_to: technician }], ...(note ? { note } : {}) },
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
