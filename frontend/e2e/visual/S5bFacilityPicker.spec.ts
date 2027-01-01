import { test, expect } from '@playwright/test';
import { rowCells } from '../helpers';
import { S5, open, serve, still } from './fixtures';

test('S5b: the building field lists the ones used before, then the rest', async ({ page }) => {
  await serve(page, S5);
  await open(page, '/user/new');
  await rowCells(page, 1).building.click();

  const list = page.getByRole('listbox', { name: 'Building, row 1' });
  await expect(list.getByRole('group')).toHaveText([/^Used before/, /^All buildings/]);
  await expect(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await page.mouse.move(0, 0);

  await still(page);
  await expect(page).toHaveScreenshot('S5bFacilityPicker.png');
});
