import { test, expect } from '@playwright/test';
import { API, bearer, loginAsAdmin, uniqueSuffix } from './helpers';

// The facility side form sends what FacilitySerializer accepts: a name, a
// campus and the facility_type FK. tsc cannot see a payload that describes a
// different API than the one being called, so this drives the form.
test('a facility can actually be created and renamed', async ({ page }) => {
  const name = `E2E Block ${uniqueSuffix()}`;

  await loginAsAdmin(page);
  await page.goto('/dashboard/facilities');
  await page.getByRole('button', { name: 'Add facility' }).click();
  const form = page.getByRole('dialog', { name: 'New facility' });
  await form.getByLabel('Name').fill(name);
  await form.getByRole('combobox', { name: 'Campus' }).click();
  await page.getByRole('option').first().click();
  // The type list comes from GET /facility-types/ and carries the FK id.
  await form.getByRole('combobox', { name: 'Type' }).click();
  await page.getByRole('option').first().click();

  const created = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/facilities/') && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Add facility' }).click();
  const response = await created;
  expect(response.status(), `create must succeed; got ${response.status()} ${await response.text()}`).toBe(201);
  const body = await response.json();
  await expect(form).toBeHidden({ timeout: 20_000 });

  await page.getByRole('searchbox', { name: 'Search facilities' }).fill(name);
  const row = page.getByRole('table', { name: 'Facilities' }).locator('[role="row"]').filter({ hasText: name });
  await expect(row).toBeVisible({ timeout: 20_000 });

  // The form must actually PATCH, not report a save it never made.
  const renamed = `${name} Renamed`;
  await row.click();
  const edit = page.getByRole('dialog', { name });
  await edit.getByLabel('Name').fill(renamed);
  const saved = page.waitForResponse((r) => r.url().includes('/facilities/') && r.request().method() === 'PATCH');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  const patch = await saved;
  expect(patch.status(), `update must persist; got ${await patch.text()}`).toBe(200);
  expect((await patch.json()).name).toBe(renamed);

  // There is no delete on this page, so clean up through the API rather than leave a row behind on every run.
  const token = await bearer(page);
  const cleanup = await page.request.delete(`${API}/facilities/${body.id}/`, { headers: { Authorization: `Bearer ${token}` } });
  expect(cleanup.status()).toBe(204);
});
