import { test, expect, type Page } from '@playwright/test';
import { login, USERS, API, PLUMBING, assignedCard, assignJob, authHeaders, jobRows, raiseCard, settled, uniqueSuffix } from './helpers';

// A technician's queues: their own jobs, and their section's open ones.

const chip = (page: Page, name: string) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name: new RegExp(`^${name}`) });

/** Picks a chip and returns the list request it sends; `page_size=20` tells it from the counts. */
async function pick(page: Page, name: string, param: RegExp): Promise<URL> {
  const list = page.waitForRequest((r) => r.url().includes('/tickets/') && param.test(r.url()) && r.url().includes('page_size=20'));
  await chip(page, name).click();
  return new URL((await list).url());
}

test('My Jobs is the landing page, and Active holds only the technician\'s live work', async ({ page }) => {
  await login(page, USERS.technician);
  await expect(page).toHaveURL(/\/tech$/);
  await expect(page.locator('header h1')).toHaveText('My Jobs');
  await expect(chip(page, 'Active')).toHaveAttribute('aria-pressed', 'true');

  await settled(page);
  for (const row of await jobRows(page).all()) {
    await expect(row).not.toContainText(/Resolved|Closed|Open\b/);
  }
});

test('On hold and Escalated list only the technician\'s own jobs, and Available the free ones', async ({ page }) => {
  await login(page, USERS.technician);

  const held = await pick(page, 'On hold', /status=pending/);
  expect(held.searchParams.get('assigned_to'), 'the held list must be narrowed to the signed-in user, not their whole trade').toBeTruthy();

  const escalated = await pick(page, 'Escalated', /escalated=1/);
  expect(escalated.searchParams.get('assigned_to'), 'escalated is scoped to what the technician holds').toBeTruthy();
  // Every row is theirs, so the Technician column is left out altogether.
  await expect(page.getByRole('columnheader', { name: 'Technician' })).toHaveCount(0);

  const available = await pick(page, 'Available', /status=open/);
  expect(available.searchParams.get('assigned_to'), 'Available lists jobs nobody holds').toBeNull();
});

test('with no active job, My Jobs offers the ones free to claim, with no table heading on a phone', async ({ page, request }) => {
  await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/\/tickets\/\?.*status=active/, (route) => route.fulfill({ json: { count: 0, next: null, previous: null, results: [] } }));
  await login(page, USERS.technician);

  await expect(page.getByText('No active jobs')).toBeVisible();
  await expect(page.getByRole('columnheader')).toHaveCount(0);
  await page.getByRole('button', { name: /^See \d+ available jobs?$/ }).click();
  await expect(chip(page, 'Available')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('list').first()).toBeVisible();
});

test('Section Tickets asks for live work by default', async ({ page }) => {
  await login(page, USERS.technician);
  const listRequest = page.waitForRequest(
    (r) => r.url().includes('/tickets/') && r.url().includes('status=active'),
  );
  await page.getByRole('link', { name: 'Section Tickets' }).click();
  await expect(page).toHaveURL(/\/tech\/section$/);
  await listRequest;
  for (const row of await jobRows(page).all()) {
    await expect(row).not.toContainText(/Resolved|Closed/);
  }
});

test('ticking an assigned job and pressing Start in the bar moves it on', async ({ page, request }) => {
  // Set up: a requester raises a plumbing job, and the HOS assigns it to the technician.
  const techAuth = await authHeaders(request, USERS.technician);
  const hosAuth = await authHeaders(request, USERS.hos);
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  const me = await (await request.get(`${API}/auth/me/`, { headers: techAuth })).json();
  expect((await assignJob(request, hosAuth, job, me.id)).ok).toBeTruthy();

  await login(page, USERS.technician);
  await page.goto(`/tech?search=${encodeURIComponent(job.ticket_no)}`);
  const row = jobRows(page).filter({ hasText: job.ticket_no }).first();
  await expect(row).toContainText('Assigned', { timeout: 20_000 });
  await row.getByRole('checkbox', { name: `Select ${job.ticket_no}` }).click();

  const started = page.waitForResponse((r) => r.url().includes(`/tickets/${job.id}/status/`));
  await page.getByRole('toolbar', { name: 'Bulk actions' }).getByRole('button', { name: 'Start' }).click();
  expect((await started).status()).toBe(204);
  await expect(row).toContainText('In Progress');
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toHaveCount(0);
});

