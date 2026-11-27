import { test, expect } from '@playwright/test';
import { jobRows, login, myJobs, openSearched, PLUMBING, USERS, raiseTicket, uniqueSuffix, API, bearer } from './helpers';

// Claiming is the technician half of assignment: nobody hands the ticket over,
// they take it. It is two hops in one action — open → assigned → in_progress —
// so the person who volunteered does not have to press start afterwards.
//
// The case that matters is two technicians claiming at once. The server takes a
// row lock and the loser gets a 409, which no amount of UI testing reaches
// unless a second claim is actually fired at the same ticket.

const suffix = uniqueSuffix();
let ticketNo = '';
let ticketId = 0;

test.describe.configure({ mode: 'serial' });

test('a requester raises a plumbing ticket, which opens unassigned', async ({ page }) => {
  await login(page, USERS.requester);
  ({ ticket_no: ticketNo, id: ticketId } = await raiseTicket(page, {
    ...PLUMBING,
    description: `CLAIM ${suffix} — washroom tap will not shut off`,
    where: `Floor 2, Room ${suffix.slice(-3)}`,
  }));
});

test('it lands in the claimable pool of the matching trade, not the others', async ({ page }) => {
  // Esther is plumbing at Nairobi, so the ticket is hers to take.
  await login(page, USERS.technician);
  await myJobs(page, 'Available', ticketNo);

  // Anthony is carpentry at the same campus. Scope is the (campus, trade) pair,
  // so a shared campus must not be enough to see it.
  await login(page, USERS.technicianOtherTrade);
  await myJobs(page, 'Available');
  // The list has loaded, either way, before its absence means anything.
  await expect(jobRows(page).first().or(page.getByText('No jobs match'))).toBeVisible({ timeout: 20_000 });
  await expect(jobRows(page).filter({ hasText: ticketNo })).toHaveCount(0);
});

test('an out-of-trade technician is refused the claim outright', async ({ page }) => {
  await login(page, USERS.technicianOtherTrade);
  const token = await bearer(page);

  const res = await page.request.post(`${API}/tickets/${ticketId}/claim/`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  // The pk is client-supplied, so scope is re-checked on the action itself and
  // not merely on the list that led here.
  expect(res.status(), 'a carpenter must not claim a plumbing ticket').toBe(403);
});

test('the HOS is not offered a claim — supervisors assign, they do not take', async ({ page }) => {
  await login(page, USERS.hos);
  const token = await bearer(page);

  const res = await page.request.post(`${API}/tickets/${ticketId}/claim/`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status(), 'only technicians may claim').toBe(403);

  // The HOS assigns by ticking the row; the job's own sheet offers no claim.
  await openSearched(page, '/hos/tickets', ticketNo);
  await expect(page.getByRole('checkbox', { name: `Select ${ticketNo}` })).toBeVisible();
  await jobRows(page).filter({ hasText: ticketNo }).first().click();
  const sheet = page.getByRole('dialog').first();
  await expect(sheet.getByText(ticketNo).first()).toBeVisible({ timeout: 20_000 });
  await expect(sheet.getByRole('button', { name: 'Claim' })).toHaveCount(0);
});

test('the technician claims it from its row, and one action carries it to in progress', async ({ page }) => {
  await login(page, USERS.technician);
  await myJobs(page, 'Available', ticketNo);
  const row = jobRows(page).filter({ hasText: ticketNo }).first();

  const claimed = page.waitForResponse(
    (r) => r.url().includes('/claim/') && r.request().method() === 'POST',
  );
  await row.getByRole('button', { name: `Actions for ${ticketNo}` }).click();
  await page.getByRole('menuitem', { name: 'Claim' }).click();
  expect((await claimed).status(), 'the claim must be accepted').toBe(200);

  // Taken, it leaves Available for Active, its menu offering the next step there.
  await expect(jobRows(page).filter({ hasText: ticketNo })).toHaveCount(0);
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Active/ }).click();
  const mine = jobRows(page).filter({ hasText: ticketNo }).first();
  await expect(mine).toContainText('In Progress');

  // One press, two hops: it is theirs and it is already started.
  await mine.click();
  const sheet = page.getByRole('dialog').first();
  await expect(sheet.getByRole('button', { name: 'Claim' })).toHaveCount(0);
  await expect(sheet.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Started');
  // Theirs now, so the panel offers them its Update tab.
  await expect(sheet.getByRole('tab', { name: 'Update' })).toBeVisible();
});

test('the trail records both hops, not just the one the technician pressed', async ({ page }) => {
  await login(page, USERS.technician);
  await myJobs(page, 'All my jobs', ticketNo);
  await jobRows(page).filter({ hasText: ticketNo }).first().click();

  const sheet = page.getByRole('dialog').first();
  await expect(sheet.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Started', { timeout: 20_000 });
  // open → assigned → in_progress, both logged, so the trail reads the same as
  // two moves made by hand.
  await sheet.getByRole('tab', { name: 'Activity' }).click();
  const trail = sheet.getByRole('list', { name: 'Activity' });
  await expect(trail.getByText(/assigned it to Esther/)).toBeVisible();
  await expect(trail.getByText(/started work/)).toBeVisible();
});

test('a second claim on the same ticket loses, with a 409', async ({ page }) => {
  await login(page, USERS.technician);
  const token = await bearer(page);

  const res = await page.request.post(`${API}/tickets/${ticketId}/claim/`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status(), 'an already-claimed ticket must be refused').toBe(409);
  expect((await res.json()).detail).toMatch(/already been claimed or assigned/i);
});
