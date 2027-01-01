import { test, expect } from '@playwright/test';
import { fillRow } from '../helpers';
import { S5, open, rest, serve, still } from './fixtures';

test('R3: what was sent, and the job card it is on', async ({ page }) => {
  await serve(page, S5);
  await open(page, '/user/new');
  await fillRow(page, 1, { building: 'Mekatilili', issue: 'Leaking tap or pipe', where: '12, 14' });
  await page.getByRole('button', { name: 'Send 2 tickets' }).click();

  const sent = page.getByRole('dialog', { name: '2 tickets sent' });
  await expect(sent).toContainText('Your job card is JC-NRB-00042.');
  await rest(page);

  await still(page);
  await expect(sent).toHaveScreenshot('R3Submitted.png');
});
