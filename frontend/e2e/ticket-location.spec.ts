import { test, expect } from '@playwright/test';
import { login, PLUMBING, USERS, startRequest, sendRequest } from './helpers';

// Every location is a facility off the register plus one line saying where in
// it. The request is not reviewed until each issue has an issue and both, and
// Review says what is missing and takes the requester to it.
test('review takes the requester to what is missing: the facility, the issue, then where in it', async ({ page }) => {
  await login(page, USERS.requester);
  const plumbing = await startRequest(page, PLUMBING.trade);
  const sheet = page.getByRole('dialog', { name: 'New request' });
  const review = sheet.getByRole('button', { name: 'Review and submit' });
  const footer = sheet.locator('footer');

  // Nothing to review until a row has its issue.
  await expect(review).toBeDisabled();
  await plumbing.getByRole('combobox', { name: 'Issue for row 1' }).click();
  await page.getByRole('option', { name: PLUMBING.item, exact: true }).click();
  await review.click();
  await expect(footer).toContainText('Pick a facility for every block.');
  await expect(plumbing.getByRole('button', { name: 'Facility', exact: true })).toBeFocused();

  // A second row with no issue is outlined and focused, not only named in the footer.
  await plumbing.getByRole('button', { name: 'Add issue' }).click();

  // Picking the facility sets its type, and the type names the location field.
  await plumbing.getByRole('button', { name: 'Facility', exact: true }).click();
  await page.getByRole('combobox', { name: 'Facility' }).fill('Standby');
  await page.getByRole('option').filter({ has: page.getByText('Standby Generator', { exact: true }) }).click();
  await plumbing.getByRole('textbox', { name: 'Item for row 1' }).fill('Generator house east side');
  await review.click();
  await expect(footer).toContainText('Pick an issue for every row.');
  const issue2 = plumbing.getByRole('combobox', { name: 'Issue for row 2' });
  await expect(issue2).toBeFocused();
  await expect(issue2).toHaveAttribute('aria-invalid', 'true');
  await plumbing.getByRole('button', { name: 'Remove row 2' }).click();
  await plumbing.getByRole('textbox', { name: 'Item for row 1' }).fill('');

  await review.click();
  await expect(footer).toContainText('Fill in the item for every issue.');
  await expect(plumbing.getByRole('textbox', { name: 'Item for row 1' })).toBeFocused();

  await plumbing.getByRole('textbox', { name: 'Item for row 1' }).fill('Generator house east side');
  await plumbing.getByRole('textbox', { name: 'Description for row 1' }).fill('E2E equipment fault: standby generator will not start');
  const card = await sendRequest(page);
  expect(card.jobs?.[0]?.ticket_no, 'the ticket must actually be created').toBeTruthy();
});
