import { test, expect } from '@playwright/test';
import { N7, open, rest, serve, still } from './fixtures';

test('N7: anyone sends feedback about Resolver itself, by kind, with an optional screenshot', async ({ page }) => {
  await serve(page, N7);
  await open(page, '/user');

  await page.getByRole('button', { name: 'Send feedback' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send feedback' });
  await dialog.getByRole('button', { name: 'Problem' }).click();
  await dialog.getByLabel('Tell us').fill('The Rate all button does nothing on my phone.');
  await expect(dialog.getByRole('button', { name: 'Problem' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await rest(page);

  await still(page);
  await expect(dialog).toHaveScreenshot('N7SendFeedback.png', { maxDiffPixelRatio: 0.02 });
});
