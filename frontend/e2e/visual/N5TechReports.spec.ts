import { test, expect } from '@playwright/test';
import { N5, open, serve, still } from './fixtures';

test('N5: a technician reads their month against the one before, and their work by issue', async ({ page }) => {
  await serve(page, N5);
  await open(page, '/tech/reports');

  await expect(page.getByRole('group', { name: 'Resolved', exact: true })).toContainText('31 the month before');
  await expect(page.getByRole('table', { name: 'By issue' }).getByRole('row')).toHaveCount(6);
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('N5TechReports.png', { maxDiffPixelRatio: 0.02 });
});
