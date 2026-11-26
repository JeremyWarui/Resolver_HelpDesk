import { test, expect } from '@playwright/test';
import { ESTHER, open, serveAs } from './fixtures';

test('R7: empty, loading and error states match the design', async ({ page }) => {
  await serveAs(page, ESTHER);
  await open(page, '/tech/states');
  await expect(page.getByRole('heading', { name: 'Empty, loading and error states' })).toBeVisible();
  await expect(page).toHaveScreenshot('R7States.png', { maxDiffPixelRatio: 0.02 });
});
