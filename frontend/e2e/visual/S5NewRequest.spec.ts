import { test, expect } from '@playwright/test';
import { fillRow, rowCells } from '../helpers';
import { S5, open, rest, serve, still } from './fixtures';

test('S5: a requester writes jobs for two sections at three buildings, a row each', async ({ page }) => {
  await serve(page, S5);
  await open(page, '/user/new');
  await fillRow(page, 1, { building: 'Mekatilili', issue: 'Leaking tap or pipe', where: '12, 14', description: 'Drips all night' });
  await page.getByRole('button', { name: 'Add row' }).click();
  await expect(rowCells(page, 2).where).toHaveValue('Room 14');
  await fillRow(page, 3, { building: 'Administration Block', issue: 'Lighting fault', where: 'Office 12' });
  await fillRow(page, 4, { building: 'Lower Staff Estate', issue: 'Blocked toilet, sink or drain', where: 'Caroline Wafula', description: 'House 7, kitchen sink' });
  await expect(page.getByRole('button', { name: 'Send 4 tickets' })).toBeVisible();
  await rest(page);

  await still(page);
  await expect(page).toHaveScreenshot('S5NewRequest.png');
});
