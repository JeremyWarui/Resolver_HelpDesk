import { test, expect, type Page } from '@playwright/test';
import { API, CARPENTRY, PLUMBING, apiGet, authHeaders, groupBy, jobCell, jobRows, login, myJobs, raiseCard, tabCount, ticketTab, uniqueSuffix, USERS } from './helpers';

// Two things `tsc` and `npm run build` are both happy with, because neither is
// a type error: a list that silently stops short, and a string built from the
// wrong fields.

/** A setup register's records, without its header row. */
const registerRows = (page: Page, table: string) =>
  page.getByRole('table', { name: table }).locator('[role="row"]').filter({ has: page.getByRole('cell') });

test('the register holds every facility, not just the first server page', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/facilities');
  const facilities = (await apiGet(page, '/facilities/?page_size=1')).count as number;
  expect(facilities, 'the seed registers more than one page').toBeGreaterThan(20);

  // The chip states the count it believes it has; the rows are what it drew.
  const all = page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^All/ });
  await expect(all).toHaveText(`All${facilities}`, { timeout: 20_000 });
  await expect(registerRows(page, 'Facilities')).toHaveCount(facilities);

  // A campus chip narrows to that campus and nothing else.
  const nairobi = page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Nairobi/ });
  const count = Number((await nairobi.innerText()).match(/\d+$/)![0]);
  await nairobi.click();
  await expect(registerRows(page, 'Facilities')).toHaveCount(count);
  expect(count).toBeLessThan(facilities);
});

// The search must match what the Title column renders (`service_item`),
// or a service name plainly visible in the table matches no row. The term is read off a visible row so this does not depend on which
// items the seed dealt out.
test('searching a service name shown in the table finds its row', async ({ page }) => {
  await login(page, USERS.technician);
  await myJobs(page, 'All');

  const firstRow = jobRows(page).first();
  await expect(firstRow).toBeVisible({ timeout: 20_000 });

  // Issue is the third cell, after the tick box and the number.
  const serviceName = (await firstRow.getByRole('cell').nth(2).innerText()).trim();
  expect(serviceName.length, 'need a service name to search for').toBeGreaterThan(0);

  await myJobs(page, 'All', serviceName);
  const matches = jobRows(page);
  await expect(matches.first().getByRole('cell').nth(2)).toHaveText(serviceName);
});

test('a chip filters the register, it never restructures the row', async ({ page }) => {
  await login(page, USERS.admin);
  const row = (table: string, name: string) => registerRows(page, table).filter({ hasText: name }).first();

  await page.goto('/dashboard/facilities');
  // Several campuses have a Standby Generator: Baringo's is the one read under both.
  const generator = () => registerRows(page, 'Facilities').filter({ hasText: 'Standby Generator' }).filter({ hasText: 'Baringo' });
  const facilityAtAll = (await generator().innerText()).trim();
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Baringo/ }).click();
  expect((await generator().innerText()).trim()).toBe(facilityAtAll);

  // Daniel works three trades at Embu; under Embu his row reads as under All.
  await page.goto('/dashboard/technicians');
  await expect(row('Technicians', 'Daniel Kiptoo')).toContainText(/\d/, { timeout: 20_000 });
  const techAtAll = (await row('Technicians', 'Daniel Kiptoo').innerText()).trim();
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Embu/ }).click();
  expect((await row('Technicians', 'Daniel Kiptoo').innerText()).trim()).toBe(techAtAll);
});

