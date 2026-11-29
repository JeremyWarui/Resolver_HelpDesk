import { test, expect } from '@playwright/test';
import { N6, open, serve, still } from './fixtures';

test('N6: a technician reads their rating against their trade’s, and every rating with what was said', async ({ page }) => {
  await serve(page, N6);
  await open(page, '/tech/feedback');

  await expect(page.getByRole('region', { name: 'Your rating' })).toContainText('From 29 ratings this month · Plumbing average 4.4');
  await expect(page.getByRole('button', { name: /3 stars or less/ })).toContainText('2');
  await expect(page.getByRole('region', { name: 'Ratings and comments' }).getByText('No comment')).toBeVisible();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('N6TechFeedback.png', { maxDiffPixelRatio: 0.02 });
});
