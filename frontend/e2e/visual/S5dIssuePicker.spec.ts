import { test, expect } from '@playwright/test';
import { fillFacility } from '../helpers';
import { S5D, open, serve, still } from './fixtures';

test('S5d: the issue field searches problem and item, the most reported at the facility first', async ({ page }) => {
  await serve(page, S5D);
  await open(page, '/user/new');

  const sheet = page.getByRole('dialog', { name: 'New Ticket' });
  await sheet.getByRole('button', { name: 'Add Plumbing' }).click();
  const plumbing = sheet.getByRole('region', { name: 'Plumbing' });
  await fillFacility(page, plumbing, 0, 'Mekatilili', [
    [1, 'Tap dripping', '12, 14', 'Drips all night'],
    [2, 'Bathroom or room flooding', '21', 'Water under the door'],
  ]);
  await plumbing.getByRole('button', { name: 'Add issue' }).click();
  await plumbing.getByRole('textbox', { name: 'Room for row 3' }).fill('21');
  await plumbing.getByRole('button', { name: 'Issue for row 3', exact: true }).click();
  await page.getByRole('combobox', { name: 'Issue for row 3' }).fill('tap');

  await expect(page.getByRole('group', { name: 'Most reported at Mekatilili' }).getByRole('option')).toHaveCount(2);
  await expect(page.getByRole('group', { name: 'Other matches' }).getByRole('option')).toHaveCount(4);
  await expect(sheet.locator('footer')).toContainText('3 jobs · 1 facility · goes to Plumbing');

  await still(page);
  await expect(sheet).toHaveScreenshot('S5dIssuePicker.png', { maxDiffPixelRatio: 0.02 });
});