test('search and sort on the tickets table reach past the first page', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/tickets');
  const rows = jobRows(page);
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });

  // The oldest ticket, which the default newest-first order puts on a late page.
  const oldest = (await apiGet(page, '/tickets/?ordering=created_at&page_size=1')).results[0].ticket_no;
  const lowest = (await apiGet(page, '/tickets/?ordering=ticket_no&page_size=1')).results[0].ticket_no;

  // A page holds 15 until someone picks another number, and the choice is kept.
  await expect(rows).toHaveCount(15);
  const size = page.getByRole('combobox', { name: 'Tickets per page' });
  await size.click();
  await page.getByRole('option', { name: '25' }).click();
  await expect(rows).toHaveCount(25);
  await page.reload();
  await expect(rows).toHaveCount(25, { timeout: 20_000 });
  await size.click();
  await page.getByRole('option', { name: '10', exact: true }).click();
  await expect(rows).toHaveCount(10);
  await size.click();
  await page.getByRole('option', { name: '15' }).click();
  await expect(rows).toHaveCount(15);

  // From page 2, a search lands on page 1 of its own results.
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText(/^Page 2 of/)).toBeVisible();

  const box = page.getByRole('searchbox', { name: 'Search tickets' });
  await box.fill(oldest);
  await expect(rows).toHaveCount(1, { timeout: 20_000 });
  await expect(jobCell(rows.first())).toHaveText(oldest);
  // One page of results has no pager.
  await expect(page.getByText(/^Page \d+ of/)).toHaveCount(0);

  await box.fill('');
  await expect(async () => expect(await rows.count()).toBeGreaterThan(1)).toPass({ timeout: 20_000 });

  await page.getByRole('columnheader', { name: 'Ticket No' }).getByRole('button').click();
  await expect(jobCell(rows.first())).toHaveText(lowest, { timeout: 20_000 });
});

test('a list that cannot load says so instead of reading as empty, and Try again loads it', async ({ page }) => {
  await login(page, USERS.admin);
  await page.route(/\/tickets\/\?.*page_size=15/, (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto('/dashboard/tickets');
  await expect(page.getByRole('alert')).toContainText('Could not load tickets', { timeout: 20_000 });
  await expect(page.getByText('No tickets yet')).toHaveCount(0);

  await page.unroute(/\/tickets\/\?.*page_size=15/);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(jobRows(page).first()).toBeVisible();
});

test('a page whose last job has moved on gives way to the page before it', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/tickets');
  await expect(jobRows(page).first()).toBeVisible({ timeout: 20_000 });

  // What the server answers for a page past the end.
  await page.route(/\/tickets\/\?.*page=2&page_size=15/, (route) => route.fulfill({ status: 404, json: { detail: 'Invalid page.' } }));
  const asked = page.waitForResponse((r) => r.status() === 404);
  await page.getByRole('button', { name: 'Next' }).click();
  await asked;
  await expect(page.getByText(/^Page 1 of/)).toBeVisible({ timeout: 20_000 });
  await expect(jobRows(page).first()).toBeVisible();
});

// The top bar's box searches the role's ticket table on the server: Ctrl K
// reaches it from any page, and Enter opens the table with the search applied.
test('the top bar search opens the ticket table already searched, from any page', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/facilities');
  const ticketNo = (await apiGet(page, '/tickets/?ordering=created_at&page_size=1')).results[0].ticket_no;

  const box = page.getByRole('search').getByRole('searchbox', { name: 'Search' });
  await expect(box).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(box).toBeFocused();
  await box.fill(ticketNo);
  await box.press('Enter');

  await expect(page).toHaveURL((url) => url.pathname === '/dashboard/tickets' && url.searchParams.get('search') === ticketNo);
  await expect(page.locator('header h1')).toHaveText('Tickets');
  const rows = jobRows(page);
  await expect(rows).toHaveCount(1, { timeout: 20_000 });
  await expect(jobCell(rows.first())).toHaveText(ticketNo);
  // The table's own box takes over: it holds the search, Ctrl K goes to it, and the top bar's is gone.
  const own = page.getByRole('searchbox', { name: 'Search tickets' });
  await expect(own).toHaveValue(ticketNo);
  await expect(box).toBeHidden();
  await page.keyboard.press('Control+k');
  await expect(own).toBeFocused();

  // A search for nothing that exists finds nothing, rather than everything.
  await own.fill('NO-SUCH-TICKET-000');
  await expect(page.getByText('No tickets match')).toBeVisible({ timeout: 20_000 });
  await expect(rows).toHaveCount(0);
});

