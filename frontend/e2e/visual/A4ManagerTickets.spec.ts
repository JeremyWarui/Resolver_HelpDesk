import { test, expect } from '@playwright/test';
import { A4, open, serve, still } from './fixtures';

test('A4: the manager reads every campus’s tickets, and acts on none', async ({ page }) => {
  await serve(page, A4);
  await open(page, '/director/tickets');

  await expect(page.getByRole('button', { name: /^All live/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByText('5/12 done')).toBeVisible();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('A4ManagerTickets.png', { maxDiffPixelRatio: 0.02 });
});
