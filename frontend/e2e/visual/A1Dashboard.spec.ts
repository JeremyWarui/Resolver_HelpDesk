import { test, expect } from '@playwright/test';
import { A1, open, serve, still } from './fixtures';

test('A1: the manager reads every campus at a glance, against the week before', async ({ page }) => {
  await serve(page, A1);
  await open(page, '/director');

  await expect(page.getByRole('table', { name: 'Campuses' }).getByRole('row')).toHaveCount(6);
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('A1Dashboard.png', { maxDiffPixelRatio: 0.02 });
});
