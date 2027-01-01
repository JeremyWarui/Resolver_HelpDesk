import { test, expect } from '@playwright/test';
import { fillRow, rowCells } from '../helpers';
import { S5D, open, serve, still } from './fixtures';

test('S5d: the issue field searches issue and item, the most reported in the building first', async ({ page }) => {
  await serve(page, S5D);
  await open(page, '/user/new');
  await fillRow(page, 1, { building: 'Mekatilili', issue: 'Bathroom or room flooding', where: '21', description: 'Water under the door' });
  await fillRow(page, 2, {});
  await rowCells(page, 2).issue.fill('tap');

  const options = page.getByRole('group', { name: 'Matches' }).getByRole('option');
  await expect(options).toHaveCount(6);
  await expect(options.first()).toContainText('Tap dripping');
  await page.mouse.move(0, 0);

  await still(page);
  await expect(page).toHaveScreenshot('S5dIssuePicker.png');
});
