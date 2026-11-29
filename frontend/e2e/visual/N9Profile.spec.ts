import { test, expect } from '@playwright/test';
import { N9, open, serve, still } from './fixtures';

test('N9: the profile changes the phone and the password; name, email and campus are the administrator’s', async ({ page }) => {
  await serve(page, N9);
  await open(page, '/profile');

  await expect(page.getByLabel('Phone')).toHaveValue('0712 345 678');
  await expect(page.getByLabel('Full name')).toHaveAttribute('readonly', '');
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('N9Profile.png', { maxDiffPixelRatio: 0.02 });
});
