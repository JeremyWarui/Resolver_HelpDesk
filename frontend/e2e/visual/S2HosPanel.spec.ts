import { test, expect } from '@playwright/test';
import { PANEL_NOW, S2, open, serve, still } from './fixtures';

test('S2: the HOS reads a resolved job in the side panel, beside the table', async ({ page }) => {
  await serve(page, S2, PANEL_NOW);
  await open(page, '/hos/tickets?job=4201');

  const panel = page.getByRole('dialog', { name: 'Leaking tap or pipe' });
  await expect(panel.getByText('job 1 of 12')).toBeVisible();
  await expect(panel.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Resolved');
  await expect(panel.getByText('Done in 2h 40m, target 24h, on time')).toBeVisible();
  await expect(panel.getByRole('tab')).toHaveText(['Activity', 'Comments 1', 'Photos 2']);
  await expect(panel.getByRole('list', { name: 'Activity' }).getByRole('listitem')).toHaveCount(4);
  await expect(page.locator('[role=row][aria-current=true]')).toContainText('JC-NRB-00042/1');

  await page.getByRole('button', { name: 'Collapse JC-NRB-00051' }).click();
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('S2HosPanel.png', { maxDiffPixelRatio: 0.02 });
});
