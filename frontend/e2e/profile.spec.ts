import { test, expect } from '@playwright/test';
import { login, loginAsAdmin, USERS } from './helpers';

// My Profile sits inside the same shell as every other page, so the sidebar
// stays and every way out of it works.

test('the profile opens inside the shell, and My Requests leaves it for the workspace', async ({ page }) => {
  await loginAsAdmin(page);
  await page.getByRole('link', { name: 'My Profile' }).click();

  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.locator('header h1')).toHaveText('My Profile');
  await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'System Administrator' })).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue(USERS.admin);

  await page.getByRole('link', { name: 'My Requests' }).click();
  await expect(page).toHaveURL(/\/dashboard\/my-requests$/);
  await expect(page.locator('header h1')).toHaveText('My Requests');
});

test('a requester\'s profile names their campus', async ({ page }) => {
  await login(page, USERS.requester);
  await page.getByRole('link', { name: 'My Profile' }).click();

  await expect(page.locator('header h1')).toHaveText('My Profile');
  await expect(page.getByRole('heading', { name: 'Caroline Wafula' })).toBeVisible();
  await expect(page.getByText('Requester · Nairobi campus')).toBeVisible();
  await expect(page.getByLabel('Campus')).toHaveValue('Nairobi');
});
