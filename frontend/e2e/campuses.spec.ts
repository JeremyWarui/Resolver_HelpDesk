import { test, expect, type Page } from '@playwright/test';
import { uniqueSuffix, login, USERS } from './helpers';

// The campus register, end to end against the real backend. Each campus is a
// row read from /campus-roster/, naming its head of section and counting its
// technicians.

const rows = (page: Page) => page.getByRole('table', { name: 'Campuses' }).locator('[role="row"]').filter({ has: page.getByRole('cell') });

test('each campus row names its head of section and counts its technicians', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/campuses');
  await expect(rows(page)).toHaveCount(5, { timeout: 20_000 });
  // The seed makes Peter Kimani the Nairobi HOS.
  await expect(rows(page).filter({ hasText: 'Nairobi' })).toContainText('Peter Kimani');
});

// Self-cleaning: the campus is new, so nothing points at it and it deletes.
test('campus CRUD: add, edit, delete', async ({ page }) => {
  const suffix = uniqueSuffix();
  const name = `E2E Campus ${suffix}`;
  const code = `E${suffix.slice(-5)}`.toUpperCase();

  await login(page, USERS.admin);
  await page.goto('/dashboard/campuses');

  await page.getByRole('button', { name: 'Add campus' }).click();
  const add = page.getByRole('dialog', { name: 'New campus' });
  await add.getByLabel('Name').fill(name);
  await add.getByLabel('Code').fill(code);
  await add.getByLabel('Location').fill('Old town');
  await add.getByRole('button', { name: 'Add campus' }).click();
  await expect(add).toBeHidden();

  // A new campus has nobody behind it yet.
  const row = rows(page).filter({ hasText: name });
  await expect(row).toContainText('Old town');
  await expect(row).toContainText('Vacant');

  await row.click();
  const edit = page.getByRole('dialog', { name });
  await edit.getByLabel('Location').fill('New town');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(rows(page).filter({ hasText: name })).toContainText('New town');

  await rows(page).filter({ hasText: name }).click();
  await page.getByRole('dialog', { name }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(rows(page).filter({ hasText: name })).toHaveCount(0);
});
