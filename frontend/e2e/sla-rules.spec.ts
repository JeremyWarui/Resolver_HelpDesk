import { test, expect, type Page } from '@playwright/test';
import { settled, login, USERS } from './helpers';

// SLA Rules: a row per priority, its four times edited in minutes in the
// side form. Self-cleaning: every value changed here is put back.

const row = (page: Page, name: string) => page.getByRole('table', { name: 'Priorities' }).locator('[role="row"]').filter({ hasText: name });

test('a priority target is edited in the side form, and put back', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/sla-rules');
  await expect(page.getByRole('table', { name: 'Priorities' }).locator('[role="row"]').filter({ has: page.getByRole('cell') })).toHaveCount(4, { timeout: 20_000 });

  // The row's figures load after its targets; read it once both are in.
  await settled(page);
  const low = row(page, 'Low');
  const before = (await low.textContent())!.trim();
  await low.click();
  const form = page.getByRole('dialog', { name: 'Low' });
  const input = form.getByLabel('Assign within');
  const original = await input.inputValue();
  await input.fill(String(Number(original) + 1));
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toHaveCount(0);
  await expect(low).not.toHaveText(before);

  await low.click();
  await page.getByRole('dialog', { name: 'Low' }).getByLabel('Assign within').fill(original);
  await page.getByRole('dialog', { name: 'Low' }).getByRole('button', { name: 'Save changes' }).click();
  await expect(low).toHaveText(before);
});

test('a target the server refuses keeps the form open with the reason', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/sla-rules');

  // A response target longer than the resolution target is out of order.
  await row(page, 'Critical').click();
  const form = page.getByRole('dialog', { name: 'Critical' });
  await form.getByLabel('Assign within').fill('999999');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(/Must be at least/).first()).toBeVisible();
  await expect(form).toBeVisible();
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toHaveCount(0);
});
