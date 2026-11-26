import { test, expect } from '@playwright/test';
import { assignTicked, jobRows, login, openSearched, PLUMBING, USERS, raiseTicket, resolveFromSheet, tickJob, uniqueSuffix } from './helpers';

// Assignment is where routing stops being automatic: the HOS reads the ticket,
// picks who does it, and grades its urgency in the same action — a requester
// never sets priority. This drives that end to end, then checks the technician
// actually receives it.

const suffix = uniqueSuffix();
let ticketNo = '';

test.describe.configure({ mode: 'serial' });

test('a requester raises an unassigned ticket', async ({ page }) => {
  await login(page, USERS.requester);
  ({ ticket_no: ticketNo } = await raiseTicket(page, {
    ...PLUMBING,
    description: `ASSIGN ${suffix} — cistern running continuously`,
    where: `Floor 2, Room ${suffix.slice(-3)}`,
  }));
});

test('the HOS assigns it to a technician and sets the priority', async ({ page }) => {
  // Assigning one job is ticking one row: the bulk bar is the only way in.
  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', ticketNo);
  await tickJob(page, ticketNo);
  expect(await assignTicked(page, /Esther/, 'High'), 'assignment must be accepted').toEqual([200]);
  await expect(page.getByRole('status').filter({ hasText: '1 job assigned to Esther' })).toBeVisible();
});

test('the technician receives it, at the priority the HOS set', async ({ page }) => {
  await login(page, USERS.technician);
  await page.goto('/tech/assigned');

  await expect(page.getByText(ticketNo, { exact: false }).first()).toBeVisible({ timeout: 20_000 });
  const row = jobRows(page).filter({ hasText: ticketNo }).first();
  await expect(row).toContainText('High');
  await expect(row).toContainText(/Assigned/i);
});

test('the trail records who assigned it, to whom', async ({ page }) => {
  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', ticketNo);
  await jobRows(page).filter({ hasText: ticketNo }).first().click();

  const sheet = page.getByRole('dialog').first();
  await expect(sheet.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toHaveText(/Assigned$/, { timeout: 20_000 });
  await expect(sheet.getByText('Esther', { exact: false }).first()).toBeVisible();
});

test('the assignee starts the work the HOS handed them', async ({ page }) => {
  // Assigned is not started. Start work moves it on, with no status to pick
  // from a list.
  await login(page, USERS.technician);
  await openSearched(page, '/tech/assigned', ticketNo);
  await jobRows(page).filter({ hasText: ticketNo }).first().click();

  const sheet = page.getByRole('dialog').first();
  const started = page.waitForResponse(
    (r) => r.url().includes('/status/') && r.request().method() === 'POST',
  );
  await sheet.getByRole('button', { name: 'Start work' }).click();
  expect((await started).status(), 'assigned must move to in progress').toBe(200);
  await expect(sheet.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toHaveText(/In Progress$/, {
    timeout: 20_000,
  });
});

test('the assignee resolves it, and the requester closes it', async ({ page }) => {
  // A handed-over ticket gets finished by the person it was handed to. Claiming
  // reaches resolved in ticket-lifecycle.spec.ts; this reaches it down the
  // assigned path, where the status modal offers in_progress -> resolved.
  await login(page, USERS.technician);
  await openSearched(page, '/tech/assigned', ticketNo);
  await jobRows(page).filter({ hasText: ticketNo }).first().click();

  await resolveFromSheet(page, 'Replaced the cistern inlet valve and tested the flush.');

  // Closing is the requester's, not the technician's. Read the row rather than
  // opening the ticket: a resolved job raises the rating prompt over the list.
  await login(page, USERS.requester);
  await openSearched(page, '/user/tickets', ticketNo);
  const row = jobRows(page).filter({ hasText: ticketNo });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row.getByText('Resolved')).toBeVisible();

  await row.getByRole('button', { name: 'Rate & close' }).click();
  const rating = page.getByRole('dialog').filter({ hasText: 'Rate resolution' });
  await rating.getByLabel('5 stars').click();
  await rating.getByRole('button', { name: 'Submit & close ticket' }).click();
  await expect(rating).toBeHidden({ timeout: 20_000 });

  const closedRow = page.getByRole('row').filter({ hasText: ticketNo });
  await expect(closedRow.getByText('Closed')).toBeVisible({ timeout: 20_000 });
});

test('the role routes resolve, and / lands a signed-in user on their own dashboard', async ({ page }) => {
  await login(page, USERS.hos);
  await page.goto('/hos/reports');
  await expect(page.locator('header h1')).toHaveText('Reports');
  await page.goto('/');
  await expect(page).toHaveURL(/\/hos$/);

  await login(page, USERS.manager);
  await page.goto('/director/reports');
  await expect(page.locator('header h1')).toHaveText('Reports');

  await login(page, USERS.technician);
  await page.goto('/');
  await expect(page).toHaveURL(/\/tech$/);
});
