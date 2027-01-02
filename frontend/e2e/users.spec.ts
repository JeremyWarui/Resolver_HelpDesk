import { test, expect, type Page } from '@playwright/test';
import { choose, jobRows, login, ticketPopup, ticketTab, uniqueSuffix, USERS } from './helpers';

// The Users page: accounts added, changed in their cell or in the pop-up, and deactivated.
// The email is the whole identity: nothing here types a name, and changing the address renames the account.

const search = (page: Page, text: string) => page.getByRole('searchbox', { name: 'Search users' }).fill(text);
const person = (page: Page, email: string) => jobRows(page).filter({ hasText: email });

async function openUsers(page: Page) {
  await login(page, USERS.admin);
  await page.goto('/dashboard/users');
  await expect(jobRows(page).first()).toBeVisible({ timeout: 20_000 });
}

async function addUser(page: Page, email: string) {
  await page.getByRole('button', { name: 'Add user' }).click();
  const form = page.getByRole('dialog', { name: 'Add user' });
  await form.getByLabel('Email').fill(email);
  await choose(page, form, 'Campus', 'Nairobi');
  await form.getByRole('button', { name: 'Add user' }).click();
  await expect(form).toHaveCount(0, { timeout: 20_000 });
}

test('an account is added with no password to type, renamed by its address, then deactivated', async ({ page }) => {
  const suffix = uniqueSuffix();
  const email = `e2e.${suffix}@example.test`;
  const renamed = `e2e.${suffix}r@example.test`;
  await openUsers(page);

  await ticketTab(page, 'Heads').click();
  await expect(jobRows(page).first()).toBeVisible();
  for (const role of await jobRows(page).getByRole('combobox', { name: /^Role of / }).allInnerTexts()) expect(['HOS', 'HOD']).toContain(role);
  await ticketTab(page, 'All').click();

  await page.getByRole('button', { name: 'Add user' }).click();
  await expect(page.getByRole('dialog').locator('input[type=password]')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await addUser(page, email);

  await search(page, email);
  await expect(person(page, email)).toContainText(new RegExp(`E2e ${suffix}`, 'i'));
  await expect(person(page, email)).toContainText('Never');
  await person(page, email).getByText(email).click();
  await ticketPopup(page).getByLabel('Email').fill(renamed);
  await ticketPopup(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await search(page, renamed);
  await expect(person(page, renamed)).toContainText(new RegExp(`E2e ${suffix}r`, 'i'));
  await person(page, renamed).getByText(renamed).click();
  await ticketPopup(page).getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Deactivated, never deleted.
  await ticketTab(page, 'Deactivated').click();
  await expect(person(page, renamed)).toContainText('Deactivated');
});

test('a role and a campus change in their cells, and making someone a technician asks for the sections', async ({ page }) => {
  const suffix = uniqueSuffix();
  const email = `cell.${suffix}@example.test`;
  await openUsers(page);
  await addUser(page, email);
  await search(page, email);
  const row = person(page, email);

  await row.getByRole('combobox', { name: /^Campus of / }).click();
  await page.getByRole('option', { name: 'Mombasa' }).click();
  await expect(row.getByRole('combobox', { name: /^Campus of / })).toHaveText('Mombasa');

  await row.getByRole('combobox', { name: /^Role of / }).click();
  await page.getByRole('option', { name: 'Technician', exact: true }).click();
  const form = ticketPopup(page);
  await expect(form.getByRole('combobox', { name: 'Role' })).toHaveText('Technician');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByRole('alert')).toContainText('at least one section');
  await form.getByRole('checkbox', { name: 'Plumbing' }).check();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row).toContainText('Plumbing');
});

test('moving several people to a campus leaves a head in their post', async ({ page }) => {
  const email = `kimani.${uniqueSuffix()}@example.test`;
  await openUsers(page);
  await addUser(page, email);
  await search(page, 'kimani');
  await expect(person(page, email)).toBeVisible();
  for (const who of [email, USERS.hos]) await person(page, who).getByRole('checkbox').check();

  await page.getByRole('combobox', { name: 'Move to campus' }).click();
  await page.getByRole('option', { name: 'Mombasa' }).click();

  await expect(page.getByText('1 person moved to Mombasa. 1 not moved')).toBeVisible();
  await expect(person(page, email)).toContainText('Mombasa');
  await expect(person(page, USERS.hos)).toContainText('Nairobi');
  await expect(person(page, USERS.hos)).toContainText('HOS');
});
