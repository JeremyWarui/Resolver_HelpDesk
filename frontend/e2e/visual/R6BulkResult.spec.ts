import { test, expect } from '@playwright/test';
import { R6, open, serve, still } from './fixtures';

test('R6: a bulk result offers undo and says which job was left alone', async ({ page }) => {
  await serve(page, R6);
  await open(page, '/hos/bulk-result');

  const toast = page.getByRole('status').filter({ hasText: 'assigned to Esther Wairimu' });
  await expect(toast).toContainText('3 of 4 jobs assigned to Esther Wairimu');
  await expect(toast.getByRole('button', { name: 'Undo' })).toBeVisible();
  await expect(toast).toContainText('JC-NRB-00042/3 was not changed. Kevin Barasa took it a minute ago.');
  await expect(toast.getByRole('button', { name: 'Assign to Esther anyway' })).toBeVisible();

  await still(page);
  await expect(page).toHaveScreenshot('R6BulkResult.png', { maxDiffPixelRatio: 0.02 });
});
