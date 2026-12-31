import { test, expect } from '@playwright/test';

// Every field on the sign-in page is named by its label, so a
// screen reader announces it and clicking the label puts the cursor in it.

test('each sign-in label names its field, and clicking it focuses the field', async ({ page }) => {
  await page.goto('/login');

  await expect(page.getByLabel('Email')).toHaveAttribute('type', 'email');
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');

  await page.getByText('Password', { exact: true }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
});

test('a refused sign-in shows the server\'s reason in the form, and the page stays on Sign in', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('nobody.here@ksg.ac.ke');
  await page.getByLabel('Password', { exact: true }).fill('not-the-password');
  const refreshes: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/auth/refresh/')) refreshes.push(r.url()); });
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.locator('form').getByRole('alert')).toHaveText('That email and password do not match an account.');
  // A refused sign-in is an answer, not an expired session: nothing tries to refresh one.
  expect(refreshes).toEqual([]);
  await expect(page).toHaveURL(/\/login$/);
});
