import { test, expect } from '@playwright/test';
import { login, USERS, PLUMBING, NRB_OFFICE_BLOCK, startRequest, fillFacility } from './helpers';

// The request sheet on a short laptop screen: however much is written on it,
// its body scrolls and its footer stays in reach.

test.use({ viewport: { width: 1366, height: 650 } });

test('a long request scrolls, and the footer stays on a short screen', async ({ page }) => {
  await login(page, USERS.requester);
  const plumbing = await startRequest(page, PLUMBING.trade);
  for (let i = 0; i < 4; i += 1) {
    if (i > 0) await plumbing.getByRole('button', { name: 'Add facility' }).click();
    await fillFacility(page, plumbing, i, 'Office', NRB_OFFICE_BLOCK, [[i + 1, PLUMBING.item, `Room ${i + 1}`]]);
  }

  const sheet = page.getByRole('dialog', { name: 'New request' });
  await expect(sheet.locator('footer')).toContainText('4 jobs · 1 facility');
  await expect(sheet.getByRole('button', { name: 'Review and submit' })).toBeInViewport();
  const box = await sheet.boundingBox();
  expect(box!.y + box!.height, 'the sheet fits the screen').toBeLessThanOrEqual(650);
});
