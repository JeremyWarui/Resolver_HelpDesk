import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin, uniqueSuffix } from './helpers';

// Service Catalogue CRUD, end to end against the real backend.
//
// Two levels, matching `org`: Trade → ServiceItem. Nothing sits above a trade —
// Maintenance is the only section there is.
//
// Self-cleaning: the item goes first, then the trade it hung off. Neither has
// tickets against it, so neither trips the PROTECT on Ticket.service_item.

const rows = (page: Page) => page.getByRole('table', { name: 'Service catalogue' }).locator('[role="row"]').filter({ has: page.getByRole('cell') });
const chip = (page: Page, name: string) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name: new RegExp(`^${name}`) });

test('catalogue CRUD: a kind of work, an issue under it with a default priority, edit, delete', async ({ page }) => {
  const suffix = uniqueSuffix();
  const tradeName = `E2E Trade ${suffix}`;
  const tradeNameEdited = `${tradeName} v2`;
  const itemName = `E2E Item ${suffix}`;

  await loginAsAdmin(page);
  await page.goto('/dashboard/catalogue');

  await page.getByRole('button', { name: 'Add kind of work' }).click();
  const newTrade = page.getByRole('dialog', { name: 'New kind of work' });
  await newTrade.getByLabel('Name').fill(tradeName);
  await newTrade.getByLabel('Code').fill(`T${suffix.slice(-4)}`);
  await newTrade.getByRole('button', { name: 'Add kind of work' }).click();
  await expect(newTrade).toBeHidden();

  // An issue under it, opening jobs at High.
  await page.getByRole('button', { name: 'Add issue' }).click();
  const newItem = page.getByRole('dialog', { name: 'New issue' });
  await newItem.getByRole('combobox', { name: 'Kind of work' }).click();
  await page.getByRole('option', { name: tradeName }).click();
  await newItem.getByLabel('Issue name').fill(itemName);
  await newItem.getByRole('radio', { name: 'High' }).click();
  await newItem.getByRole('button', { name: 'Add issue' }).click();
  await expect(newItem).toBeHidden();
  await chip(page, tradeName).click();
  await expect(rows(page).filter({ hasText: itemName })).toContainText('High');

  // Rename the kind of work, under its own chip.
  await chip(page, 'Kinds of work').click();
  await rows(page).filter({ hasText: tradeName }).click();
  const editTrade = page.getByRole('dialog', { name: tradeName });
  await editTrade.getByLabel('Name').fill(tradeNameEdited);
  await editTrade.getByRole('button', { name: 'Save changes' }).click();
  await expect(rows(page).filter({ hasText: tradeNameEdited })).toBeVisible();

  // Delete the issue, which no job has used, then the kind of work.
  await chip(page, tradeNameEdited).click();
  await rows(page).filter({ hasText: itemName }).click();
  await page.getByRole('dialog', { name: itemName }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(rows(page).filter({ hasText: itemName })).toHaveCount(0);

  await chip(page, 'Kinds of work').click();
  await rows(page).filter({ hasText: tradeNameEdited }).click();
  await page.getByRole('dialog', { name: tradeNameEdited }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(rows(page).filter({ hasText: tradeNameEdited })).toHaveCount(0);
});
