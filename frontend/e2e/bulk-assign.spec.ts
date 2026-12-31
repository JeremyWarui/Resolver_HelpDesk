import { test, expect } from '@playwright/test';
import {
  API, CARPENTRY, PLUMBING, USERS, assignJob, assignTicked, authHeaders, jobRows, login, openSearched, raiseCard, settled, uniqueSuffix,
} from './helpers';

// The bulk bar is the one place to act on many jobs: tick a job card's header
// and its jobs go to one technician together, with an Undo while its window
// is open. Each job is still its own ticket, so one that someone else took
// first is left alone and said so.

test.describe.configure({ mode: 'serial' });

test('ticking a job card’s header assigns every job on it to one technician', async ({ page, request }) => {
  const suffix = uniqueSuffix();
  const card = await raiseCard(request, PLUMBING, [`Room ${suffix}-1`, `Room ${suffix}-2`, `Room ${suffix}-3`]);

  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', card.card_no);

  // The group header counts the whole card and ticks all of it at once.
  const header = page.locator('[role="row"][data-group]').filter({ hasText: card.card_no });
  await expect(header).toContainText('3 jobs');
  await expect(header).toContainText('0/3 done');
  await header.getByRole('checkbox', { name: `Select all on ${card.card_no}` }).click();
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toContainText('3 selected');

  expect(await assignTicked(page, /Esther Wairimu/), 'every job must be accepted').toEqual([true, true, true]);
  const toast = page.getByRole('status').filter({ hasText: 'assigned to Esther Wairimu' });
  await expect(toast).toContainText('3 jobs assigned to Esther Wairimu');

  for (const job of card.jobs) {
    await expect(jobRows(page).filter({ hasText: job.ticket_no })).toContainText('Esther Wairimu', { timeout: 20_000 });
  }
});

test('Undo puts every job on the card back as it was', async ({ page, request }) => {
  const suffix = uniqueSuffix();
  const card = await raiseCard(request, PLUMBING, [`Room ${suffix}-1`, `Room ${suffix}-2`]);

  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', card.card_no);
  await page.getByRole('checkbox', { name: `Select all on ${card.card_no}` }).click();
  expect(await assignTicked(page, /Esther Wairimu/)).toEqual([true, true]);

  // An undo that does not get through says so, and can be tried again while its window lasts.
  await page.route('**/tickets/bulk-assign/undo/', (route) => route.abort(), { times: 1 });
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Could not undo it.')).toBeVisible();

  const undone = page.waitForResponse((r) => r.url().endsWith('/tickets/bulk-assign/undo/'));
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  expect((await undone).status()).toBe(204);

  const hos = await authHeaders(request, USERS.hos);
  for (const job of card.jobs) {
    const now = await (await request.get(`${API}/tickets/${job.id}/`, { headers: hos })).json();
    expect([now.status, now.assigned_to]).toEqual(['open', null]);
  }

  // The job's trail says the assignment was undone.
  await page.goto(`/hos/tickets?job=${card.jobs[0].id}`);
  const panel = page.getByRole('dialog');
  await panel.getByRole('tab', { name: 'Activity' }).click();
  await expect(panel.getByRole('list', { name: 'Activity' }).getByText(/undid the assignment to Esther Wairimu$/)).toBeVisible();
});

