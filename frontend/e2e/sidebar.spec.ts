import { test, expect } from '@playwright/test';
import { login, USERS } from './helpers';

test('the sidebar starts brown, turns white from its own button, and stays so after a reload', async ({ page }) => {
  await login(page, USERS.hos);
  const sidebar = page.locator('aside');
  const open = sidebar.getByRole('link', { name: 'Dashboard' });
  await expect(sidebar.getByRole('button', { name: 'White sidebar' })).toBeVisible();

  await sidebar.getByRole('button', { name: 'White sidebar' }).click();
  await expect(sidebar).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(open).toHaveCSS('background-color', 'rgb(15, 107, 71)');
  await page.reload();
  await expect(sidebar).toHaveCSS('background-color', 'rgb(255, 255, 255)');

  await sidebar.getByRole('button', { name: 'Brown sidebar' }).click();
  await expect(sidebar).toHaveCSS('background-image', /linear-gradient/);
});
