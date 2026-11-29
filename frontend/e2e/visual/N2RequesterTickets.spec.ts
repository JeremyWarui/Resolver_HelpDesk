import { test, expect } from '@playwright/test';
import { N2, open, serve, still } from './fixtures';

test('N2: My Tickets groups every request by job card, three rows a card, a rated card folded', async ({ page }) => {
  await serve(page, N2);
  await open(page, '/user/tickets');

  await expect(page.getByRole('button', { name: 'Show all 12 jobs' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Expand JC-NRB-00031' })).toBeVisible();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('N2RequesterTickets.png', { maxDiffPixelRatio: 0.02 });
});
