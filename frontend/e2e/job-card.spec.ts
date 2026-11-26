import { test, expect } from '@playwright/test';
import { login, USERS, PLUMBING, CARPENTRY, NRB_OFFICE_BLOCK, startRequest, fillFacility, sendRequest } from './helpers';

// One job card, three jobs: a leaking tap named in two rooms of the same block,
// which is two jobs, and a door in a third. Each job is a ticket numbered under
// the card and routed to its own trade, and the card page follows them all.
test('a requester raises several jobs on one job card, and follows them on it', async ({ page }) => {
  const room = 100 + (Date.now() % 800);
  await login(page, USERS.requester);

  const plumbing = await startRequest(page, PLUMBING.trade);
  await fillFacility(page, plumbing, 0, 'Office', NRB_OFFICE_BLOCK, [[1, PLUMBING.item, `Room ${room}, ${room + 1}`, 'E2E card: tap drips all night']]);
  await expect(plumbing.getByText('2 jobs', { exact: true })).toBeVisible();

  const sheet = page.getByRole('dialog', { name: 'New request' });
  await sheet.getByRole('button', { name: `Add ${CARPENTRY.trade}` }).click();
  const carpentry = sheet.getByRole('region', { name: CARPENTRY.trade });
  await fillFacility(page, carpentry, 0, 'Office', NRB_OFFICE_BLOCK, [[1, CARPENTRY.item, 'Main entrance', 'E2E card: door drags on the floor']]);
  await expect(sheet.locator('footer')).toContainText(`3 jobs · 1 facility · goes to ${PLUMBING.trade}, ${CARPENTRY.trade}`);

  const card = await sendRequest(page);
  expect(card.card_no).toMatch(/^JC-NRB-\d{5}$/);
  expect(card.jobs.map((j) => j.ticket_no)).toEqual([`${card.card_no}/1`, `${card.card_no}/2`, `${card.card_no}/3`]);

  const sent = page.getByRole('dialog', { name: 'Request sent' });
  await expect(sent.getByRole('listitem')).toHaveText([/Plumbing · 2 jobs/, /Carpentry · 1 job/]);

  // The card page: every job on it, each its own row under its kind of work.
  await sent.getByRole('button', { name: 'Open job card' }).click();
  await expect(page).toHaveURL(new RegExp(`/user/cards/${card.card_no}$`));
  await expect(page.locator('header h1')).toHaveText(card.card_no);
  await expect(page.getByText('0 of 3 done')).toBeVisible();
  await expect(page.getByRole('table', { name: `${PLUMBING.trade} jobs` }).getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('table', { name: `${CARPENTRY.trade} jobs` }).getByRole('row')).toHaveCount(1);
});
