import { test, expect } from '@playwright/test';
import { assignTicked, jobRows, login, myJobs, openSearched, PLUMBING, USERS, raiseTicket, resolveFromSheet, setPriority, tickJob, uniqueSuffix } from './helpers';

// Assignment is where routing stops being automatic: the HOS reads the ticket,
// grades its urgency and picks who does it; a requester never sets priority. This drives that end to end, then checks the technician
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
  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', ticketNo);
  await setPriority(page, ticketNo, 'High');
  await tickJob(page, ticketNo);
  expect(await assignTicked(page, /Esther/), 'assignment must be accepted').toEqual([true]);
  await expect(page.getByRole('status').filter({ hasText: '1 ticket assigned to Esther' })).toBeVisible();
});

test('the technician receives it, at the priority the HOS set', async ({ page }) => {
  await login(page, USERS.technician);
  await myJobs(page, 'All', ticketNo);
  const row = jobRows(page).filter({ hasText: ticketNo }).first();
  await expect(row).toContainText(/Assigned/i);
  await row.click();
  await expect(page.getByRole('dialog').first().locator('header')).toContainText('High');
});

test('the trail records who assigned it, to whom', async ({ page }) => {
  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', ticketNo);
  await jobRows(page).filter({ hasText: ticketNo }).first().click();

  const sheet = page.getByRole('dialog').first();
  await expect(sheet.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Assigned', { timeout: 20_000 });
  await expect(sheet.getByText('Esther', { exact: false }).first()).toBeVisible();
});

test('the assignee starts the work the HOS handed them', async ({ page }) => {
  // Assigned is not started. Start work moves it on, with no status to pick
  // from a list.
  await login(page, USERS.technician);
  await myJobs(page, 'All', ticketNo);
  await jobRows(page).filter({ hasText: ticketNo }).first().click();

  const sheet = page.getByRole('dialog').first();
  const started = page.waitForResponse(
    (r) => r.url().includes('/status/') && r.request().method() === 'POST',
  );
  await sheet.getByRole('button', { name: 'Start work' }).click();
  expect((await started).status(), 'assigned must move to in progress').toBe(204);
  await expect(sheet.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Started', {
    timeout: 20_000,
  });
});

test('the assignee resolves it', async ({ page }) => {
  // A handed-over ticket gets finished by the person it was handed to. Claiming
  // reaches resolved in ticket-lifecycle.spec.ts, which also rates it closed;
  // this reaches it down the assigned path.
  await login(page, USERS.technician);
  await myJobs(page, 'All', ticketNo);
  await jobRows(page).filter({ hasText: ticketNo }).first().click();

  await resolveFromSheet(page, 'Replaced the cistern inlet valve and tested the flush.');
});

test('/ lands a signed-in HOS on their own dashboard', async ({ page }) => {
  await login(page, USERS.hos);
  await page.goto('/');
  await expect(page).toHaveURL(/\/hos$/);
});
