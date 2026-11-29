import { test, expect } from '@playwright/test';
import { open } from './fixtures';

test('N10: sign in with a KSG email, or set up a first password', async ({ page }) => {
  await open(page, '/login');

  await expect(page.getByRole('link', { name: 'Set up your password' })).toHaveAttribute('href', '/forgot-password?first=1');
  await page.mouse.move(0, 899);

  await expect(page).toHaveScreenshot('N10SignIn.png', { maxDiffPixelRatio: 0.02 });
});
