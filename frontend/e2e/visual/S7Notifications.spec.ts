import { test, expect } from '@playwright/test';
import { S7, open, serve, still } from './fixtures';

test('S7: the requester reads one message per card per update, by day', async ({ page }) => {
  await serve(page, S7);
  await open(page, '/user/notifications');

  await expect(page.getByRole('region', { name: 'Today' }).getByRole('listitem').filter({ has: page.locator('button') })).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Rate 3 jobs' })).toBeVisible();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('S7Notifications.png', { maxDiffPixelRatio: 0.02 });
});
