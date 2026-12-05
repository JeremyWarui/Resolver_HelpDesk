import { test, expect, type Page } from '@playwright/test';
import { apiGet, uniqueSuffix, USERS, login } from './helpers';

// The Users setup page: create, search, edit, deactivate, each in the side form.
//
// The email is the whole identity — nothing here types a name or a username —
// and the edit step proves that changing the address renames the account.

const rows = (page: Page) => page.getByRole('table', { name: 'Users' }).locator('[role="row"]').filter({ has: page.getByRole('cell') });
const search = (page: Page, text: string) => page.getByRole('searchbox', { name: 'Search users' }).fill(text);
const chip = (page: Page, name: string) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name: new RegExp(`^${name}`) });

test('users: create, search, edit, deactivate', async ({ page }) => {
  const suffix = uniqueSuffix();
  const email = `e2e.${suffix}@example.test`;
  const emailEdited = `e2e.${suffix}.renamed@example.test`;

  await login(page, USERS.admin);
  await page.goto('/dashboard/users');

  await page.getByRole('button', { name: 'Add user' }).click();
  const form = page.getByRole('dialog', { name: 'New user' });
  await form.getByLabel('Email').fill(email);
  // The name is the address's, never typed.
  await expect(form.getByLabel('Full name')).toHaveValue(new RegExp(`^E2e ${suffix}`, 'i'));
  await form.getByLabel('Password', { exact: true }).fill('E2ePlaywright123!');
  await form.getByRole('combobox', { name: 'Campus' }).click();
  await page.getByRole('option').first().click();
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(form).toHaveCount(0);

  await search(page, email);
  await rows(page).filter({ hasText: email }).click();
  const edit = page.getByRole('dialog').filter({ has: page.getByLabel('Email') });
  await edit.getByLabel('Email').fill(emailEdited);
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toHaveCount(0);

  await search(page, emailEdited);
  await rows(page).filter({ hasText: emailEdited }).click();
  await page.getByRole('switch', { name: 'Active' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();

  // Deactivated, never deleted: it moves under Deactivated, reading Off.
  await chip(page, 'Deactivated').click();
  await expect(rows(page).filter({ hasText: emailEdited })).toContainText('Off');
});

test('Needs fixing lists the accounts the server flags, and the form says what is wrong', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/users');
  type Row = { email: string; is_active: boolean; problems: { label: string }[] };
  const body = await apiGet<Row[] | { results: Row[] }>(page, '/users/?page_size=100');
  const users = Array.isArray(body) ? body : body.results;
  const flagged = users.filter((u) => u.is_active && u.problems.length > 0);

  await chip(page, 'Needs fixing').click();
  if (!flagged.length) {
    await expect(page.getByText('Nobody here')).toBeVisible();
    return;
  }
  await expect(rows(page)).toHaveCount(flagged.length);
  await rows(page).filter({ hasText: flagged[0].email }).click();
  await expect(page.getByRole('note').filter({ hasText: flagged[0].problems[0].label })).toBeVisible();
});

// A requester's role carries no campus, so the row reads the home campus they chose.
test('the campus on the row is the campus a requester chose', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/users');
  await search(page, USERS.requester);
  await expect(rows(page).filter({ hasText: USERS.requester })).toContainText('Nairobi');
});

test('Heads narrows the register to the section and department heads', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/users');
  await chip(page, 'Heads').click();
  await expect(rows(page).first()).toBeVisible();
  for (const role of await rows(page).locator('[role="cell"]:nth-child(2)').allInnerTexts()) expect(['HOS', 'HOD']).toContain(role);
});
