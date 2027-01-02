import { test, expect } from '@playwright/test';
import { login, USERS, PLUMBING, CARPENTRY, NRB_HOSTEL, NRB_OFFICE_BLOCK, startRequest, fillRow, sendRequest, ticketPopup } from './helpers';

// One job card, three jobs: a leaking tap named in two rooms of one hostel,
// which is two jobs, and a door in a third. Each job is a ticket numbered under
// the card and routed to its own trade, and the card page follows them all.
// Nobody has the door yet, so the requester can withdraw it, and a job added
// later is numbered on after the card's last.
test('a requester raises several jobs on one job card, follows them, cancels one and adds another', async ({ page }) => {
  const room = 100 + (Date.now() % 800);
  await login(page, USERS.requester);

  await startRequest(page);
  await fillRow(page, 1, { building: NRB_HOSTEL, issue: PLUMBING.item, of: PLUMBING.of, where: `${room}, ${room + 1}`, description: 'E2E card: tap drips all night' });
  await page.getByRole('button', { name: 'Add row' }).click();
  await fillRow(page, 3, { building: NRB_OFFICE_BLOCK, issue: CARPENTRY.item, of: CARPENTRY.of, where: 'Main entrance', description: 'E2E card: door drags on the floor' });

  const card = await sendRequest(page);
  expect(card.card_no).toMatch(/^JC-NRB-\d{5}$/);
  expect(card.jobs.map((j) => j.ticket_no)).toEqual([`${card.card_no}/1`, `${card.card_no}/2`, `${card.card_no}/3`]);

  // The card page: every job on it, in the order it was written.
  await page.goto(`/user/cards/${card.card_no}`);
  await expect(page.locator('header h1')).toHaveText(card.card_no);
  const sheet = page.getByRole('region', { name: card.card_no });
  await expect(sheet).toContainText('0 of 3 fixed');
  // The bare numbers typed in a hostel are rooms to everyone who reads the job.
  await expect(sheet.getByRole('listitem')).toContainText([`Room ${room}`, `Room ${room + 1}`, 'Main entrance']);

  await sheet.getByRole('listitem').getByRole('button', { name: CARPENTRY.item }).click();
  await ticketPopup(page).getByRole('button', { name: 'Cancel ticket' }).click();
  const ask = page.getByRole('dialog', { name: 'Cancel this ticket?' });
  await ask.getByLabel('Why, if it helps').fill('E2E card: a colleague fixed it');
  const cancelled = page.waitForResponse((r) => r.url().endsWith(`/tickets/${card.jobs[2].id}/cancel/`));
  await ask.getByRole('button', { name: 'Cancel ticket' }).click();
  expect((await cancelled).status()).toBe(204);
  await expect(page.getByText(`${card.jobs[2].ticket_no} is cancelled.`)).toBeVisible();
  await expect(ticketPopup(page).getByRole('button', { name: 'Cancel ticket' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // A cancelled job no longer counts.
  await expect(sheet).toContainText('0 of 2 fixed');

  await page.getByRole('button', { name: 'Add jobs' }).click();
  await expect(page.locator('header h1')).toHaveText(`Add to ${card.card_no}`);
  // The card already has its number to ring.
  await expect(page.getByLabel('Phone')).toHaveCount(0);
  await fillRow(page, 1, { building: NRB_HOSTEL, issue: PLUMBING.item, of: PLUMBING.of, where: `${room + 2}`, description: 'E2E card: and this one' });
  const added = await sendRequest(page);
  expect(added.card_no).toBe(card.card_no);
  expect(added.jobs.map((j) => j.ticket_no)).toEqual([`${card.card_no}/4`]);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('header h1')).toHaveText(card.card_no);
});
