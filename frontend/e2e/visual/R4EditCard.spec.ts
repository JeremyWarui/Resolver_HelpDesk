import { test, expect } from '@playwright/test';
import { R4, open, serve, still } from './fixtures';

test('R4: a job nobody has yet can be withdrawn from the card', async ({ page }) => {
  await serve(page, R4);
  await open(page, '/user/cards/JC-NRB-00042');

  await page.getByRole('button', { name: 'Actions for /8' }).click();
  const menu = page.getByRole('dialog').filter({ hasText: 'Cancel this job' });
  await expect(menu).toContainText('The other 10 jobs carry on.');
  await expect(menu.getByRole('button', { name: 'Cancel job' })).toBeVisible();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('R4EditCard.png', { maxDiffPixelRatio: 0.02 });
});
