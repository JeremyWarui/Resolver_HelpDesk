import { test, expect } from '@playwright/test';
import { API, bearer, login, USERS } from './helpers';

// A technician's report and feedback cover the jobs assigned to them, not
// their whole trade.

test('My Reports covers the technician’s own jobs', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, USERS.technicianOtherTrade);
  const report = page.waitForResponse(
    (r) => r.url().includes('/api/v1/analytics/') && !r.url().includes('group_by') && r.ok(),
  );
  await page.getByRole('link', { name: 'My Reports' }).click();
  const { totals, previous, trend: weeks, period_label, previous_label } = await (await report).json();

  await expect(page.locator('header h1')).toHaveText('My Reports');
  // The picker names the period, and the line under the title its dates.
  await expect(page.getByRole('button', { name: 'Last 90 days' })).toBeVisible();
  const dates = page.getByText(`${period_label}, against ${previous_label}`);
  await expect(dates.filter({ visible: true })).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dates.last()).toBeInViewport();
  await page.setViewportSize({ width: 1440, height: 900 });
  // Figures about their own work, each against the period before.
  for (const card of ['Resolved', 'On time', 'Time to resolve', 'Rating']) {
    await expect(page.getByText(card, { exact: true }).first()).toBeVisible();
  }
  // A share or an average from too little says so.
  const under = (name: string) => page.getByRole('group', { name, exact: true });
  const says = (n: number, enough: number) => (n > 0 && n < enough ? 1 : 0);
  await expect(under('On time').getByText(/\d+ jobs?, too few to judge/)).toHaveCount(says(totals.settled, 10));
  await expect(under('Rating').getByText(/\d+ ratings?, too few to judge/)).toHaveCount(says(totals.rating_count, 5));
  // Not about assigning work, which is the HOS's, and no comparison of colleagues.
  for (const absent of ['Avg Response', 'Response SLA', 'Awaiting assignment', 'Technician Performance']) {
    await expect(page.getByText(absent)).toHaveCount(0);
  }
  await expect(page.getByText('Assigned and resolved, week by week')).toBeVisible();
  // Four weeks with work draw the trend; fewer say so in one line.
  if (weeks.length >= 4) await expect(page.getByTestId('report-charts').getByRole('img')).toBeVisible();
  else await expect(page.getByText('Your figures fill in as you resolve jobs.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'By issue' })).toBeVisible();

  // Each card shows the figure it names, not a neighbour's: its label, its figure, then the period before.
  const card = (title: string) => page.getByRole('group', { name: title, exact: true });
  await expect(card('Resolved')).toHaveText(`Resolved${totals.settled}${previous.settled} the period before`);

  // On a wide screen the trend and the jobs by issue share a row.
  const charts = page.getByTestId('report-charts').locator(':scope > *');
  const [trend, byIssue] = [await charts.nth(0).boundingBox(), await charts.nth(1).boundingBox()];
  expect(trend!.y).toBe(byIssue!.y);
  expect(byIssue!.x).toBeGreaterThan(trend!.x + trend!.width);
});

for (const worked of [1, 4]) test(`a month with ${worked} week${worked === 1 ? '' : 's'} of work ${worked < 4 ? 'shows one line, not a lone bar' : 'draws the trend'}`, async ({ page }) => {
  await login(page, USERS.technicianOtherTrade);
  // The server sends only the weeks that hold work.
  const trend = Array.from({ length: worked }, (_, i) => ({ bucket: `2026-11-${String(2 + 7 * i).padStart(2, '0')}T00:00:00+03:00`, total: 2, settled: 1 }));
  await page.route((url) => url.pathname.endsWith('/analytics/') && !url.searchParams.has('group_by'), (route) => route.fulfill({
    json: { totals: { settled: worked }, previous: {}, breakdown: [], trend },
  }));
  await page.getByRole('link', { name: 'My Reports' }).click();
  const panel = page.getByTestId('report-charts').locator(':scope > *').first();
  await expect(panel.getByText('Your figures fill in as you resolve jobs.')).toHaveCount(worked < 4 ? 1 : 0);
  await expect(panel.getByRole('img')).toHaveCount(worked < 4 ? 0 : 1);
});

test('My Feedback lists only ratings on jobs assigned to the technician', async ({ page }) => {
  await login(page, USERS.technicianOtherTrade);
  const token = await bearer(page);
  const headers = { Authorization: `Bearer ${token}` };
  const me = await (await page.request.get(`${API}/auth/me/`, { headers })).json();

  const feed = await page.request.get(`${API}/tickets/feedback/`, { headers });
  expect(feed.status()).toBe(200);
  const rows = (await feed.json()).results as { assigned_to: { id: number } | null }[];
  expect(rows.length, 'the seed rated some of this technician’s jobs').toBeGreaterThan(0);
  expect(rows.every((r) => r.assigned_to?.id === me.id)).toBe(true);

  await page.getByRole('link', { name: 'My Feedback' }).click();
  await expect(page.locator('header h1')).toHaveText('My Feedback');
  await expect(page.getByText('What requesters said about your work · last 30 days')).toBeVisible();
  // The figures are theirs, set against their trade's, so there is no row per technician.
  await expect(page.getByRole('region', { name: 'Your rating' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ratings and comments' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Technician ratings' })).toHaveCount(0);

  // With comments asks the server for exactly that.
  const commented = page.waitForResponse((r) => r.url().includes('/tickets/feedback/?') && r.url().includes('commented=1'));
  await page.getByRole('button', { name: /^With comments/ }).click();
  const said = (await (await commented).json()).results as { comment: string }[];
  expect(said.every((r) => r.comment.trim() !== '')).toBe(true);
});
