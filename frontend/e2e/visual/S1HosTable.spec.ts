import { test, expect, type Page } from '@playwright/test';
import { ticketTab } from '../helpers';
import { S1, open, serve, still } from './fixtures';

/** The HOS's unassigned Plumbing, with every job on one card ticked. */
async function tickCard(page: Page) {
  await serve(page, S1);
  await open(page, '/hos/tickets');
  await ticketTab(page, 'Unassigned').click();
  await page.getByRole('button', { name: 'Section: all' }).click();
  await page.getByRole('menuitemradio', { name: 'Plumbing' }).click();
  await page.getByRole('button', { name: /^Group by:/ }).click();
  await page.getByRole('menuitemradio', { name: 'Job card' }).click();
  await page.getByRole('checkbox', { name: 'Select all on JC-NRB-00042' }).click();
  return page.getByRole('toolbar', { name: 'Bulk actions' });
}

test('S1: the HOS ticks a job card, and the filters give way to what can be done with it', async ({ page }) => {
  const strip = await tickCard(page);
  await expect(strip).toContainText('4 selected');
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('S1HosTable.png');
});

test('S1b: the ticked jobs are handed out in one dialog', async ({ page }) => {
  const strip = await tickCard(page);
  await strip.getByRole('button', { name: 'Assign 4 tickets' }).click();
  const dialog = page.getByRole('dialog', { name: 'Assign 4 tickets' });
  await dialog.getByRole('combobox', { name: 'Assign every Plumbing ticket to' }).click();
  await page.getByRole('option', { name: /Esther Wairimu · 3 active/ }).click();
  await expect(dialog.getByRole('button', { name: 'Assign 4 tickets' })).toBeEnabled();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('S1bAssignDialog.png');
});
