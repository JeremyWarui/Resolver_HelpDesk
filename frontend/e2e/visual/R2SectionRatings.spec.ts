import { test, expect } from '@playwright/test';
import { R2, open, serve, still } from './fixtures';

test('R2: the administration reads the average rating by section and campus', async ({ page }) => {
  await serve(page, R2);
  await open(page, '/dashboard/ratings?period=quarter');

  const grid = page.getByRole('table', { name: 'Average rating by section and campus' });
  await expect(grid.getByRole('row')).toHaveCount(6);
  await expect(grid.getByText('No jobs')).toBeVisible();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('R2SectionRatings.png', { maxDiffPixelRatio: 0.02 });
});
