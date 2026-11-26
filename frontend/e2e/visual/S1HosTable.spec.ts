import { test, expect } from '@playwright/test';
import { S1, open, serve, still } from './fixtures';

test('S1: the HOS ticks a job card and picks who to assign it to', async ({ page }) => {
  await serve(page, S1);
  await open(page, '/hos/tickets');

  await page.getByRole('button', { name: /^Unassigned/ }).click();
  await page.getByRole('button', { name: 'Trade: every trade' }).click();
  await page.getByRole('menuitemradio', { name: 'Plumbing' }).click();
  await page.getByRole('checkbox', { name: 'Select all on JC-NRB-00042' }).click();

  const bar = page.getByRole('toolbar', { name: 'Bulk actions' });
  await bar.getByRole('combobox', { name: 'Assign to' }).click();
  await page.getByRole('option', { name: /Esther Wairimu · 3 active/ }).click();
  await expect(bar.getByRole('button', { name: 'Assign 4 jobs' })).toBeEnabled();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('S1HosTable.png', { maxDiffPixelRatio: 0.02 });
});
