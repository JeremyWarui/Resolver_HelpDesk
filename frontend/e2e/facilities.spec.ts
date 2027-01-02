import { test, expect } from '@playwright/test';
import { choose, jobRows, login, ticketPopup, uniqueSuffix, USERS } from './helpers';

// The Facilities page: every building, how it stands, and the admin's changes to it.

// The form sends what FacilitySerializer accepts. tsc cannot see a payload that
// describes a different API than the one being called, so this drives the form.
test('a facility can actually be created and renamed', async ({ page }) => {
  const name = `E2E Block ${uniqueSuffix()}`;
  await login(page, USERS.admin);
  await page.goto('/dashboard/facilities');
  await page.getByRole('button', { name: 'Add facility' }).click();
  const form = page.getByRole('dialog', { name: 'Add facility' });
  await form.getByLabel('Name').fill(name);
  await form.getByLabel('About').fill('Block C');
  await choose(page, form, 'Campus', /./);
  // The type list comes from GET /facility-types/ and carries the FK id.
  await choose(page, form, 'Type', /./);

  const created = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/facilities/') && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Add facility' }).click();
  const response = await created;
  expect(response.status(), `create must succeed; got ${response.status()}`).toBe(201);
  expect((await response.json()).detail).toBe('Block C');
  await expect(form).toHaveCount(0);

  await page.getByRole('searchbox', { name: 'Search facilities' }).fill(name);
  const row = jobRows(page).filter({ hasText: name });
  await expect(row).toContainText('Block C');

  // A building opens to read first; Edit turns it into the form, which must actually PATCH.
  const renamed = `${name} Renamed`;
  await row.getByRole('button', { name }).click();
  await expect(ticketPopup(page)).toContainText('Nothing is open here.');
  await ticketPopup(page).getByRole('button', { name: 'Edit' }).click();
  await ticketPopup(page).getByLabel('Name').fill(renamed);
  const saved = page.waitForResponse((r) => r.url().includes('/facilities/') && r.request().method() === 'PATCH');
  await ticketPopup(page).getByRole('button', { name: 'Save' }).click();
  const patch = await saved;
  expect(patch.status(), 'update must persist').toBe(200);
  expect((await patch.json()).name).toBe(renamed);
  await expect(jobRows(page).filter({ hasText: renamed })).toBeVisible();
});