test('the short ticket columns fit what they hold, and a cut value says the rest on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, USERS.hos);
  await page.goto('/hos/tickets');
  await expect(jobRows(page).first()).toBeVisible({ timeout: 20_000 });

  const report = await page.evaluate(() => {
    const headers = [...document.querySelectorAll<HTMLElement>('[role=columnheader]')];
    const heads = headers.map((h) => (h.textContent ?? '').trim());
    const cutHeads = headers.filter((h) => h.scrollWidth > h.clientWidth + 1).map((h) => h.textContent);
    const rows = [...document.querySelectorAll('[role=row]')].map((r) => [...r.querySelectorAll('[role=cell]')]).filter((c) => c.length === heads.length);
    const cut: string[] = [];
    const untitled: string[] = [];
    for (const cells of rows) cells.forEach((cell, i) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      const over = range.getBoundingClientRect().right - cell.getBoundingClientRect().right > 1;
      const clipped = [...cell.querySelectorAll<HTMLElement>('.truncate')].find((e) => e.scrollWidth > e.clientWidth);
      if (['Ticket No', 'Section', 'Date', 'Priority', 'Status'].includes(heads[i]) && (over || clipped)) cut.push(`${heads[i]}: ${cell.textContent}`);
      if (clipped && clipped.title !== clipped.textContent && !clipped.title.startsWith('Room ')) untitled.push(`${heads[i]}: ${cell.textContent}`);
    });
    return { rows: rows.length, cut, untitled, cutHeads };
  });
  expect(report.rows).toBeGreaterThan(0);
  expect(report.cutHeads, 'every header shows its whole name').toEqual([]);
  expect(report.cut, 'a short column cuts what it holds').toEqual([]);
  expect(report.untitled, 'a cut cell keeps its full text on hover').toEqual([]);
});

for (const [role, base] of [['hos', '/hos'], ['manager', '/director']] as const) test(`on a small laptop the ${role}’s ticket cells sit under their headings and the last column is whole`, async ({ page }) => {
  // A 1280px screen, less a scrollbar.
  await page.setViewportSize({ width: 1263, height: 720 });
  await login(page, USERS[role]);
  await page.goto(`${base}/tickets`);
  await expect(jobRows(page).first()).toBeVisible({ timeout: 20_000 });
  const lefts = (cells: Element[]) => cells.map((c) => Math.round(c.getBoundingClientRect().left));
  const heads = await page.getByRole('columnheader').evaluateAll(lefts);
  expect(await jobRows(page).first().getByRole('cell').evaluateAll(lefts)).toEqual(heads);
  const table = page.getByRole('table', { name: 'Tickets' });
  expect(await table.evaluate((t) => t.parentElement!.scrollWidth <= t.parentElement!.clientWidth), 'nothing runs past the edge').toBe(true);
});

test('the Escalated tab lists the live escalated jobs, each row coloured by the level it reached and saying it', async ({ page }) => {
  await login(page, USERS.hos);
  await page.goto('/hos/tickets');
  await expect(jobRows(page).first()).toBeVisible({ timeout: 20_000 });
  const escalated = (await apiGet(page, '/tickets/?escalated=1&page_size=1')).count as number;
  expect(escalated, 'the seed escalates some live jobs at the HOS campus').toBeGreaterThan(0);

  await ticketTab(page, 'Escalated').click();
  const rows = jobRows(page);
  await expect(rows).toHaveCount(Math.min(escalated, 15), { timeout: 20_000 });
  const levels = await rows.evaluateAll((els) => els.map((e) => [e.getAttribute('data-escalated')!, getComputedStyle(e).backgroundColor, e.querySelector('[role=img]')?.getAttribute('aria-label') ?? '']));
  for (const [level, bg, text] of levels) {
    expect(['hos', 'hod']).toContain(level);
    expect(text, 'the colour is never the only sign').toContain(`Escalated to ${level.toUpperCase()}`);
    expect(bg, 'an escalated row is coloured').not.toMatch(/rgba\(0, 0, 0, 0\)|rgb\(255, 255, 255\)/);
  }

  // Every other job, a finished one too whatever level it reached, keeps the plain row.
  await ticketTab(page, 'All').click();
  const plain = jobRows(page).and(page.locator(':not([data-escalated])')).first();
  await expect(plain).toBeVisible({ timeout: 20_000 });
  expect(await plain.evaluate((e) => getComputedStyle(e).backgroundColor)).toMatch(/rgba\(0, 0, 0, 0\)|rgb\(255, 255, 255\)/);
});

