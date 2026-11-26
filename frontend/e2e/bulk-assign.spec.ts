import { test, expect, type APIRequestContext } from '@playwright/test';
import {
  API, CARPENTRY, NRB_OFFICE_BLOCK, PLUMBING, USERS, assignTicked, authHeaders, jobRows, login, openSearched, uniqueSuffix,
} from './helpers';

// The bulk bar is the one place to act on many jobs: tick a job card's header
// and its jobs go to one technician together. Each job is still its own
// ticket, so one that someone else took first is left alone and said so.

test.describe.configure({ mode: 'serial' });

/** Raises a job card as the requester, one job per room, and returns its number and its jobs. */
async function raiseCard(request: APIRequestContext, trade: { trade: string; item: string }, rooms: string[]) {
  const headers = await authHeaders(request, USERS.requester);
  const catalog = await (await request.get(`${API}/catalog/`, { headers })).json();
  const item = catalog.results.find((t: { name: string }) => t.name === trade.trade)
    .items.find((i: { name: string }) => i.name === trade.item);
  const places = await (await request.get(`${API}/facilities/`, { headers })).json();
  const facility = places.results.find((f: { name: string }) => f.name === NRB_OFFICE_BLOCK).id;
  const res = await request.post(`${API}/job-cards/`, {
    headers,
    data: { jobs: rooms.map((detail) => ({ service_item: item.id, description: `E2E bulk ${detail}`, location: { facility, detail } })) },
  });
  expect(res.status(), 'the card must be raised').toBe(201);
  return (await res.json()) as { card_no: string; jobs: { id: number; ticket_no: string }[] };
}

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

  expect(await assignTicked(page, /Esther Wairimu/), 'every job must be accepted').toEqual([200, 200, 200]);
  const toast = page.getByRole('status').filter({ hasText: 'assigned to Esther Wairimu' });
  await expect(toast).toContainText('3 jobs assigned to Esther Wairimu');
  // No bulk endpoint yet, so nothing to undo: the button would promise what the API cannot do.
  await expect(toast.getByRole('button', { name: 'Undo' })).toHaveCount(0);

  for (const job of card.jobs) {
    await expect(jobRows(page).filter({ hasText: job.ticket_no })).toContainText('Esther Wairimu', { timeout: 20_000 });
  }
});

test('a job someone else took since the list loaded is left alone, and can be assigned anyway', async ({ page, request }) => {
  const suffix = uniqueSuffix();
  const card = await raiseCard(request, CARPENTRY, [`Room ${suffix}-1`, `Room ${suffix}-2`]);
  const [first, second] = card.jobs;

  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', card.card_no);
  await page.getByRole('checkbox', { name: `Select all on ${card.card_no}` }).click();

  // Meanwhile the other Nairobi carpenter is handed the second job.
  const hos = await authHeaders(request, USERS.hos);
  const carpenters = await (await request.get(`${API}/technicians/`, { headers: hos })).json();
  const rows = (Array.isArray(carpenters) ? carpenters : carpenters.results) as { id: number; full_name: string; email: string; trade_names: string[]; campus_ids: number[] }[];
  const other = rows.find((t) => t.trade_names.includes('Carpentry') && t.email !== USERS.technicianOtherTrade)!;
  expect(other, 'the seed staffs a second Nairobi carpenter').toBeTruthy();
  const taken = await request.post(`${API}/tickets/${second.id}/assign/`, { headers: hos, data: { assigned_to: other.id } });
  expect(taken.status()).toBe(200);

  expect(await assignTicked(page, /Anthony Gitau/), 'the guard skips the taken job before asking').toEqual([200]);
  const toast = page.getByRole('status').filter({ hasText: 'assigned to Anthony Gitau' });
  await expect(toast).toContainText('1 of 2 jobs assigned to Anthony Gitau');
  await expect(toast).toContainText(`/2 was not changed. ${other.full_name} took it`);

  const anyway = page.waitForResponse((r) => r.url().includes(`/tickets/${second.id}/assign/`) && r.request().method() === 'POST');
  await toast.getByRole('button', { name: 'Assign to Anthony anyway' }).click();
  expect((await anyway).status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: '1 job assigned to Anthony Gitau' })).toBeVisible();

  for (const job of [first, second]) {
    await expect(jobRows(page).filter({ hasText: job.ticket_no })).toContainText('Anthony Gitau', { timeout: 20_000 });
  }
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
  const shown = await jobRows(page).count();
  expect(shown).toBeLessThanOrEqual(Math.min(count, 20));
  for (const row of await jobRows(page).all()) await expect(row).toContainText(/Open|Overdue/);
});
