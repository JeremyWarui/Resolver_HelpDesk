import { test, expect } from '@playwright/test';
import { login, uniqueSuffix, USERS, PLUMBING, CARPENTRY, NRB_OFFICE_BLOCK } from './helpers';

// One job card, three jobs: a leaking tap in two rooms of the same block, and
// a door in a third. Each job is a ticket numbered under the card, routed to
// its own trade.
test('a requester raises several jobs on one job card', async ({ page }) => {
  const suffix = uniqueSuffix();
  await login(page, USERS.requester);
  await page.getByRole('button', { name: 'New Ticket' }).first().click();
  const wizard = page.getByRole('dialog');

  // ── Job 1: trade, facility, fault; then where in it ───────────────────────
  await wizard.getByRole('button', { name: PLUMBING.trade }).click();
  await wizard.getByRole('button', { name: 'Office' }).click();
  await wizard.getByRole('combobox').last().click();
  await page.getByRole('option', { name: NRB_OFFICE_BLOCK }).click();
  await wizard.getByRole('button', { name: PLUMBING.item }).click();
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByLabel('Where in it').fill(`Room 1${suffix.slice(-2)}`);
  await wizard.getByPlaceholder('Describe the fault — what is wrong, and since when…').fill('E2E card — tap drips all night');
  await wizard.getByRole('button', { name: 'Add to job card' }).click();

  // ── Job 2: the same fault in another room asks only for the room ──────────
  await wizard.getByRole('button', { name: 'Same issue, another room' }).click();
  const where = wizard.getByLabel('Where in it');
  await expect(where).toHaveValue('');
  await expect(where).toBeFocused();
  await expect(wizard.getByPlaceholder('Describe the fault — what is wrong, and since when…'))
    .toHaveValue('E2E card — tap drips all night');
  await where.fill(`Room 2${suffix.slice(-2)}`);
  await wizard.getByRole('button', { name: 'Add to job card' }).click();

  // ── Job 3: another trade; the facility carries over from the last job ─────
  await wizard.getByRole('button', { name: 'Add another job' }).click();
  await expect(wizard.getByText('Adding job 3')).toBeVisible();
  await wizard.getByRole('button', { name: 'Change' }).click();
  await wizard.getByRole('button', { name: CARPENTRY.trade }).click();
  await wizard.getByRole('button', { name: CARPENTRY.item }).click();
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByLabel('Where in it').fill('Ground floor, main entrance');
  await wizard.getByPlaceholder('Describe the fault — what is wrong, and since when…').fill('E2E card — door drags on the floor');
  await wizard.getByRole('button', { name: 'Add to job card' }).click();

  await expect(wizard.getByText('Jobs on this card')).toContainText('(3)');
  await expect(wizard.getByText('1 facility · 2 trades')).toBeVisible();

  const created = page.waitForResponse(
    (r) => /\/job-cards\/$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST' && r.ok(),
  );
  await wizard.getByRole('button', { name: 'Submit job card (3 jobs)' }).click();
  const body = await (await created).json();

  expect(body.card_no).toMatch(/^JC-NRB-\d{5}$/);
  expect(body.jobs.map((j: { ticket_no: string }) => j.ticket_no)).toEqual([
    `${body.card_no}/1`,
    `${body.card_no}/2`,
    `${body.card_no}/3`,
  ]);
  await expect(wizard.getByText('Request submitted')).toBeVisible();
  await expect(wizard.getByText(body.card_no)).toBeVisible();
});
