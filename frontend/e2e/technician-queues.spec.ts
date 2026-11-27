import { test, expect, type Page } from '@playwright/test';
import { login, USERS, API, authHeaders, jobRows, settled } from './helpers';

// My Jobs lists only what is assigned to the technician, which is narrower
// than their server scope: a technician's `scoped_ticket_qs` returns their
// whole (campus, trade) pool. Available alone lists the pool's open jobs.
//
// That narrowing is load-bearing rather than cosmetic. `TicketStatusView`
// lets a technician change status only on tickets assigned to *them*, so a
// move offered on a section-mate's job would answer 403. A spec that only
// checked the list rendered would pass on the broken version, so these assert
// the request itself.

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
  // Set up: the HOS assigns one open plumbing job to the technician.
  const techAuth = await authHeaders(request, USERS.technician);
  const hosAuth = await authHeaders(request, USERS.hos);
  const open = await (await request.get(`${API}/tickets/`, {
    headers: techAuth, params: { status: 'open', page_size: 50 },
  })).json();
  test.skip(!open.results.length, 'nothing open in the technician\'s trades to assign');
  const job = open.results[0];
  const me = await (await request.get(`${API}/auth/me/`, { headers: techAuth })).json();
  const assigned = await request.post(`${API}/tickets/${job.id}/assign/`, {
    headers: hosAuth, data: { assigned_to: me.id },
  });
  expect(assigned.ok()).toBeTruthy();

  await login(page, USERS.technician);
  await page.goto(`/tech?search=${encodeURIComponent(job.ticket_no)}`);
  const row = jobRows(page).filter({ hasText: job.ticket_no }).first();
  await expect(row).toContainText('Assigned', { timeout: 20_000 });
  await row.getByRole('checkbox', { name: `Select ${job.ticket_no}` }).click();

  const started = page.waitForResponse((r) => r.url().includes(`/tickets/${job.id}/status/`));
  await page.getByRole('toolbar', { name: 'Bulk actions' }).getByRole('button', { name: 'Start' }).click();
  expect((await started).status()).toBe(200);
  await expect(row).toContainText('In Progress');
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toHaveCount(0);
});
