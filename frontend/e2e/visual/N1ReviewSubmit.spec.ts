import { test, expect, type Locator } from '@playwright/test';
import { fillFacility } from '../helpers';
import { N1, open, rest, serve, still } from './fixtures';

const photos = (section: Locator, row: number, n: number) => section.getByLabel(`Photo file for row ${row}`).setInputFiles(
  Array.from({ length: n }, (_, i) => ({ name: `p${i}.png`, mimeType: 'image/png', buffer: Buffer.from('png') })));

test('N1: the review lists every job by section, a room split says so, and the contact comes from the profile', async ({ page }) => {
  await serve(page, N1);
  await open(page, '/user/new');

  const sheet = page.getByRole('dialog', { name: 'New request' });
  await sheet.getByRole('button', { name: 'Add Plumbing' }).click();
  const plumbing = sheet.getByRole('region', { name: 'Plumbing' });
  await fillFacility(page, plumbing, 0, 'Mekatilili', [[1, 'Leaking tap or pipe', '12, 14', 'Drips all night']]);
  await photos(plumbing, 1, 1);
  await plumbing.getByRole('button', { name: 'Add facility' }).click();
  await fillFacility(page, plumbing, 1, 'Administration Block', [[2, 'Blocked toilet, sink or drain', 'GF washroom']]);
  await plumbing.getByRole('button', { name: 'Add facility' }).click();
  await fillFacility(page, plumbing, 2, 'Lower Staff Estate', [
    [3, 'Leaking tap or pipe', 'Caroline Wafula', 'House 7, kitchen sink'],
    [4, 'Blocked toilet, sink or drain', 'John Otieno', 'Behind the water tank'],
  ]);
  await sheet.getByRole('button', { name: 'Add Electrical' }).click();
  const electrical = sheet.getByRole('region', { name: 'Electrical' });
  await fillFacility(page, electrical, 0, 'Mekatilili', [[1, 'Lighting fault', '14', 'Bulb flickers']]);
  await photos(electrical, 1, 2);
  await electrical.getByRole('button', { name: 'Add facility' }).click();
  await fillFacility(page, electrical, 1, 'Administration Block', [[2, 'Socket not working', 'Office 12']]);

  await sheet.getByRole('button', { name: 'Review and submit' }).click();
  const review = page.getByRole('dialog', { name: 'Review and submit' });
  await expect(review.getByText('Room 12 and Room 14 became two jobs, so each room is tracked on its own.')).toBeVisible();
  await expect(review.getByRole('textbox', { name: 'Contact number' })).toHaveValue('0712 345 678');
  await expect(review.getByRole('button', { name: 'Send 7 jobs' })).toBeVisible();
  await rest(page);

  await still(page);
  await expect(review).toHaveScreenshot('N1ReviewSubmit.png', { maxDiffPixelRatio: 0.02 });
});
