import { test, expect, type Page } from '@playwright/test';
import { login, USERS, apiGet } from './helpers';

// The dashboard of the manager and the admin is an overview: live work and the
// last seven days, every figure the server's, and no ticket list. Read-only.

interface Dashboard {
  live: { overdue: number; at_hod: number };
  this_week: { total: number; settled: number };
  last_week: { total: number; settled: number };
  open_work: { label: string; waiting: number; with_technician: number; on_hold: number }[];
  table: { label: string; total: number; open_now: number; overdue: number }[];
}

async function dashboard(page: Page): Promise<Dashboard> {
  return apiGet(page, '/analytics/dashboard/');
}

const bar = (c: Dashboard['open_work'][number]) =>
  `${c.label}: ${c.waiting} waiting, ${c.with_technician} with a technician, ${c.on_hold} on hold`;

for (const who of ['manager', 'admin'] as const) test(`the ${who}'s dashboard shows the server’s figures, by campus, and no ticket list`, async ({ page }) => {
  await login(page, USERS[who]);
  await expect(page.locator('header h1')).toHaveText('Dashboard');
  const data = await dashboard(page);

  const card = (title: string) => page.getByRole('group', { name: title, exact: true });
  await expect(card('Raised')).toContainText(`${data.this_week.total}${data.last_week.total} last week`);
  await expect(card('Resolved')).toContainText(`${data.this_week.settled}${data.last_week.settled} last week`);
  await expect(card('Overdue now')).toContainText(`${data.live.overdue}${data.live.at_hod} with the HOD`);

  const open = page.getByRole('region', { name: 'Open work by campus' });
  for (const c of data.open_work) await expect(open.getByRole('img', { name: bar(c) })).toBeVisible();

  // A row per campus: raised over the week, open and overdue now.
  const table = page.getByRole('table', { name: 'Campuses' });
  await expect(table.getByRole('row')).toHaveCount(data.table.length + 1);
  for (const c of data.table) {
    await expect(table.getByRole('row', { name: new RegExp(`^${c.label}\\b`) }))
      .toHaveText(new RegExp(`^${c.label}\\s*${c.total}\\s*${c.open_now}\\s*${c.overdue}\\s*`));
  }

  // An overview: no ticket table.
  await expect(page.getByRole('table', { name: 'Tickets' })).toHaveCount(0);
});

test('the chart reads its own period, and the cards stay on the week', async ({ page }) => {
  await login(page, USERS.manager);
  const before = await dashboard(page);
  await expect(page.getByText('Raised and resolved, day by day')).toBeVisible();

  await page.getByRole('combobox', { name: 'Raised and resolved period' }).click();
  await page.getByRole('option', { name: 'This quarter' }).click();
  await expect(page.getByText('Raised and resolved, week by week')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Raised', exact: true })).toContainText(String(before.this_week.total));
});