test('a job started from its panel after it was ticked counts as started in the bar', async ({ page, request }) => {
  const techAuth = await authHeaders(request, USERS.technician);
  const hosAuth = await authHeaders(request, USERS.hos);
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  const me = await (await request.get(`${API}/auth/me/`, { headers: techAuth })).json();
  expect((await assignJob(request, hosAuth, job, me.id)).ok).toBeTruthy();

  await login(page, USERS.technician);
  await page.goto(`/tech?search=${encodeURIComponent(job.ticket_no)}`);
  const row = jobRows(page).filter({ hasText: job.ticket_no }).first();
  await page.getByRole('checkbox', { name: `Select ${job.ticket_no}` }).click();
  await row.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start work' }).click();
  await expect(row).toContainText('In Progress');
  await page.keyboard.press('Escape');

  await page.getByRole('toolbar', { name: 'Bulk actions' }).getByRole('button', { name: 'Resolve' }).click();
  await expect(page.getByRole('button', { name: 'Resolve 1 job' })).toBeVisible();
});

test('the technician escalates a job they are working, saying why, and it climbs to the HOS', async ({ page, request }) => {
  const techAuth = await authHeaders(request, USERS.technician);
  const hosAuth = await authHeaders(request, USERS.hos);
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  const me = await (await request.get(`${API}/auth/me/`, { headers: techAuth })).json();
  expect((await assignJob(request, hosAuth, job, me.id)).ok).toBeTruthy();
  expect((await request.post(`${API}/tickets/${job.id}/status/`, { headers: techAuth, data: { status: 'in_progress', reason: 'Started work' } })).ok()).toBeTruthy();

  await login(page, USERS.technician);
  await page.goto(`/tech?job=${job.id}`);
  const panel = page.getByRole('dialog');
  await panel.getByRole('radio', { name: 'Escalate' }).click();
  await panel.getByLabel(/^Why it needs/).fill('The main valve is behind a locked plant room.');
  const escalated = page.waitForResponse((r) => r.url().endsWith(`/tickets/${job.id}/escalate/`));
  await panel.getByRole('button', { name: /^Escalate to/ }).click();
  expect((await escalated).status()).toBe(204);
  await expect(page.getByText(`${job.ticket_no} escalated.`)).toBeVisible();

  const after = await (await request.get(`${API}/tickets/${job.id}/`, { headers: techAuth })).json();
  expect(after.current_level).toBe('hos');
});

