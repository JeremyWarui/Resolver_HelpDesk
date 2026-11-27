import { test, expect } from '@playwright/test';
import { A2, open, serve, still } from './fixtures';

test('A2: the manager reads the month against the one before, what needs attention, and each section', async ({ page }) => {
  await serve(page, A2);
  await open(page, '/director/reports');

  await expect(page.getByRole('region', { name: 'Needs your attention' }).getByRole('listitem')).toHaveCount(4);
  await expect(page.getByRole('table', { name: 'By section' }).getByRole('row')).toHaveCount(6);
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('A2Reports.png', { maxDiffPixelRatio: 0.02 });
});
