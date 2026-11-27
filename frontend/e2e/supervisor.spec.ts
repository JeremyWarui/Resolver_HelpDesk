import { test, expect, type Page } from '@playwright/test';
import { login, USERS, apiGet } from './helpers';

// The HOS and the HOD share one dashboard and one Reports page, built from the
// manager's pieces. The server decides the scope: their campus, and open work
// and figures by trade.

interface Row { key: number; label: string }
interface Dashboard {
  open_by: string;
  open_work: (Row & { waiting: number; with_technician: number; on_hold: number })[];
}
interface Overview {
  trades: (Row & { total: number })[];
}

async function get<T>(page: Page, path: string): Promise<T> {
  return apiGet(page, `/analytics/${path}`);
}

for (const role of ['hos', 'hod'] as const) {
  test(`${role}: the dashboard cuts open work by trade, not by campus`, async ({ page }) => {
    await login(page, USERS[role]);
    await expect(page.locator('header h1')).toHaveText('Dashboard');
    const data = await get<Dashboard>(page, 'dashboard/');
    expect(data.open_by).toBe('trade');

    const bars = page.getByRole('region', { name: 'Open work by trade' });
    for (const t of data.open_work) {
      // A trade with nothing open has a bar of no width: present, named, not drawn.
      await expect(bars.getByRole('img', {
        name: `${t.label}: ${t.waiting} waiting, ${t.with_technician} with a technician, ${t.on_hold} on hold`,
      })).toHaveCount(1);
    }

    // A row per trade, not per campus.
    await expect(page.getByRole('table', { name: 'Trades' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Open work by campus' })).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Campuses' })).toHaveCount(0);
  });
}

for (const role of ['hos', 'hod'] as const) {
  test(`${role}: Reports reads their campus by section, with no campus picker`, async ({ page }) => {
    await login(page, USERS[role]);
    await page.getByRole('link', { name: 'Reports', exact: true }).click();
    await expect(page.locator('header h1')).toHaveText('Reports');
    const data = await get<Overview>(page, 'overview/?days=30&bucket=week');

    const sections = page.getByRole('table', { name: 'By section' });
    await expect(sections.getByRole('row')).toHaveCount(data.trades.length + 1);
    for (const t of data.trades) {
      await expect(sections.getByRole('row', { name: new RegExp(`^${t.label}`) })).toContainText(String(t.total));
    }
    // Their scope is one campus: nothing to pick between.
    await expect(page.getByRole('combobox', { name: 'Campus' })).toHaveCount(0);
  });
}
