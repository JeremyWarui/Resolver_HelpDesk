import { test, expect } from '@playwright/test';
import { N3, open, serve, still } from './fixtures';

test('N3: the admin sets an issue’s default priority and hint, by kind of work, in the side form', async ({ page }) => {
  await serve(page, N3);
  await open(page, '/dashboard/catalogue?edit=501');

  const form = page.getByRole('dialog', { name: 'Leaking tap or pipe' });
  await expect(form.getByRole('radio', { name: 'Medium' })).toHaveAttribute('aria-checked', 'true');
  await expect(form.getByLabel('Hint for requesters')).toHaveValue('Dripping, running or leaking taps and pipes');
  await expect(page.locator('[role=row][aria-current=true]')).toContainText('Leaking tap or pipe');
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('N3Catalogue.png', { maxDiffPixelRatio: 0.02 });
});
