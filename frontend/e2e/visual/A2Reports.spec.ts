import { test, expect } from '@playwright/test';
import { A2, open, serve, still } from './fixtures';

test('A2: the HOS reads the last 90 days against those before, what needs attention, and each section', async ({ page }) => {
  await serve(page, A2);
  await open(page, '/hos/reports');

  await expect(page.getByRole('region', { name: 'Needs your attention' }).getByRole('listitem')).toHaveCount(4);
  await expect(page.getByRole('table', { name: 'By section' }).getByRole('row')).toHaveCount(6);
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('A2Reports.png');
});
