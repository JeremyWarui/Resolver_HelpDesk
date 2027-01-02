import { test, expect, type Page } from '@playwright/test';
import { assignTicked, choose, expectStatus, findJob, jobRows, login, CARPENTRY, openSearched, USERS, openAssign, raiseTicket, resolveOpen, setPriority, tickJob, ticketPopup, uniqueSuffix, API, bearer } from './helpers';

// A job held by one trade stays out of another trade's queue and reach.

test.describe.configure({ mode: 'serial' });

const suffix = uniqueSuffix();
const DESCRIPTION = `E2E ${suffix} — office door will not latch, frame is split`;
const HOLD_REASON = 'Material not in store';
const HOLD_NOTE = 'Hinge set is out of stock; requisition raised with stores.';

/** Set by the first test, read by the rest. */
let ticketNo = '';
let ticketId = 0;

/** Open the ticket from the list at `path`, or the carpenter's My Jobs, and wait for it. */
async function openTicket(page: Page, path?: string): Promise<void> {
  if (path) {
    await openSearched(page, path, ticketNo);
    await jobRows(page).filter({ hasText: ticketNo }).first().click();
  } else await (await findJob(page, 'My jobs', ticketNo)).click();
  await expect(ticketPopup(page).getByText(ticketNo)).toBeVisible();
}

test('a requester raises a carpentry ticket, which routes on the item, not on them', async ({ page }) => {
  await login(page, USERS.requester);
  ({ ticket_no: ticketNo, id: ticketId } = await raiseTicket(page, {
    ...CARPENTRY,
    description: DESCRIPTION,
    where: `Floor 2, Room ${suffix.slice(-3)}`,
  }));
});

test('the HOS is offered the carpenters and not the plumber, and assigns one', async ({ page }) => {
  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', ticketNo);
  // Priority is the HOS's call, never the requester's: it opened at Low.
  await setPriority(page, ticketNo, 'Medium');
  await tickJob(page, ticketNo);
  const dialog = await openAssign(page);

  // The list is scoped to the job's trade as well as its campus. Esther
  // Wairimu is at Nairobi like Anthony and holds only (Nairobi, Plumbing), so
  // she is the one name that must not appear: offering her would let the HOS
  // build an assignment the server then refuses.
  await dialog.getByRole('combobox', { name: `Assign ${ticketNo} to` }).click();
  await expect(page.getByRole('option', { name: /Anthony/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('option', { name: /Esther/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  expect(await assignTicked(page, /Anthony/), 'assignment must be accepted').toEqual([true]);
});

test('the plumber cannot see it, and is refused it by id', async ({ page }) => {
  await login(page, USERS.technician);
  const token = await bearer(page);

  // The list first: scope is applied at the queryset, so this is not a hidden
  // row but an absent one.
  await page.goto(`/tech/section?search=${ticketNo}`);
  // The search ran and found nothing: the list says so, rather than still loading.
  await expect(page.getByText('Nothing matches.')).toBeVisible({ timeout: 20_000 });
  await expect(jobRows(page)).toHaveCount(0);

  // Then by id, because the pk is client-supplied and a list that omits a row
  // proves nothing about the endpoint that takes its number.
  const read = await page.request.get(`${API}/tickets/${ticketId}/`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(read.status(), 'a plumber must not read a carpentry ticket').toBe(403);

  const write = await page.request.post(
    `${API}/tickets/${ticketId}/status/`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: { status: 'in_progress', note: 'should never land' },
    },
  );
  expect(write.status(), 'nor write to one').toBe(403);
});

test('the carpenter starts work and puts it on hold with a reason from the list', async ({ page }) => {
  await login(page, USERS.technicianOtherTrade);
  await openTicket(page);

  const popup = ticketPopup(page);
  await popup.getByRole('button', { name: 'Start', exact: true }).click();
  await expectStatus(page, 'In Progress');

  await popup.getByRole('button', { name: 'Put on hold' }).click();
  const ask = page.getByRole('dialog', { name: 'Put on hold' });
  await ask.getByLabel('Note, if it helps').fill('Stripped the frame; cannot refit without new hinges.');

  // The reason is a code from PENDING_REASONS, served by /tickets/filter-options/.
  // Free text here would make the hold uncountable, which is why the select is
  // the only way to set one and the button stays disabled without it.
  await expect(ask.getByRole('button', { name: 'Put on hold' })).toBeDisabled();
  await choose(page, ask, 'What is it waiting for?', HOLD_REASON);

  const held = page.waitForResponse(
    (r) => r.url().includes(`/tickets/${ticketId}/status/`) && r.request().method() === 'POST',
  );
  await ask.getByRole('button', { name: 'Put on hold' }).click();
  expect((await held).status(), 'the hold must be accepted').toBe(204);
  await expect(ask).toHaveCount(0);
  await expectStatus(page, 'On Hold');
});

test('while it is held, the requester and the HOS read why, and the technician’s comment', async ({ page }) => {
  await login(page, USERS.technicianOtherTrade);
  await openTicket(page);
  const popup = ticketPopup(page);
  await popup.getByRole('textbox', { name: 'Comment' }).fill(HOLD_NOTE);
  await popup.getByRole('button', { name: 'Send' }).click();
  await expect(popup.getByText(HOLD_NOTE)).toBeVisible();

  for (const [who, path, writes] of [[USERS.requester, '/user/tickets', 0], [USERS.hos, '/hos/tickets', 1]] as const) {
    await login(page, who);
    await openTicket(page, path);
    await expect(popup.getByText('Paused', { exact: true }), 'its clock is stopped').toBeVisible();
    await expect(popup.getByText(HOLD_REASON).first()).toBeVisible();
    await expect(popup.getByRole('region', { name: 'What happened' }).getByText(/Stripped the frame/)).toBeVisible();
    await expect(popup.getByRole('region', { name: 'Comments' }).getByText(HOLD_NOTE)).toBeVisible();
    await expect(popup.getByRole('textbox', { name: 'Comment' }), 'the HOS can answer, the requester only reads').toHaveCount(writes);
  }
});

test('a comment marks its ticket new for the HOS until they open it', async ({ page }) => {
  // The technician writes again, after the HOS read the last one.
  await login(page, USERS.technicianOtherTrade);
  await openTicket(page);
  await ticketPopup(page).getByRole('textbox', { name: 'Comment' }).fill('Stores say Monday.');
  await ticketPopup(page).getByRole('button', { name: 'Send' }).click();
  await expect(ticketPopup(page).getByText('Stores say Monday.')).toBeVisible();

  await login(page, USERS.hos);
  await openSearched(page, '/hos/tickets', ticketNo);
  const row = jobRows(page).filter({ hasText: ticketNo });
  await expect(row.getByTitle('New comment')).toBeVisible();
  await row.click();
  await expect(ticketPopup(page).getByText('Stores say Monday.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row.getByTitle('New comment')).toHaveCount(0);
});

test('resuming it from its row and resolving it settles the ticket', async ({ page }) => {
  await login(page, USERS.technicianOtherTrade);
  const row = await findJob(page, 'My jobs', ticketNo);
  await expect(row).toContainText('On Hold');

  const resumed = page.waitForResponse(
    (r) => r.url().includes(`/tickets/${ticketId}/status/`) && r.request().method() === 'POST',
  );
  await row.getByRole('button', { name: `Resume ${ticketNo}, ${CARPENTRY.item}` }).click();
  expect((await resumed).status(), 'pending must return to in progress').toBe(204);
  await expect(row).toContainText('In Progress');

  await openTicket(page);
  await resolveOpen(page, 'New hinges fitted, frame packed out, door latches.');
});
