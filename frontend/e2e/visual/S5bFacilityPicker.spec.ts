import { test, expect } from '@playwright/test';
import { fillFacility } from '../helpers';
import { S5, open, serve, still } from './fixtures';

test('S5b: the facility field searches as it is typed, recent first, the rest by type', async ({ page }) => {
  await serve(page, S5);
  await open(page, '/user/new');

  const sheet = page.getByRole('dialog', { name: 'New request' });
  await sheet.getByRole('button', { name: 'Add Plumbing' }).click();
  const plumbing = sheet.getByRole('region', { name: 'Plumbing' });
  await fillFacility(page, plumbing, 0, 'Mekatilili', [[1, 'Leaking tap or pipe', '12, 14', 'Drips all night']]);
  await plumbing.getByRole('button', { name: 'Add facility' }).click();
  await plumbing.getByRole('button', { name: 'Facility', exact: true }).nth(1).click();
  await page.getByRole('combobox', { name: 'Facility' }).fill('ki');

  const list = page.getByRole('listbox', { name: 'Facilities' });
  await expect(list.getByRole('group')).toHaveText([/^Recent/, /^Buildings/, /^Hostels/, /^Grounds \/ field/]);
  await expect(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await page.mouse.move(0, 0);

  await still(page);
  await expect(sheet).toHaveScreenshot('S5bFacilityPicker.png', { maxDiffPixelRatio: 0.02 });
});
