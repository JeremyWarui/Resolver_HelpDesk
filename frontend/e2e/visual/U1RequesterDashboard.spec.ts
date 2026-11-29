import { test, expect } from '@playwright/test';
import { U1, open, serve, still } from './fixtures';

test('U1: a requester reports by kind of work, follows each card, and rates from the dashboard', async ({ page }) => {
  await serve(page, U1);
  await open(page, '/user');

  await expect(page.getByRole('group', { name: 'JC-NRB-00042' })).toContainText('5 of 12 done');
  await expect(page.getByRole('radiogroup', { name: 'Rate JC-NRB-00042/2' })).toBeVisible();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('U1RequesterDashboard.png', { maxDiffPixelRatio: 0.02 });
});
