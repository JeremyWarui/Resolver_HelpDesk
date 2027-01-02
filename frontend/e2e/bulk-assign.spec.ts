import { test, expect } from '@playwright/test';
import { API, PLUMBING, USERS, assignTicked, authHeaders, groupBy, jobRows, login, openSearched, raiseCard, ticketPopup, uniqueSuffix } from './helpers';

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
  const header = page.locator('[data-group]').filter({ hasText: card.card_no });
  await expect(header).toContainText('3 jobs');
  await expect(header).toContainText('0 of 3 done');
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
  await page.getByRole('checkbox', { name: 'Select every row' }).click();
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

  // Its history says the assignment was undone.
  await page.goto(`/hos/tickets?job=${card.jobs[0].id}`);
  const history = ticketPopup(page).getByRole('region', { name: 'What happened' });
  await expect(history.getByText('Assignment undone')).toBeVisible();
});
