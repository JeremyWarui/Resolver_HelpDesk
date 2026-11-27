import { test, expect } from '@playwright/test';
import { PANEL_NOW, S3, open, serve, still } from './fixtures';

test.use({ viewport: { width: 390, height: 844 } });

test('S4: on a phone My Jobs is a list, and ticked jobs move together from the bottom bar', async ({ page }) => {
  await serve(page, S3, PANEL_NOW);
  await open(page, '/tech');

  await page.getByRole('checkbox', { name: 'Select JC-NRB-00042/1' }).click();
  await page.getByRole('checkbox', { name: 'Select JC-NRB-00042/2' }).click();
  const bar = page.getByRole('toolbar', { name: 'Bulk actions' });
  await expect(bar).toContainText('2 selected');
  await page.mouse.move(0, 0);

  await still(page);
  await expect(page).toHaveScreenshot('S4TechPhone.png', { maxDiffPixelRatio: 0.02 });
});
