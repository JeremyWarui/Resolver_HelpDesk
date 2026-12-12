import { test, expect, type Page } from '@playwright/test';
import type { DashboardEnvelope, HotspotsEnvelope, OverviewEnvelope, QualityEnvelope, QualityRow } from '../src/types';
import { apiGet, login, USERS } from './helpers';

// The manager's and admin's Reports is Service quality (M1): every card,
// sentence and row agrees with /analytics/quality/, and a campus and a trade
// picked in the header narrow all of it, stay in the address, and name both
// downloads. Read-only.

const quality = (page: Page, query = '') => apiGet<QualityEnvelope>(page, `/analytics/quality/?days=30${query}`);

async function openReports(page: Page, as: 'manager' | 'admin' = 'manager') {
  await login(page, USERS[as]);
  await page.getByRole('link', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Service quality', selected: true })).toBeVisible();
}

async function expectRows(page: Page, table: string, rows: QualityRow[]) {
  const grid = page.getByRole('table', { name: table });
  await expect(grid.getByRole('row')).toHaveCount(rows.length + 1);
  for (const r of rows) {
    await expect(grid.getByRole('row', { name: new RegExp(`^${r.label}\\b`) })).toHaveText(new RegExp(`^${r.label}\\s*${r.requests}\\s*${r.resolved}`));
  }
}

for (const as of ['manager', 'admin'] as const) {
  test(`the ${as} reads service quality, every card, sentence and row as the server counts them`, async ({ page }) => {
    await openReports(page, as);
    const data = await quality(page);

    await expect(page.getByRole('group', { name: 'Requests' })).toContainText(String(data.cards.requests));
    await expect(page.getByRole('group', { name: 'Resolved within target' })).toContainText(`${data.cards.met} of ${data.cards.measurable}`);
    await expect(page.getByRole('group', { name: 'Resolved late' })).toContainText(String(data.cards.late));
    await expect(page.getByRole('group', { name: 'Open past target' })).toContainText(String(data.cards.overdue));
    await expect(page.getByText(`Every campus · ${data.period_label}, against ${data.previous_label}`)).toBeVisible();

    const told = page.getByRole('region', { name: 'What management should know' });
    if (data.findings.length) {
      await expect(told.getByRole('listitem')).toHaveCount(data.findings.length);
      for (const f of data.findings) await expect(told.getByText(f.text, { exact: true })).toBeVisible();
    } else {
      await expect(told.getByText('Nothing to report')).toBeVisible();
    }

    await expectRows(page, 'By section', data.sections);
    await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Campus' }).click();
    await expectRows(page, 'By campus', data.campuses);
    await expect(page.getByText('Requests and resolution within target, month by month')).toBeVisible();
  });
}

test('a campus and a trade narrow every figure, stay in the address, and name both downloads', async ({ page }) => {
  await openReports(page);
  const all = await quality(page);
  expect(all.campuses.length, 'there are campuses to pick between').toBeGreaterThan(1);
  const [campus] = all.campuses;
  const [trade] = all.sections;

  await page.getByRole('combobox', { name: 'Campus' }).click();
  await page.getByRole('option', { name: campus.label }).click();
  await page.getByRole('combobox', { name: 'Trade' }).click();
  await page.getByRole('option', { name: trade.label }).click();
  await expect(page).toHaveURL(new RegExp(`campus=${campus.key}.*trade=${trade.key}|trade=${trade.key}.*campus=${campus.key}`));

  const narrowed = await quality(page, `&campus=${campus.key}&trade=${trade.key}`);
  await expect(page.getByText(`${campus.label}, ${trade.label} · ${narrowed.period_label}`)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Requests' })).toContainText(String(narrowed.cards.requests));
  await expectRows(page, 'By section', narrowed.sections);

  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  for (const [item, extension] of [['Service quality, Excel', 'xlsx'], ['Service quality, PDF for management', 'pdf']] as const) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    await page.getByRole('menuitem', { name: item }).click();
    const name = (await pending).suggestedFilename();
    expect(name).toMatch(new RegExp(`^service-quality-${slug(campus.label)}-campus-${slug(trade.label)}-.*\\.${extension}$`));
  }

  await page.getByRole('combobox', { name: 'Trade' }).click();
  await page.getByRole('option', { name: 'All trades' }).click();
  await expect(page).not.toHaveURL(/trade=/);
});

test('the facilities tab reads where the work keeps coming from, and a facility opens its history', async ({ page }) => {
  await openReports(page);
  await page.getByRole('tab', { name: 'Facilities and recurring issues' }).click();
  await expect(page).toHaveURL(/tab=hotspots/);
  const data = await apiGet<HotspotsEnvelope>(page, '/analytics/hotspots/?days=30');

  await expect(page.getByRole('group', { name: 'Facilities with repeats' })).toContainText(`of ${data.cards.facilities_with_jobs} with any job`);
  const table = page.getByRole('table', { name: 'Facilities with the most jobs' });
  await expect(table.getByRole('row')).toHaveCount(data.facilities.length + 1);
  const cases = page.getByRole('region', { name: 'Same issue, same place' });
  // Six cases at most, and a line for the rest when there are more.
  if (data.cases.length) await expect(cases.getByRole('listitem')).toHaveCount(data.cases.length + (data.case_count > data.cases.length ? 1 : 0));
  else await expect(cases.getByText('No issue keeps coming back')).toBeVisible();

  // A row opens the facility's jobs beside the table, read only, exactly its own.
  test.skip(!data.facilities.length, 'no facility had a job in the period');
  const [busiest] = data.facilities;
  // Facilities share names across campuses, so the row is the first, as the server ordered it.
  await table.getByRole('row').nth(1).click();
  const history = page.getByRole('dialog', { name: busiest.name });
  const jobs = await apiGet<{ count: number }>(page, `/tickets/?facility=${busiest.id}&page_size=50`);
  await expect(history.getByRole('list', { name: 'Jobs at this facility' }).getByRole('listitem')).toHaveCount(Math.min(jobs.count, 50));
  await expect(history.getByRole('button', { name: /assign|update|resolve/i })).toHaveCount(0);
  await history.getByRole('button', { name: 'Close' }).click();
  await expect(history).toHaveCount(0);

  // Back to Service quality, and the address forgets the tab.
  await page.getByRole('tab', { name: 'Service quality' }).click();
  await expect(page).not.toHaveURL(/tab=/);
});


test('the overview tab gives the period at a glance, every trade, held jobs counted as the dashboard counts them', async ({ page }) => {
  await openReports(page, 'admin');
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page).toHaveURL(/tab=overview/);
  const data = await apiGet<OverviewEnvelope>(page, '/analytics/overview/?days=30');
  const dashboard = await apiGet<DashboardEnvelope>(page, '/analytics/dashboard/');
  const held = dashboard.open_work.reduce((sum, row) => sum + row.on_hold, 0);

  await expect(page.getByRole('group', { name: 'On hold now' })).toContainText(String(held));
  await expect(page.getByRole('table', { name: 'By section' }).getByRole('row')).toHaveCount(data.trades.length + 1);
  await expect(page.getByRole('region', { name: 'Needs your attention' })).toBeVisible();
  // The overview covers every trade, so the header offers none to pick.
  await expect(page.getByRole('combobox', { name: 'Trade' })).toHaveCount(0);
  await expect(page.getByText('Every campus, against the period before')).toBeVisible();
});
