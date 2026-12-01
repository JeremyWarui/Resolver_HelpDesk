import { test, expect } from '@playwright/test';
import { N3, N3_OPEN, open, serve, still } from './fixtures';

test('N3: the admin reads each item with its problems and where it is shown, and sets a problem Urgent in the side form', async ({ page }) => {
  await serve(page, N3);
  await open(page, `/dashboard/catalogue?edit=${N3_OPEN}`);

  const form = page.getByRole('dialog', { name: 'Bathroom or room flooding' });
  await expect(form).toContainText('Plumbing · Leaks & flooding');
  await expect(form.getByRole('radio', { name: 'High' })).toHaveAttribute('aria-checked', 'true');
  await expect(form.getByRole('switch', { name: 'Urgent' })).toHaveAttribute('aria-checked', 'true');
  await expect(form.getByRole('group', { name: 'Shown in' }).getByRole('button', { name: 'Hostel' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[role=row][aria-current=true]')).toContainText('Bathroom or room flooding');
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('N3Catalogue.png', { maxDiffPixelRatio: 0.02 });
});
