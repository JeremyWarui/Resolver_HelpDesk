import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { uniqueSuffix, login, USERS } from './helpers';

// The Service Catalogue end to end against the real backend: kinds of work → items → problems.

const table = (page: Page) => page.getByRole('table', { name: 'Service catalogue' });
const rows = (page: Page) => table(page).locator('[role="row"]').filter({ has: page.getByRole('cell') });
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search the catalogue' });
const chip = (page: Page, name: string) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name: new RegExp(`^${name}`) });

test('a problem added under an item opens at its priority, marked Urgent, then is renamed and deleted', async ({ page }) => {
  const name = `E2E problem ${uniqueSuffix()}`;
  await login(page, USERS.admin);
  await page.goto('/dashboard/catalogue');

  await page.getByRole('button', { name: 'Add problem' }).click();
  const form = page.getByRole('dialog', { name: 'New problem' });
  await form.getByRole('combobox', { name: 'Kind of work' }).click();
  await page.getByRole('option', { name: 'Plumbing' }).click();
  await form.getByRole('combobox', { name: 'Item' }).click();
  await page.getByRole('option', { name: 'Shower', exact: true }).click();
  await form.getByLabel('Problem').fill(name);
  await expect(form).toContainText(`${name} · Shower`);
  await form.getByRole('radio', { name: 'High' }).click();
  await form.getByRole('switch', { name: 'Urgent' }).click();
  await form.getByRole('button', { name: 'Add problem' }).click();
  await expect(form).toBeHidden();

  await chip(page, 'Plumbing').click();
  await search(page).fill(name);
  const row = rows(page).filter({ hasText: name });
  await expect(row).toContainText('High');
  await expect(row).toContainText('Urgent');
  await expect(table(page).getByRole('rowheader')).toContainText('Shower');

  await row.click();
  const edit = page.getByRole('dialog', { name });
  await edit.getByLabel('Problem').fill(`${name} v2`);
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await search(page).fill(`${name} v2`);
  await rows(page).filter({ hasText: `${name} v2` }).click();
  await page.getByRole('dialog', { name: `${name} v2` }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(rows(page).filter({ hasText: name })).toHaveCount(0);
});

/** The catalogue the seed imported. The file is the master, so an import leaves none of it out. */
const CATALOGUE = readFileSync(new URL('../../backend/apps/org/data/issue_catalogue.csv', import.meta.url), 'utf8');

/** Imports the catalogue with a Painting item of two problems and an "Other" item of one, and returns their names. */
async function importItems(page: Page) {
  const run = uniqueSuffix();
  const item = `E2E item ${run}`;
  const other = `Other ${item}`;
  const csv = `${CATALOGUE.trimEnd()}\nE2E-${run}-1,Painting,${item},Peeling,"Hostel, Building",\nE2E-${run}-2,Painting,${item},Stained,"Hostel, Building",\nE2E-${run}-3,Painting,${other},Something else,Hostel,\n`;
  await page.getByLabel('Catalogue CSV').setInputFiles({ name: 'catalogue.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText('3 problems and 2 items added')).toBeVisible();
  return { item, other };
}
const heading = (page: Page, item: string) => table(page).getByRole('button', { name: new RegExp(`^${item}`) });

test('importing the CSV adds its items, an item folds its problems away, and an Other item is To review', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/catalogue');
  const { item, other } = await importItems(page);

  await chip(page, 'Painting').click();
  await search(page).fill(item);
  const head = heading(page, item);
  await expect(head).toContainText('Hostel');
  await expect(head).toContainText('Building');
  await expect(rows(page).filter({ hasText: /Peeling|Stained/ })).toHaveCount(2);

  // A fold made while searching holds for that search; another search opens the group again.
  await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await expect(rows(page).filter({ hasText: 'Stained' })).toHaveCount(0);
  await search(page).fill('Stained');
  await expect(head).toHaveAttribute('aria-expanded', 'true');

  await search(page).fill('');
  await chip(page, 'To review').click();
  await expect(heading(page, other)).toBeVisible();
  await expect(heading(page, item)).toHaveCount(0);
});

test('the side form follows the row clicked, keeps the priority it was given, and sets where the item is shown', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/catalogue');
  const { item } = await importItems(page);
  await chip(page, 'Painting').click();
  await search(page).fill(item);

  await rows(page).filter({ hasText: 'Peeling' }).click();
  const peeling = page.getByRole('dialog', { name: 'Peeling' });
  await peeling.getByRole('radio', { name: 'High' }).click();
  await peeling.getByRole('button', { name: 'Save changes' }).click();
  await expect(peeling).toBeHidden();
  await expect(rows(page).filter({ hasText: 'Peeling' })).toContainText('High');

  // Another row clicked while a form is open opens that row's own values.
  await rows(page).filter({ hasText: 'Peeling' }).click();
  await page.getByRole('dialog', { name: 'Peeling' }).getByRole('radio', { name: 'Critical' }).click();
  await rows(page).filter({ hasText: 'Stained' }).click();
  const stained = page.getByRole('dialog', { name: 'Stained' });
  await expect(stained.getByLabel('Problem')).toHaveValue('Stained');
  await expect(stained.getByRole('radio', { name: 'Critical' })).toHaveAttribute('aria-checked', 'false');

  await stained.getByRole('group', { name: 'Shown in' }).getByRole('button', { name: 'Building' }).click();
  await stained.getByRole('button', { name: 'Save changes' }).click();
  await expect(stained).toBeHidden();
  await expect(heading(page, item)).not.toContainText('Building');

  // Opened straight from its address and saved untouched, the problem keeps its priority, and stays in view
  // under its own chip and open item.
  await rows(page).filter({ hasText: 'Peeling' }).click();
  await page.reload();
  await expect(chip(page, 'Painting')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('dialog', { name: 'Peeling' }).getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(chip(page, 'Painting')).toHaveAttribute('aria-pressed', 'true');
  await expect(heading(page, item)).toHaveAttribute('aria-expanded', 'true');
  await search(page).fill(item);
  await expect(rows(page).filter({ hasText: 'Peeling' })).toContainText('High');
});
