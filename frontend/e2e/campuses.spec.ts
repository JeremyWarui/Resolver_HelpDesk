import { test, expect } from '@playwright/test';
import { jobRows, login, ticketPopup, ticketTab, uniqueSuffix, USERS } from './helpers';

// The Campuses page end to end against the real backend: who runs each one, and the admin's changes.

// Self-cleaning: the campus is new, so nothing points at it and it deletes.
test('the table names each campus’s HOS, and a campus is added, renamed and deleted', async ({ page }) => {
  const suffix = uniqueSuffix();
  const name = `E2E Campus ${suffix}`;
  const code = `E${suffix.slice(-5)}`.toUpperCase();
  const row = (text: string) => jobRows(page).filter({ hasText: text });

  await login(page, USERS.admin);
  await page.goto('/dashboard/campuses');
  await expect(jobRows(page)).toHaveCount(5, { timeout: 20_000 });
  // The seed makes Peter Kimani the Nairobi HOS.
  await expect(row('Nairobi')).toContainText('Peter Kimani');

  await page.getByRole('button', { name: 'Add campus' }).click();
  const add = page.getByRole('dialog', { name: 'Add campus' });
  await add.getByLabel('Name').fill(name);
  await add.getByLabel('Code').fill(code);
  await add.getByRole('button', { name: 'Add campus' }).click();
  await expect(add).toHaveCount(0);

  // A new campus has nobody in either post.
  await ticketTab(page, 'Post empty').click();
  await expect(row(name)).toContainText('NobodyNobody');
  await row(name).getByRole('button', { name }).click();
  const panel = ticketPopup(page);
  await expect(panel.getByRole('button', { name: 'Appoint HOS' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Add a Plumbing technician' })).toBeVisible();
  await panel.getByRole('button', { name: 'Edit' }).click();
  await panel.getByLabel('Name').fill(`${name} East`);
  await panel.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await row(`${name} East`).getByRole('button', { name: `${name} East` }).click();
  await panel.getByRole('button', { name: 'Edit' }).click();
  await panel.getByRole('button', { name: 'Delete' }).click();
  const ask = page.getByRole('dialog', { name: `Delete ${name} East?` });
  await ask.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row(name)).toHaveCount(0);
});
