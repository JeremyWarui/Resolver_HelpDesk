import { test, expect } from '@playwright/test';
import { N2, open, serve, still } from './fixtures';

test('N2: My Tickets gives each request a row, with its stars to rate or as given', async ({ page }) => {
  await serve(page, N2);
  await open(page, '/user/tickets');

  await expect(page.getByRole('tab', { name: 'To rate (2)' })).toBeVisible();
  await expect(page.getByText('19 tickets')).toBeVisible();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('N2RequesterTickets.png');
});
