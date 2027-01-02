import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestResetLink } from './helpers';

// Forgot password, end to end: ask on the sign-in page, open the emailed link,
// set a new password, sign in with it. Loise is a seeded requester no other
// spec signs in as, so her new password breaks nothing else.
const EMAIL = 'loise.wanjala@ksg.ac.ke';
// A fresh one each run, so no password sits in the source.
const NEW = `e2e-${randomBytes(12).toString('base64url')}`;

test('a forgotten password is reset from the emailed link, which then stops working', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();

  await expect.poll(() => latestResetLink(EMAIL)).not.toBeNull();
  const link = latestResetLink(EMAIL)!;
  await page.goto(link);
  await expect(page).toHaveURL(/\/reset-password$/);

  await page.getByLabel('New password').fill('1234567890');
  await page.getByLabel('Type it again').fill('1234567890');
  await page.getByRole('button', { name: 'Set the password' }).click();
  await expect(page.getByText(/entirely numeric|too common/)).toBeVisible();

  await page.getByLabel('New password').fill(NEW);
  await page.getByLabel('Type it again').fill(NEW);
  await page.getByRole('button', { name: 'Set the password' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(NEW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/user/);

  await page.goto(link);
  await page.getByLabel('New password').fill(NEW);
  await page.getByLabel('Type it again').fill(NEW);
  await page.getByRole('button', { name: 'Set the password' }).click();
  await expect(page.getByText('This link no longer works')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Send a new link' })).toBeVisible();
});
