import { test, expect } from '@playwright/test';
import { fillRow } from '../helpers';
import { S5, open, rest, serve, still } from './fixtures';

test.use({ viewport: { width: 390, height: 844 } });

test('R5: the same form on a phone, each problem a card of its own', async ({ page }) => {
  await serve(page, S5);
  await open(page, '/user/new');
  await fillRow(page, 1, { building: 'Mekatilili', issue: 'Leaking tap or pipe', where: '12', description: 'Drips all night' });
  await fillRow(page, 2, { building: 'Administration Block', issue: 'Lighting fault', where: 'Office 12' });
  await expect(page.getByRole('button', { name: 'Send 2 tickets' })).toBeVisible();
  await rest(page);

  await still(page);
  await expect(page).toHaveScreenshot('R5PhoneRequest.png');
});