test('ticking jobs from two sections says to pick from one', async ({ page, request }) => {
  const cards = [await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`]), await raiseCard(request, CARPENTRY, [`Room ${uniqueSuffix()}`])];
  await login(page, USERS.hos);
  await page.goto('/hos/tickets?show=open');
  for (const card of cards) await page.getByRole('checkbox', { name: `Select ${card.jobs[0].ticket_no}` }).click();

  const bar = page.getByRole('toolbar', { name: 'Bulk actions' });
  await expect(bar.getByRole('combobox', { name: 'Assign to' })).toHaveText('Pick jobs from one section at a time');
  await expect(bar.getByRole('button', { name: 'Assign 2 jobs' })).toBeDisabled();
});

test('a job someone else took since the list loaded is left alone, and can be assigned anyway', async ({ page, request }) => {
  const suffix = uniqueSuffix();
  const card = await raiseCard(request, CARPENTRY, [`Room ${suffix}-1`, `Room ${suffix}-2`]);
  const [first, second] = card.jobs;

  await page.clock.install();
  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', card.card_no);
  await page.getByRole('checkbox', { name: `Select all on ${card.card_no}` }).click();

  // Meanwhile the other Nairobi carpenter is handed the second job.
  const hos = await authHeaders(request, USERS.hos);
  const carpenters = await (await request.get(`${API}/technicians/`, { headers: hos })).json();
  const rows = (Array.isArray(carpenters) ? carpenters : carpenters.results) as { id: number; full_name: string; email: string; trade_names: string[]; campus_ids: number[] }[];
  const other = rows.find((t) => t.trade_names.includes('Carpentry') && t.email !== USERS.technicianOtherTrade)!;
  expect(other, 'the seed staffs a second Nairobi carpenter').toBeTruthy();
  expect((await assignJob(request, hos, second, other.id)).ok, 'another HOS tab takes the second job first').toBeTruthy();

  expect((await assignTicked(page, /Anthony Gitau/)).sort(), 'the server leaves the taken job alone').toEqual([false, true]);
  const toast = page.getByRole('status').filter({ hasText: 'assigned to Anthony Gitau' });
  await expect(toast).toContainText('1 of 2 jobs assigned to Anthony Gitau');
  await expect(toast).toContainText(`${second.ticket_no} was not changed. ${other.full_name} has it now.`);

  await page.clock.fastForward(2500);
  const anyway = page.waitForResponse((r) => r.url().endsWith('/tickets/bulk-assign/') && r.request().method() === 'POST');
  await toast.getByRole('button', { name: 'Assign to Anthony anyway' }).click();
  expect((await anyway).status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: '1 job assigned to Anthony Gitau' })).toBeVisible();
  // Five seconds after the first result its tint ends; the second result's has half its time left.
  await page.clock.fastForward(2500);
  await expect(jobRows(page).filter({ hasText: second.ticket_no })).toHaveClass(/bg-row-done/);

  for (const job of [first, second]) {
    await expect(jobRows(page).filter({ hasText: job.ticket_no })).toContainText('Anthony Gitau', { timeout: 20_000 });
  }

  // Undoing it gives the job back to whoever had it, and its trail says so.
  const undone = page.waitForResponse((r) => r.url().endsWith('/tickets/bulk-assign/undo/'));
  await page.getByRole('status').filter({ hasText: '1 job assigned to Anthony Gitau' }).getByRole('button', { name: 'Undo' }).click();
  expect((await undone).status()).toBe(204);
  await page.goto(`/hos/tickets?job=${second.id}`);
  const panel = page.getByRole('dialog');
  await panel.getByRole('tab', { name: 'Activity' }).click();
  await expect(panel.getByRole('list', { name: 'Activity' }).getByText(`undid the assignment to Anthony Gitau, back to ${other.full_name}`)).toBeVisible();
});

test('the chips narrow the list and count what each would show', async ({ page }) => {
  await login(page, USERS.hos);
  await page.goto('/hos/tickets');
  const unassigned = page.getByRole('button', { name: /^Unassigned \d+$/ });
  await expect(unassigned).toBeVisible({ timeout: 20_000 });
  const count = Number((await unassigned.innerText()).match(/\d+$/)![0]);

  await unassigned.click();
  await expect(unassigned).toHaveAttribute('aria-pressed', 'true');
  if (count === 0) {
    await expect(page.getByText('No jobs match')).toBeVisible();
    return;
  }
  // Every row is open, and no more rows than the chip counted.
  await expect(jobRows(page).first()).toBeVisible({ timeout: 20_000 });
  // The narrowed page replaces the full one; count once it has landed.
  await settled(page);
  const shown = await jobRows(page).count();
  expect(shown).toBeLessThanOrEqual(Math.min(count, 20));
  for (const row of await jobRows(page).all()) await expect(row).toContainText('Open');
});
