import { test, expect } from '@playwright/test';
import { R1, open, serve, still } from './fixtures';

test('R1: the HOS reads the campus ratings, by technician, with the latest comments', async ({ page }) => {
  await serve(page, R1);
  await open(page, '/hos/feedback');

  await expect(page.getByRole('table', { name: 'Technician ratings' }).getByRole('row')).toHaveCount(6);
  await expect(page.getByRole('region', { name: 'Latest comments' }).getByRole('listitem')).toHaveCount(3);
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('R1HosRatings.png', { maxDiffPixelRatio: 0.02 });
});
