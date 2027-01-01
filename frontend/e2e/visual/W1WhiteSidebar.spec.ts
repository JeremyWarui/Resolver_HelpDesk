import { test, expect } from '@playwright/test';
import { S5, open, rest, serve, still } from './fixtures';

test('W1: the white sidebar, the open page in dark green', async ({ page }) => {
  await serve(page, S5);
  await open(page, '/user/new');
  await page.getByRole('button', { name: 'White sidebar' }).click();
  await rest(page);

  await still(page);
  await expect(page.locator('aside')).toHaveScreenshot('W1WhiteSidebar.png');
});
