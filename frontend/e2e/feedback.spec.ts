import { test, expect, type Page } from '@playwright/test';
import { apiGet, jobRows, login, loginAsAdmin, USERS } from './helpers';

// The Ratings page reads the last 90 days: its figures cover every rating in
// them, the low ratings the last 30, and the side card the latest comments.
// Read-only; the seeded demo data rates fixes every day.

interface Summary {
  count: number;
  average: number | null;
  stars: { stars: number; count: number }[];
}

async function summaryOver(page: Page, days: number): Promise<Summary> {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  const query = `?date_from=${encodeURIComponent(from.toISOString())}&date_to=${encodeURIComponent(to.toISOString())}`;
  return apiGet<Summary>(page, `/tickets/feedback/summary/${query}`);
}

const card = (page: Page, label: string) => page.getByRole('group', { name: label, exact: true });

test('the figures cover the last 90 days, and low ratings the last 30', async ({ page }) => {
  await login(page, USERS.hos);
  await page.getByRole('link', { name: 'Ratings', exact: true }).click();
  await expect(page.locator('header h1')).toHaveText('Ratings');
  await expect(page.getByText(/campus · last 90 days$/)).toBeVisible();

  const quarter = await summaryOver(page, 90);
  const month = await summaryOver(page, 30);
  expect(quarter.count, 'the seed rates fixes on every campus').toBeGreaterThan(0);
  const low = month.stars.filter((s) => s.stars <= 2).reduce((sum, s) => sum + s.count, 0);

  await expect(card(page, 'Average rating')).toContainText(`${quarter.average!.toFixed(1)} ★`);
  await expect(card(page, 'Average rating')).toContainText(`last 90 days · ${quarter.count} rated jobs`);
  await expect(card(page, 'Low ratings')).toContainText(String(low));

  // The latest comments say what was written, newest first, a few of them.
  const comments = page.getByRole('region', { name: 'Latest comments' }).getByRole('listitem');
  await expect(comments.first()).toBeVisible();
  expect(await comments.count()).toBeLessThanOrEqual(5);
});

test('a link to the resolved jobs opens the Tickets page on its Resolved chip', async ({ page }) => {
  await login(page, USERS.hos);
  const list = page.waitForRequest((r) => r.url().includes('/tickets/') && r.url().includes('status=resolved') && r.url().includes('page_size=20'));
  await page.goto('/hos/tickets?show=resolved');
  await list;
  await expect(page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Resolved/ })).toHaveAttribute('aria-pressed', 'true');
  for (const row of await jobRows(page).all()) await expect(row).toContainText('Resolved');
});

for (const role of ['manager', 'admin'] as const) test(`the ${role} reads ratings by section and campus, as the server averages them`, async ({ page }) => {
  if (role === 'admin') await loginAsAdmin(page);
  else await login(page, USERS.manager);
  await page.getByRole('link', { name: 'Ratings', exact: true }).click();
  await expect(page.locator('header h1')).toHaveText('Ratings by section');

  // The page opens on the last 30 days, as Reports does.
  type Cell = { average: number; count: number } | null;
  const data = await apiGet<{
    average: number | null; count: number; enough: number; campuses: unknown[];
    rows: { trade: { name: string }; cells: Cell[]; count: number }[];
    best: { trade: string } | null; worst: { trade: string; count: number } | null;
  }>(page, '/tickets/feedback/sections/?days=30');
  expect(data.count, 'the seed rates fixes on every campus').toBeGreaterThan(0);
  await expect(card(page, 'Across KSG')).toContainText(`${data.average!.toFixed(1)} ★`);
  const grid = page.getByRole('table', { name: 'Average rating by section and campus' });
  await expect(grid.getByRole('rowheader')).toHaveCount(data.rows.length);
  await expect(grid.getByRole('columnheader')).toHaveCount(data.campuses.length + 2);

  // Each cell says how many rated it, and a named section rests on enough of them.
  for (const [r, row] of data.rows.entries()) {
    const cells = grid.getByRole('row').nth(r + 1).getByRole('cell');
    for (const [i, cell] of row.cells.entries()) await expect(cells.nth(i)).toHaveText(cell ? `${cell.average.toFixed(1)}· ${cell.count}` : 'No jobs');
  }
  if (data.worst) expect(data.worst.count).toBeGreaterThanOrEqual(data.enough);
  if (data.best) expect(data.rows.find((r) => r.trade.name === data.best!.trade)!.count).toBeGreaterThanOrEqual(data.enough);
});
