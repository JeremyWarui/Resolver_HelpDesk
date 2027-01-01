import { test, expect } from '@playwright/test';
import {
  API, CARPENTRY, PLUMBING, USERS, assignJob, assignTicked, authHeaders, groupBy, jobRows, login, openAssign, openSearched, raiseCard,
  resolvedCard, setPriority, settled, tabCount, ticketTab, uniqueSuffix,
} from './helpers';

// Ticked jobs are assigned together in one dialog, each to whoever covers it,
// with an Undo while its window is open; one job can be assigned in its row. Each job is still its own ticket, so one that someone else took
// first is left alone and said so.

test.describe.configure({ mode: 'serial' });

test('ticking a job card’s header assigns every job on it to one technician', async ({ page, request }) => {
  const suffix = uniqueSuffix();
  const card = await raiseCard(request, PLUMBING, [`Room ${suffix}-1`, `Room ${suffix}-2`, `Room ${suffix}-3`]);

  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', card.card_no);

  await groupBy(page, 'Job card');
  // The group header counts the whole card and ticks all of it at once.
  const header = page.locator('[role="row"][data-group]').filter({ hasText: card.card_no });
  await expect(header).toContainText('3 jobs');
  await expect(header).toContainText('0/3 done');
  await header.getByRole('checkbox', { name: `Select all on ${card.card_no}` }).click();
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toContainText('3 selected');

  expect(await assignTicked(page, /Esther Wairimu/), 'every job must be accepted').toEqual([true, true, true]);
  const toast = page.getByRole('status').filter({ hasText: 'assigned to Esther Wairimu' });
  await expect(toast).toContainText('3 tickets assigned to Esther Wairimu');

  for (const job of card.jobs) {
    await expect(jobRows(page).filter({ hasText: job.ticket_no })).toContainText('Esther Wairimu', { timeout: 20_000 });
  }
});

test('Undo puts every job on the card back as it was', async ({ page, request }) => {
  const suffix = uniqueSuffix();
  const card = await raiseCard(request, PLUMBING, [`Room ${suffix}-1`, `Room ${suffix}-2`]);

  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', card.card_no);
  await page.getByRole('checkbox', { name: 'Select all' }).click();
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

test('jobs from two sections go out together, each section to its own technician, and one Undo takes all of it back', async ({ page, request }) => {
  const taps = await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}-1`, `Room ${uniqueSuffix()}-2`]);
  const door = await raiseCard(request, CARPENTRY, [`Room ${uniqueSuffix()}`]);
  const jobs = [...taps.jobs, ...door.jobs];
  await login(page, USERS.hos);
  await page.goto('/hos/tickets?show=open');
  for (const job of jobs) await page.getByRole('checkbox', { name: `Select ${job.ticket_no}` }).click();

  const dialog = await openAssign(page);
  // Each section offers only the people who cover it.
  await dialog.getByRole('combobox', { name: 'Assign every Plumbing ticket to' }).click();
  await expect(page.getByRole('option', { name: /Anthony Gitau/ })).toHaveCount(0);
  await page.getByRole('option', { name: /Esther Wairimu/ }).click();
  for (const job of taps.jobs) await expect(dialog.getByRole('combobox', { name: `Assign ${job.ticket_no} to` })).toContainText('Esther Wairimu');
  // Only the jobs with someone chosen are counted.
  await expect(dialog.getByRole('button', { name: 'Assign 2 tickets', exact: true })).toBeEnabled();
  await dialog.getByRole('combobox', { name: `Assign ${door.jobs[0].ticket_no} to` }).click();
  await page.getByRole('option', { name: /Anthony Gitau/ }).click();
  const answered = page.waitForResponse((r) => r.url().endsWith('/tickets/bulk-assign/') && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Assign 3 tickets', exact: true }).click();
  const went = (await (await answered).json()).jobs as { id: number; assignee: { full_name: string } }[];
  expect(jobs.map((j) => went.find((w) => w.id === j.id)?.assignee.full_name)).toEqual(['Esther Wairimu', 'Esther Wairimu', 'Anthony Gitau']);

  const toast = page.getByRole('status').filter({ hasText: '3 tickets assigned to 2 technicians' });
  await expect(toast).toBeVisible({ timeout: 20_000 });
  const hos = await authHeaders(request, USERS.hos);
  const holders = () => Promise.all(jobs.map(async (j) =>
    (await (await request.get(`${API}/tickets/${j.id}/`, { headers: hos })).json()).assigned_to?.full_name ?? null));
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toHaveCount(0);
  expect(await holders()).toEqual([null, null, null]);
});

test('a job is assigned and given its priority from its own row, without opening it', async ({ page, request }) => {
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', job.ticket_no);
  const row = jobRows(page).filter({ hasText: job.ticket_no });
  await expect(row).toContainText('Assign to');

  await setPriority(page, job.ticket_no, 'Critical');
  await row.getByRole('combobox', { name: `Assign ${job.ticket_no}` }).click();
  await expect(page.getByRole('option', { name: /Anthony Gitau/ }), 'a carpenter cannot take a plumbing job').toHaveCount(0);
  await page.getByRole('option', { name: /Esther Wairimu/ }).click();
  await expect(page.getByRole('status').filter({ hasText: '1 ticket assigned to Esther Wairimu' })).toBeVisible();
  await expect(row).toContainText('Assigned');
  await expect(page, 'the job itself stays shut').not.toHaveURL(/job=/);

  const now = await (await request.get(`${API}/tickets/${job.id}/`, { headers: await authHeaders(request, USERS.hos) })).json();
  expect([now.priority.name, now.assigned_to.full_name]).toEqual(['Critical', 'Esther Wairimu']);
});

test('assigning a job in its row leaves the other ticks as they were', async ({ page, request }) => {
  const card = await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}-1`, `Room ${uniqueSuffix()}-2`, `Room ${uniqueSuffix()}-3`]);
  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', card.card_no);
  await page.getByRole('checkbox', { name: 'Select all' }).click();
  await page.getByRole('combobox', { name: `Assign ${card.jobs[0].ticket_no}`, exact: true }).click();
  await page.getByRole('option', { name: /Esther Wairimu/ }).click();

  await expect(page.getByRole('status').filter({ hasText: '1 ticket assigned to Esther Wairimu' })).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toContainText('2 selected');
});