test('Hold and Resolve in the bar act on the ticked jobs they apply to, and say what they left alone', async ({ page, request }) => {
  const card = await assignedCard(request, [`Room ${uniqueSuffix()}-1`, `Room ${uniqueSuffix()}-2`], { start: true });
  const [first, second] = card.jobs;
  const techAuth = await authHeaders(request, USERS.technician);
  const read = async (id: number) => (await request.get(`${API}/tickets/${id}/`, { headers: techAuth })).json();

  await login(page, USERS.technician);
  await page.goto(`/tech?search=${encodeURIComponent(card.card_no)}`);
  const bar = page.getByRole('toolbar', { name: 'Bulk actions' });
  await page.getByRole('checkbox', { name: `Select ${first.ticket_no}` }).click();
  await bar.getByRole('button', { name: 'Hold' }).click();
  await expect(page.getByRole('button', { name: 'Hold 1 job' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Waiting for' }).click();
  await page.getByRole('option').first().click();
  await page.getByLabel('Details').fill('Waiting on the store.');
  const holding = page.waitForRequest((r) => r.url().endsWith(`/tickets/${first.id}/status/`));
  await page.getByRole('button', { name: 'Hold 1 job' }).click();
  expect((await holding).postData()).toContain('Waiting on the store.');
  await expect(page.getByText('Put on hold 1 job.')).toBeVisible();
  await expect(bar).toHaveCount(0);
  const held = await read(first.id);
  expect(held.status).toBe('pending');
  expect(held.pending_reason).toBeTruthy();

  // One is on hold now, so Resolve takes the other. Wait for the row to say so.
  await expect(jobRows(page).filter({ hasText: first.ticket_no })).toContainText(/hold/i);
  for (const job of [first, second]) await page.getByRole('checkbox', { name: `Select ${job.ticket_no}` }).click();
  await bar.getByRole('button', { name: 'Resolve' }).click();
  await page.getByLabel('What was done').fill('Replaced the washer.');
  const resolving = page.waitForRequest((r) => r.url().endsWith(`/tickets/${second.id}/status/`));
  await page.getByRole('button', { name: 'Resolve 1 job' }).click();
  expect((await resolving).postData()).toContain('Replaced the washer.');
  await expect(page.getByText('Resolved 1 job.')).toBeVisible();
  await expect(page.getByText('1 left as it was: not in progress, or not yours.')).toBeVisible();
  expect((await read(second.id)).status).toBe('resolved');
  expect((await read(first.id)).status).toBe('pending');
});

test('the Update tab opens on Resolve, and Resolve & next goes to the next job on the card, then off it', async ({ page, request }) => {
  const suffix = uniqueSuffix();
  const card = await assignedCard(request, [`Room ${suffix}-1`, `Room ${suffix}-2`], { start: true });
  const [first, second] = card.jobs;

  await login(page, USERS.technician);
  await page.goto(`/tech?job=${first.id}`);
  const panel = page.getByRole('dialog');
  await expect(panel.getByText(first.ticket_no)).toBeVisible();
  await expect(panel.getByRole('radio', { name: 'Resolve' })).toHaveAttribute('aria-checked', 'true');

  // On the card, the next job is named by its number after the slash and its room.
  await panel.getByLabel('What was done').fill('Replaced the washer and tested.');
  const onward = panel.getByRole('button', { name: /^Resolve & next/ });
  await expect(onward).toContainText(`/2 · Room ${suffix}-2`);
  await expect(panel.getByRole('button', { name: 'Resolve only' })).toBeVisible();
  const resolved = page.waitForResponse((r) => r.url().endsWith(`/tickets/${first.id}/status/`));
  await onward.click();
  expect((await resolved).status()).toBe(204);
  await expect(page).toHaveURL(new RegExp(`job=${second.id}`));
  await expect(panel.getByText(second.ticket_no, { exact: true })).toBeVisible();

  // Nothing is left on the card, so it goes on to another of the technician's active jobs,
  // named by its full number because its card is not the one on screen.
  await panel.getByLabel('What was done').fill('Cleared the trap and tested.');
  await expect(onward).toContainText(/(TKT|JC)-NRB-\d{5}/);
  const label = (await onward.innerText()).match(/(TKT|JC)-NRB-\d{5}(\/\d+)?/)![0];
  expect(label.startsWith(card.card_no), 'a job off this card').toBeFalsy();
  await onward.click();
  await expect(panel.getByText(label, { exact: true })).toBeVisible();
});

test('with no other active job there is no Resolve & next, only Resolve', async ({ page, request }) => {
  const [job] = (await assignedCard(request, [`Room ${uniqueSuffix()}`], { start: true })).jobs;
  const techAuth = await authHeaders(request, USERS.technician);
  const { results } = await (await request.get(`${API}/tickets/?search=${encodeURIComponent(job.ticket_no)}`, { headers: techAuth })).json();
  // The technician's active list is this one job, whatever else the seed dealt them.
  const alone = { count: 1, next: null, previous: null, results: results.filter((t: { id: number }) => t.id === job.id) };
  await page.route(/\/tickets\/\?.*status=active/, (route) => route.fulfill({ json: alone }));
  await login(page, USERS.technician);
  await page.goto(`/tech?job=${job.id}`);
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('radio', { name: 'Resolve' })).toHaveAttribute('aria-checked', 'true');
  await panel.getByLabel('What was done').fill('Tested.');
  await expect(panel.getByRole('button', { name: /^Resolve$/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /Resolve & next/ })).toHaveCount(0);
});
