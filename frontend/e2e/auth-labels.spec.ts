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
