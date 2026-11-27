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

test('catalogue CRUD: trade, service item, edit, delete', async ({ page }) => {
  const suffix = uniqueSuffix();
  const tradeName = `E2E Trade ${suffix}`;
  const tradeNameEdited = `${tradeName} v2`;
  const itemName = `E2E Item ${suffix}`;

  await loginAsAdmin(page);
  await page.goto('/dashboard/catalogue');

  await page.getByRole('button', { name: 'Add trade' }).click();
  const newTrade = page.getByRole('dialog', { name: 'New trade' });
  await newTrade.getByLabel('Name').fill(tradeName);
  await newTrade.getByLabel('Code').fill(`T${suffix.slice(-4)}`);
  await newTrade.getByRole('button', { name: 'Add trade' }).click();
  await expect(newTrade).toBeHidden();

  // A service item under it.
  await page.getByRole('button', { name: 'Add item' }).click();
  const newItem = page.getByRole('dialog', { name: 'New item' });
  await newItem.getByRole('combobox', { name: 'Trade' }).click();
  await page.getByRole('option', { name: tradeName }).click();
  await newItem.getByLabel('Name').fill(itemName);
  await newItem.getByRole('button', { name: 'Add item' }).click();
  await expect(newItem).toBeHidden();
  await expect(rows(page).filter({ hasText: itemName })).toContainText(tradeName);

  // Rename the trade, under the Trades chip.
  await chip(page, 'Trades').click();
  await rows(page).filter({ hasText: tradeName }).click();
  const editTrade = page.getByRole('dialog', { name: tradeName });
  await editTrade.getByLabel('Name').fill(tradeNameEdited);
  await editTrade.getByRole('button', { name: 'Save changes' }).click();
  await expect(rows(page).filter({ hasText: tradeNameEdited })).toBeVisible();

  // Delete the item, then the trade.
  await chip(page, 'All items').click();
  await rows(page).filter({ hasText: itemName }).click();
  await page.getByRole('dialog', { name: itemName }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(rows(page).filter({ hasText: itemName })).toHaveCount(0);

  await chip(page, 'Trades').click();
  await rows(page).filter({ hasText: tradeNameEdited }).click();
  await page.getByRole('dialog', { name: tradeNameEdited }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(rows(page).filter({ hasText: tradeNameEdited })).toHaveCount(0);
});