test('one priority goes to every ticked job, and a finished job has no tick box', async ({ page, request }) => {
  const card = await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}-1`, `Room ${uniqueSuffix()}-2`]);
  const done = (await resolvedCard(request, [`Room ${uniqueSuffix()}`])).jobs[0];
  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', card.card_no);
  await page.getByRole('checkbox', { name: 'Select all' }).click();
  await page.getByRole('combobox', { name: 'Set priority' }).click();
  await page.getByRole('option', { name: 'High', exact: true }).click();
  await expect(page.getByText('2 tickets set to High.')).toBeVisible();
  for (const job of card.jobs) await expect(page.getByRole('combobox', { name: `Priority of ${job.ticket_no}` })).toHaveText('High');
  await expect(page.getByRole('toolbar', { name: 'Bulk actions' })).toHaveCount(0);

  await openSearched(page, '/hos/tickets', done.ticket_no);
  await expect(page.getByRole('checkbox', { name: `Select ${done.ticket_no}` })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: `Priority of ${done.ticket_no}` })).toHaveCount(0);
});

test('a job someone else took since the list loaded is left alone, and can be assigned anyway', async ({ page, request }) => {
  const suffix = uniqueSuffix();
  const card = await raiseCard(request, CARPENTRY, [`Room ${suffix}-1`, `Room ${suffix}-2`]);
  const [first, second] = card.jobs;

  await page.clock.install();
  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', card.card_no);
  await page.getByRole('checkbox', { name: 'Select all' }).click();

  // Meanwhile the other Nairobi carpenter is handed the second job.
  const hos = await authHeaders(request, USERS.hos);
  const carpenters = await (await request.get(`${API}/technicians/`, { headers: hos })).json();
  const rows = (Array.isArray(carpenters) ? carpenters : carpenters.results) as { id: number; full_name: string; email: string; trade_names: string[]; campus_ids: number[] }[];
  const other = rows.find((t) => t.trade_names.includes('Carpentry') && t.email !== USERS.technicianOtherTrade)!;
  expect(other, 'the seed staffs a second Nairobi carpenter').toBeTruthy();
  expect((await assignJob(request, hos, second, other.id)).ok, 'another HOS tab takes the second job first').toBeTruthy();

  expect((await assignTicked(page, /Anthony Gitau/)).sort(), 'the server leaves the taken job alone').toEqual([false, true]);
  const toast = page.getByRole('status').filter({ hasText: 'assigned to Anthony Gitau' });
  await expect(toast).toContainText('1 of 2 tickets assigned to Anthony Gitau');
  await expect(toast).toContainText(`${second.ticket_no} was not changed. ${other.full_name} has it now.`);

  await page.clock.fastForward(2500);
  const anyway = page.waitForResponse((r) => r.url().endsWith('/tickets/bulk-assign/') && r.request().method() === 'POST');
  await toast.getByRole('button', { name: 'Assign to Anthony anyway' }).click();
  expect((await anyway).status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: '2 tickets assigned to Anthony Gitau' })).toBeVisible();
  // Five seconds after the first result its tint ends; the second result's has half its time left.
  await page.clock.fastForward(2500);
  await expect(jobRows(page).filter({ hasText: second.ticket_no })).toHaveClass(/bg-row-done/);

  // One Undo still covers both, and gives the second back to whoever had it.
  const undone = page.waitForResponse((r) => r.url().endsWith('/tickets/bulk-assign/undo/'));
  await page.getByRole('status').filter({ hasText: '2 tickets assigned to Anthony Gitau' }).getByRole('button', { name: 'Undo' }).click();
  expect((await undone).status()).toBe(204);
  await expect(page.getByRole('status').filter({ hasText: 'assigned to Anthony Gitau' })).toHaveCount(0);
  await expect(jobRows(page).filter({ hasText: first.ticket_no })).toContainText('Unassigned');
  await page.goto(`/hos/tickets?job=${second.id}`);
  const panel = page.getByRole('dialog');
  await panel.getByRole('tab', { name: 'Activity' }).click();
  await expect(panel.getByRole('list', { name: 'Activity' }).getByText(`undid the assignment to Anthony Gitau, back to ${other.full_name}`)).toBeVisible();
});

test('the tabs narrow the list and count what each would show', async ({ page }) => {
  await login(page, USERS.hos);
  await page.goto('/hos/tickets');
  const count = await tabCount(page, 'Unassigned');

  await ticketTab(page, 'Unassigned').click();
  await expect(ticketTab(page, 'Unassigned')).toHaveAttribute('aria-selected', 'true');
  if (count === 0) {
    await expect(page.getByText('No tickets match')).toBeVisible();
    return;
  }
  // Every row is unassigned, and no more rows than the tab counted.
  await expect(jobRows(page).first()).toBeVisible({ timeout: 20_000 });
  // The narrowed page replaces the full one; count once it has landed.
  await settled(page);
  const shown = await jobRows(page).count();
  expect(shown).toBeLessThanOrEqual(Math.min(count, 15));
  for (const row of await jobRows(page).all()) await expect(row).toContainText('Unassigned');
});
