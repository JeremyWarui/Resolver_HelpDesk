import { test, expect } from '@playwright/test';
import { A3, open, serve, still } from './fixtures';

test('A3: the admin edits an account from the register, in a side form', async ({ page }) => {
  await serve(page, A3);
  await open(page, '/dashboard/users?edit=10');

  const form = page.getByRole('dialog', { name: 'Esther Wairimu' });
  await expect(form.getByRole('button', { name: 'Plumbing' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[role=row][aria-current=true]')).toContainText('Esther Wairimu');
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('A3Users.png', { maxDiffPixelRatio: 0.02 });
});
