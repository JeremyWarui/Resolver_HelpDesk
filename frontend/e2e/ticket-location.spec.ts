import { test, expect } from '@playwright/test';
import { login, PLUMBING, USERS } from './helpers';

// Every location is a facility off the register plus one line saying where in
// it. The facility comes before the fault, and the line is asked on the next
// step: neither Next nor "Add to job card" moves on without them.
test('a location needs a facility and where in it', async ({ page }) => {
  await login(page, USERS.requester);

  await page.getByRole('button', { name: 'New Ticket' }).first().click();
  const wizard = page.getByRole('dialog');

  await wizard.getByRole('button', { name: PLUMBING.trade }).click();
  await wizard.getByRole('button', { name: PLUMBING.item }).click();

  const next = wizard.getByRole('button', { name: 'Next' });
  await expect(next).toBeDisabled();
  await wizard.getByRole('button', { name: 'Equipment' }).click();
  await wizard.getByRole('combobox').last().click();
  await page.getByRole('option').first().click();
  await expect(next).toBeEnabled();
  await next.click();

  await wizard
    .getByPlaceholder('Describe the fault — what is wrong, and since when…')
    .fill('E2E equipment fault — standby generator will not start');

  const add = wizard.getByRole('button', { name: 'Add to job card' });
  await expect(add).toBeDisabled();
  await wizard.getByLabel('Where in it').fill('Generator house, east side');
  await expect(add).toBeEnabled();
  await add.click();

  await expect(wizard.getByText('Generator house, east side', { exact: false })).toBeVisible();

  const created = page.waitForResponse(
    (r) =>
      /\/job-cards\/$/.test(new URL(r.url()).pathname) &&
      r.request().method() === 'POST' &&
      r.ok(),
  );
  await wizard.getByRole('button', { name: /Submit job card/ }).click();

  const body = await (await created).json();
  expect(body.jobs?.[0]?.ticket_no, 'the ticket must actually be created').toBeTruthy();
});
