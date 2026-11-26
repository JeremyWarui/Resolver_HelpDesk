import { test, expect, type Locator } from '@playwright/test';
import { fillFacility } from '../helpers';
import { S5, open, rest, serve, still } from './fixtures';

test('R3: a sent request says which section takes which jobs', async ({ page }) => {
  await serve(page, S5);
  await open(page, '/user/new');

  const sheet = page.getByRole('dialog', { name: 'New request' });
  const kind = async (name: string) => {
    await sheet.getByRole('button', { name: `Add ${name}` }).click();
    return sheet.getByRole('region', { name });
  };
  const addFacility = (section: Locator) => section.getByRole('button', { name: 'Add facility' }).click();

  const plumbing = await kind('Plumbing');
  await fillFacility(page, plumbing, 0, 'Hostel', 'Mekatilili', [[1, 'Leaking tap or pipe', 'Room 12, 14']]);
  await addFacility(plumbing);
  await fillFacility(page, plumbing, 1, 'Office', 'Administration Block', [[2, 'Blocked toilet, sink or drain', 'Ground floor washroom']]);
  await addFacility(plumbing);
  await fillFacility(page, plumbing, 2, 'Building', 'Main Kitchen', [[3, 'Burst pipe', 'Under the sink']]);

  const electrical = await kind('Electrical');
  await fillFacility(page, electrical, 0, 'Hostel', 'Mekatilili', [[1, 'Lighting fault', 'Room 14']]);
  await addFacility(electrical);
  await fillFacility(page, electrical, 1, 'Office', 'Administration Block', [[2, 'Power outage in room', 'Office 3']]);
  await addFacility(electrical);
  await fillFacility(page, electrical, 2, 'Building', 'Main Kitchen', [[3, 'Faulty appliance', 'Cooking area']]);

  await fillFacility(page, await kind('Carpentry'), 0, 'Hostel', 'Wamalwa', [[1, 'Broken door handle', 'Room 4'], [2, 'Loose window hinge', 'Room 6']]);
  await fillFacility(page, await kind('Masonry'), 0, 'Building', 'Main Kitchen', [[1, 'Plaster repair', 'Store'], [2, 'Cracked floor tile', 'Store']]);
  await fillFacility(page, await kind('Painting'), 0, 'Office', 'Administration Block', [[1, 'Peeling paint', 'Office 3']]);

  await sheet.getByRole('button', { name: 'Review and submit' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send request' }).click();

  const sent = page.getByRole('dialog', { name: 'Request sent' });
  await expect(sent).toContainText('Job card JC-NRB-00042 has 12 jobs.');
  await expect(sent.getByRole('list', { name: 'Sections' }).getByRole('listitem')).toHaveCount(5);
  await rest(page);

  await still(page);
  await expect(sent).toHaveScreenshot('R3Submitted.png', { maxDiffPixelRatio: 0.02 });
});
