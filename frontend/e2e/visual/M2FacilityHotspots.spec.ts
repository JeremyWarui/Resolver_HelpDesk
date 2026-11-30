import { test, expect } from '@playwright/test';
import { M2, open, serve, still } from './fixtures';

test('M2: the manager reads where the work keeps coming from, the same issue at the same place, and jobs by kind and facility type', async ({ page }) => {
  await serve(page, M2);
  await open(page, '/director/reports?period=fy2026q1&tab=hotspots');

  await expect(page.getByRole('tab', { name: 'Facilities and recurring issues', selected: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Facilities with the most jobs' }).getByRole('row')).toHaveCount(7);
  await expect(page.getByRole('region', { name: 'Same issue, same place' }).getByRole('listitem')).toHaveCount(3);
  await page.mouse.move(0, 899);

  await still(page);
  await expect(page).toHaveScreenshot('M2FacilityHotspots.png', { maxDiffPixelRatio: 0.02 });
});
