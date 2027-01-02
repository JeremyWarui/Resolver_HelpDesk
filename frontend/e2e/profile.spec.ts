import { test, expect } from '@playwright/test';
import { login, USERS } from './helpers';

// My Profile sits inside the same shell as every other page, so the sidebar stays and every way out of it works.

test('a person changes only their phone, and a wrong current password changes nothing', async ({ page }) => {
  await login(page, USERS.requester);
  await page.getByRole('link', { name: 'My Profile' }).click();
  const details = page.getByRole('region', { name: 'Your details' });
  await expect(details.getByLabel('Role')).toHaveValue('Requester');
  await expect(details.getByLabel('Campus')).toHaveValue('Nairobi');
  for (const fixed of ['Name', 'Email', 'Role', 'Campus']) await expect(details.getByLabel(fixed)).toBeDisabled();

  await details.getByLabel('Phone').fill('+254712345678');
  await details.getByRole('button', { name: 'Save phone' }).click();
  await expect(details.getByLabel('Phone')).toHaveValue('0712 345 678');

  const password = page.getByRole('region', { name: 'Password' });
  await password.getByLabel('Current password').fill('not-my-password');
  await password.getByLabel('New password').fill('Another-password-2027');
  await password.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Your password is changed.')).toHaveCount(0);
  await expect(password.getByLabel('Current password')).toHaveValue('not-my-password');
});
