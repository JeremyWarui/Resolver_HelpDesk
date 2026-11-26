import { test, expect } from '@playwright/test';
import { fillFacility } from '../helpers';
import { S5, open, rest, serve, still } from './fixtures';

test('S5: a requester writes plumbing jobs at three facilities on one sheet', async ({ page }) => {
  await serve(page, S5);
  await open(page, '/user/new');

  const sheet = page.getByRole('dialog', { name: 'New request' });
  await sheet.getByRole('button', { name: 'Add Plumbing' }).click();
  const plumbing = sheet.getByRole('region', { name: 'Plumbing' });
  await fillFacility(page, plumbing, 0, 'Hostel', 'Mekatilili', [[1, 'Leaking tap or pipe', 'Room 12, 14', 'Drips all night']]);
  await plumbing.getByRole('button', { name: 'Add facility' }).click();
  await fillFacility(page, plumbing, 1, 'Office', 'Administration Block', [[2, 'Blocked toilet, sink or drain', 'Ground floor washroom']]);
  await plumbing.getByRole('button', { name: 'Add facility' }).click();
  await fillFacility(page, plumbing, 2, 'Building', 'Main Kitchen', [[3, 'Burst pipe', 'Under the sink', 'Flooding the floor']]);

  // One issue in two rooms is two jobs.
  await expect(sheet.getByText('2 jobs', { exact: true })).toBeVisible();
  await expect(sheet.locator('footer')).toContainText('4 jobs · 3 facilities · goes to Plumbing');
  await rest(page);

  await still(page);
  await expect(sheet).toHaveScreenshot('S5NewRequest.png', { maxDiffPixelRatio: 0.02 });
});
