import { test, expect } from '@playwright/test';
import { login, PLUMBING, USERS, startRequest, sendRequest } from './helpers';

// Every location is a facility off the register plus one line saying where in
// it. The request is not reviewed until each issue has both, and the footer
// says which is missing.
test('a location needs a facility and where in it', async ({ page }) => {
  await login(page, USERS.requester);
  const plumbing = await startRequest(page, PLUMBING.trade);
  const sheet = page.getByRole('dialog', { name: 'New request' });
  const review = sheet.getByRole('button', { name: 'Review and submit' });
  const footer = sheet.locator('footer');

  await plumbing.getByRole('combobox', { name: 'Issue for row 1' }).click();
  await page.getByRole('option', { name: PLUMBING.item, exact: true }).click();
  await review.click();
  await expect(footer).toContainText('Pick a facility for every block.');

  // Picking the facility sets its type, and the type names the location field.
  await plumbing.getByRole('button', { name: 'Facility', exact: true }).click();
  await page.getByRole('combobox', { name: 'Facility' }).fill('Standby');
  await page.getByRole('option').filter({ has: page.getByText('Standby Generator', { exact: true }) }).click();
  await review.click();
  await expect(footer).toContainText('Fill in the item for every issue.');

  await plumbing.getByRole('textbox', { name: 'Item for row 1' }).fill('Generator house east side');
  await plumbing.getByRole('textbox', { name: 'Description for row 1' }).fill('E2E equipment fault: standby generator will not start');
  const card = await sendRequest(page);
  expect(card.jobs?.[0]?.ticket_no, 'the ticket must actually be created').toBeTruthy();
});
