import { test, expect, type Page } from '@playwright/test';
import { apiGet, login, USERS } from './helpers';

// The manager's report reads one overview: every section agrees with
// /analytics/overview/, and picking a campus in the header narrows all of
// them, and the address keeps it. Read-only.

interface Overview {
  insights: { text: string }[];
  campuses: { key: number; label: string }[];
  trades: { key: number; label: string; total: number; settled: number }[];
}

async function overview(page: Page, query = ''): Promise<Overview> {
  return apiGet<Overview>(page, `/analytics/overview/?days=30&bucket=week${query}`);
}

async function openReports(page: Page) {
  await login(page, USERS.manager);
  await page.getByRole('link', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('table', { name: 'By section' }).getByRole('row')).not.toHaveCount(1);
}

test('the manager reads what needs attention and each section, matching the overview', async ({ page }) => {
  await openReports(page);
  const data = await overview(page);

  const attention = page.getByRole('region', { name: 'Needs your attention' });
  if (data.insights.length) {
    await expect(attention.getByRole('listitem')).toHaveCount(data.insights.length);
    for (const item of data.insights) await expect(attention.getByText(item.text, { exact: true })).toBeVisible();
  } else {
    await expect(attention.getByText('Nothing needs attention')).toBeVisible();
  }

  const sections = page.getByRole('table', { name: 'By section' });
  await expect(sections.getByRole('row')).toHaveCount(data.trades.length + 1);
  for (const t of data.trades) {
    await expect(sections.getByRole('row', { name: new RegExp(`^${t.label}\\b`) })).toHaveText(new RegExp(`^${t.label}\\s*${t.total}\\s*${t.settled}`));
  }
  await expect(page.getByText('Raised and resolved, week by week')).toBeVisible();
});

test('picking a campus narrows every section to it, and the address and the files follow', async ({ page }) => {
  await openReports(page);
  const all = await overview(page);
  expect(all.campuses.length, 'there are campuses to pick between').toBeGreaterThan(1);
  const [picked] = all.campuses;
  const narrowed = await overview(page, `&campus=${picked.key}`);

  await page.getByRole('combobox', { name: 'Campus' }).click();
  await page.getByRole('option', { name: picked.label }).click();
  await expect(page.getByText(`${picked.label}, against the period before`)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`campus=${picked.key}`));
  const sections = page.getByRole('table', { name: 'By section' });
  await expect(sections.getByRole('row')).toHaveCount(narrowed.trades.length + 1);

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Excel report' }).click();
  const slug = picked.label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  expect((await pending).suggestedFilename()).toContain(`helpdesk-report-${slug}-campus-`);

  await page.getByRole('combobox', { name: 'Campus' }).click();
  await page.getByRole('option', { name: 'All campuses' }).click();
  await expect(page.getByText('Every campus, against the period before')).toBeVisible();
});
