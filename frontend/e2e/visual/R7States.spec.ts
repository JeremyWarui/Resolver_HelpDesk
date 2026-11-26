import { test, expect } from '@playwright/test';
import { R7, open, serve, still } from './fixtures';

test('R7: empty, loading and error states match the design', async ({ page }) => {
  await serve(page, R7);
  await open(page, '/tech/states');
  await expect(page.getByRole('heading', { name: 'Empty, loading and error states' })).toBeVisible();
  await still(page);
  await expect(page).toHaveScreenshot('R7States.png', { maxDiffPixelRatio: 0.02 });
});