test('a number typed as the table shows it, without its campus, finds its job', async ({ page, request }) => {
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  const shown = job.ticket_no.replace(/^(JC-)[A-Z]+-/, '$1');
  await login(page, USERS.hos);
  await page.goto(`/hos/tickets?search=${encodeURIComponent(shown)}`);
  await expect(jobRows(page)).toHaveCount(1, { timeout: 20_000 });
  await expect(jobCell(jobRows(page).first())).toHaveText(job.ticket_no);
});

test('the filters narrow the list and its counts together, and a cleared filter brings them back', async ({ page, request }) => {
  await raiseCard(request, CARPENTRY, [`Room ${uniqueSuffix()}`]);
  await login(page, USERS.hos);
  await page.goto('/hos/tickets');
  const every = await tabCount(page, 'All');

  await page.getByRole('button', { name: 'Section: all' }).click();
  await page.getByRole('menuitemradio', { name: 'Carpentry' }).click();
  const headers = await authHeaders(request, USERS.hos);
  const options = await (await request.get(`${API}/tickets/filter-options/`, { headers })).json();
  const carpentry = options.trades.find((t: { name: string }) => t.name === 'Carpentry').id;
  const { count } = await (await request.get(`${API}/tickets/?trade=${carpentry}&page_size=1`, { headers })).json();
  expect(count).toBeLessThan(every);
  await expect.poll(() => tabCount(page, 'All')).toBe(count);
  for (const row of await jobRows(page).all()) await expect(row).toContainText('Carpentry');

  await page.getByRole('button', { name: 'Section: Carpentry' }).click();
  await page.getByRole('menuitemradio', { name: 'All' }).click();
  await expect.poll(() => tabCount(page, 'All')).toBe(every);
});

test('grouped by building, a building’s tickets stay together across pages', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/tickets');
  await expect(jobRows(page).first()).toBeVisible({ timeout: 20_000 });
  const headings = page.locator('[role="row"][data-group]');
  await expect(headings).toHaveCount(0);

  const sorted = page.waitForResponse((r) => r.url().includes('ordering=facility__name') && r.url().includes('page_size=15'));
  await groupBy(page, 'Building');
  await sorted;
  const names = async () => (await headings.locator('.font-semibold').allInnerTexts());
  await expect(headings.first()).toBeVisible();
  const first = await names();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText(/^Page 2 of/)).toBeVisible();
  await expect.poll(async () => (await names()).at(-1)).not.toBe(first.at(-1));
  // Only the building a page ends on can carry over to the next.
  const second = await names();
  for (const name of second.slice(1)) expect(first).not.toContain(name);

  // A heading folds its rows away.
  const rows = await jobRows(page).count();
  await headings.first().getByRole('button', { name: /^Collapse / }).click();
  await expect.poll(() => jobRows(page).count()).toBeLessThan(rows);
});

test('the tabs answer the arrow keys', async ({ page }) => {
  await login(page, USERS.hos);
  await page.goto('/hos/tickets');
  await ticketTab(page, 'All').focus();
  await page.keyboard.press('ArrowRight');
  await expect(ticketTab(page, 'Unassigned')).toHaveAttribute('aria-selected', 'true');
  await expect(ticketTab(page, 'Unassigned')).toBeFocused();
});
