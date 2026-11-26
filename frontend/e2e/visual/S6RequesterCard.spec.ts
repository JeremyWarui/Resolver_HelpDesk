import { test, expect } from '@playwright/test';
import { S6, open, serve, still } from './fixtures';

test('S6: a requester follows a job card and rates in the row', async ({ page }) => {
  await serve(page, S6);
  await open(page, '/user/cards/JC-NRB-00042');

  await expect(page.getByText('7 of 12 done')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rate all 4 resolved' })).toBeVisible();
  // A section with nothing to do sits folded away.
  await expect(page.locator('main section[aria-label]')).toHaveCount(2);
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('S6RequesterCard.png', { maxDiffPixelRatio: 0.02 });
});
