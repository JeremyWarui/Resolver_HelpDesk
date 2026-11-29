import { test, expect } from '@playwright/test';
import { N8, open, serve, still } from './fixtures';

test('N8: the admin reads new feedback, where it was sent from, and replies by notification', async ({ page }) => {
  await serve(page, N8);
  await open(page, '/dashboard/system-feedback?edit=1');

  const panel = page.getByRole('dialog', { name: 'Caroline Wafula' });
  await expect(panel).toContainText('Sent 10 min ago from My Tickets, on a phone');
  await expect(panel.getByPlaceholder('Caroline gets this by notification')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Close without reply' })).toBeVisible();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('N8SystemFeedback.png', { maxDiffPixelRatio: 0.02 });
});
