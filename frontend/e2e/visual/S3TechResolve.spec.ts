import { test, expect } from '@playwright/test';
import { PANEL_NOW, S3, open, rest, serve, still } from './fixtures';

test('S3: the technician resolves a job from My Jobs, with the next one on the card a click away', async ({ page }) => {
  await serve(page, S3, PANEL_NOW);
  await open(page, '/tech?job=4201');

  await expect(page.getByRole('button', { name: /^Active/ })).toHaveAttribute('aria-pressed', 'true');
  const panel = page.getByRole('dialog', { name: 'Leaking tap or pipe' });
  await expect(panel.getByText('job 1 of 4 for you')).toBeVisible();
  await expect(panel.getByRole('radio', { name: 'Resolve' })).toHaveAttribute('aria-checked', 'true');
  await panel.getByLabel('What was done').fill('Replaced the washer and tested. No more dripping.');
  await expect(panel.getByRole('button', { name: /Resolve & next/ })).toContainText('/2 · Room 14');
  await rest(page);
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('S3TechResolve.png', { maxDiffPixelRatio: 0.02 });
});
