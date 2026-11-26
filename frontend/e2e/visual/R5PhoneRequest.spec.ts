import { test, expect } from '@playwright/test';
import { fillFacility } from '../helpers';
import { S5, open, rest, serve, still } from './fixtures';

test.use({ viewport: { width: 390, height: 844 } });

test('R5: the same sheet on a phone, one kind of work at a time', async ({ page }) => {
  await serve(page, S5);
  await open(page, '/user/new');

  const sheet = page.getByRole('dialog', { name: 'New request' });
  await sheet.getByRole('button', { name: 'Plumbing' }).click();
  const plumbing = sheet.getByRole('region', { name: 'Plumbing' });
  await fillFacility(page, plumbing, 0, 'Hostel', 'Mekatilili', [[1, 'Leaking tap or pipe', 'Room 12, 14', 'Drips all night']]);
  await plumbing.getByRole('button', { name: 'Add facility' }).click();
  await fillFacility(page, plumbing, 1, 'Office', 'Administration Block', [[2, 'Blocked toilet, sink or drain', 'Ground floor washroom']]);

  await expect(sheet.getByRole('button', { name: 'Plumbing · 3' })).toBeVisible();
  await expect(sheet.locator('footer')).toContainText('3 jobs · 2 facilities');
  await rest(page);

  await still(page);
  await expect(page).toHaveScreenshot('R5PhoneRequest.png', { maxDiffPixelRatio: 0.02 });
});
