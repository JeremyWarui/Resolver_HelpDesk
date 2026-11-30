import { test, expect } from '@playwright/test';
import { M1, open, serve, still } from './fixtures';

test('M1: the manager reads service quality for the quarter: within target, late, open late, satisfaction, by month and section, and what to tell management', async ({ page }) => {
  await serve(page, M1);
  await open(page, '/director/reports?period=fy2026q1');

  await expect(page.getByRole('group', { name: 'Resolved within target' })).toContainText('218 of 287 · 69% in April to June');
  await expect(page.getByRole('region', { name: 'What management should know' }).getByRole('listitem')).toHaveCount(4);
  await expect(page.getByRole('table', { name: 'By section' }).getByRole('row')).toHaveCount(6);
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('M1ServiceQuality.png', { maxDiffPixelRatio: 0.02 });
});
