import { test, expect } from '@playwright/test';
import { N4, open, serve, still } from './fixtures';

test('N4: the admin reads each priority’s targets, how many finished on time, and whether escalation runs', async ({ page }) => {
  await serve(page, N4);
  await open(page, '/dashboard/sla-rules');

  const table = page.getByRole('table', { name: 'Priorities' });
  await expect(table.getByRole('row').nth(1)).toContainText('Critical');
  await expect(table.getByRole('row').nth(1)).toContainText('2 h past target');
  await expect(page.getByLabel('Escalation check', { exact: true })).toContainText('Last run 08:45, 15m ago');
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('N4SLARules.png', { maxDiffPixelRatio: 0.02 });
});
