import { test, expect, type Page } from '@playwright/test';
import { assignTicked, jobRows, login, CARPENTRY, openSearched, USERS, raiseTicket, resolveFromSheet, tickJob, uniqueSuffix, API, bearer } from './helpers';

// A job in a trade the usual technician does not work, held part-way through.
//
// Every other spec routes plumbing and checks that the carpenter cannot see it.
// This one runs the mirror, and the mirror is the sharper direction: the
// plumber is the technician the seed gives the most tickets, so a scope bug
// that leaks by campus alone shows up here as Esther seeing a door repair.
// `scoped_ticket_qs` fails closed, so an out-of-scope ticket is absent from the
// response rather than merely unrendered, and the 403 below says which.
//
// The hold is the second half. `pending` is the one status the requester never
// causes and the one that freezes the SLA clock, and it needs a reason from a
// fixed list of six — free text cannot be reported on. Nothing else drives a
// hold end to end: the pending-work spec reads whatever holds the seed dealt
// and skips itself when there are none.
//
// Serial: every test needs the ticket the one before it left behind.

test.describe.configure({ mode: 'serial' });

const suffix = uniqueSuffix();
const DESCRIPTION = `E2E ${suffix} — office door will not latch, frame is split`;
const HOLD_REASON = 'Material not in store';
const HOLD_NOTE = 'Hinge set is out of stock; requisition raised with stores.';

/** Set by the first test, read by the rest. */
let ticketNo = '';
let ticketId = 0;

/** Open the ticket from the list at `path`, searched for it, and wait for the sheet. */
async function openTicket(page: Page, path: string): Promise<void> {
  await openSearched(page, path, ticketNo);
  await jobRows(page).filter({ hasText: ticketNo }).first().click();
  await expect(page.getByRole('dialog').first().getByText(ticketNo)).toBeVisible();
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
  const bar = await tickJob(page, ticketNo);

  // The list is scoped to the job's trade as well as its campus. Esther
  // Wairimu is at Nairobi like Anthony and holds only (Nairobi, Plumbing), so
  // she is the one name that must not appear: offering her would let the HOS
  // build an assignment the server then refuses.
  await bar.getByRole('combobox', { name: 'Assign to' }).click();
  await expect(page.getByRole('option', { name: /Anthony/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('option', { name: /Esther/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Priority is the HOS's call, never the requester's: it opened at Low.
  expect(await assignTicked(page, /Anthony/, 'Medium'), 'assignment must be accepted').toEqual([200]);
});

test('the plumber cannot see it, and is refused it by id', async ({ page }) => {
  await login(page, USERS.technician);
  const token = await bearer(page);

  // The list first: scope is applied at the queryset, so this is not a hidden
  // row but an absent one.
  await page.goto(`/tech/section?search=${ticketNo}`);
  // The search ran and found nothing: the list says so, rather than still loading.
  await expect(page.getByText('No jobs match')).toBeVisible({ timeout: 20_000 });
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
  await openTicket(page, '/tech/assigned');

  const sheet = page.getByRole('dialog').first();
  await sheet.getByRole('button', { name: 'Start work' }).click();
  await expect(sheet.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Started', {
    timeout: 20_000,
  });

  // Holding is one of the Update tab's moves.
  await sheet.getByRole('radio', { name: 'Hold' }).click();
  await sheet.getByLabel('Details').fill('Stripped the frame; cannot refit without new hinges.');

  // The reason is a code from PENDING_REASONS, served by /tickets/filter-options/.
  // Free text here would make the hold uncountable, which is why the select is
  // the only way to set one and the button stays disabled without it.
  await expect(sheet.getByRole('button', { name: 'Put on hold' })).toBeDisabled();
  await sheet.getByRole('combobox', { name: 'Waiting for' }).click();
  await page.getByRole('option', { name: HOLD_REASON }).click();

  const held = page.waitForResponse(
    (r) => r.url().includes(`/tickets/${ticketId}/status/`) && r.request().method() === 'POST',
  );
  await sheet.getByRole('button', { name: 'Put on hold' }).click();
  expect((await held).status(), 'the hold must be accepted').toBe(200);
  await expect(sheet.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('On Hold');
});

test('while it is held, the requester reads why and the technician’s note', async ({ page }) => {
  await login(page, USERS.technicianOtherTrade);
  await openTicket(page, '/tech/assigned');
  const sheet = page.getByRole('dialog').first();
  // The box to write in sits under every tab but Update.
  await sheet.getByRole('tab', { name: /^Comments/ }).click();
  await sheet.getByPlaceholder('Add a comment…').fill(HOLD_NOTE);
  await sheet.getByRole('button', { name: 'Send' }).click();
  await expect(sheet.getByText(HOLD_NOTE)).toBeVisible();

  await login(page, USERS.requester);
  await openTicket(page, '/user/tickets');
  const detail = page.getByRole('dialog').first();
  await expect(detail.getByText(`Clock paused · ${HOLD_REASON}`).first()).toBeVisible();
  await expect(detail.getByText(/stripped the frame/i).first()).toBeVisible();
  await detail.getByRole('tab', { name: /^Comments/ }).click();
  await expect(detail.getByText(HOLD_NOTE)).toBeVisible();
  await expect(detail.getByPlaceholder('Add a comment…')).toHaveCount(0);
});

test('the hold shows why, and reaches the On Hold tab', async ({ page }) => {
  // Nine columns overflow at the 1280 default, and the Resume button lives in
  // the last one. technician-queues.spec.ts measures the same page at 1600.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await login(page, USERS.technicianOtherTrade);

  await page.getByRole('link', { name: 'My Jobs' }).click();
  await page.getByRole('tab', { name: /^On Hold/ }).click();
  await expect(page).toHaveURL(/\/tech\/pending$/);

  const row = jobRows(page).filter({ hasText: ticketNo }).first();
  await expect(row, 'a job this technician just held must be in their held queue').toBeVisible({
    timeout: 20_000,
  });
  // The reason is the point of the page: "what is stopping this" is what the
  // person chasing it needs, and the status word is the same on every row.
  await expect(row).toContainText(HOLD_REASON);
  await expect(row.getByRole('button', { name: 'Resume' })).toBeInViewport();
});

test('resuming it and resolving it settles the ticket', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await login(page, USERS.technicianOtherTrade);
  await page.goto('/tech/pending');

  const row = jobRows(page).filter({ hasText: ticketNo }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.getByRole('button', { name: 'Resume' }).click();

  // Resume opens the job's panel with Resume chosen on its Update tab.
  const resume = page.getByRole('dialog').first();
  await expect(resume.getByRole('radio', { name: 'Resume' })).toHaveAttribute('aria-checked', 'true');
  await resume.getByLabel('What changed').fill('Hinges collected from stores; refitting now.');
  const resumed = page.waitForResponse(
    (r) => r.url().includes(`/tickets/${ticketId}/status/`) && r.request().method() === 'POST',
  );
  await resume.getByRole('button', { name: 'Resume work' }).click();
  expect((await resumed).status(), 'pending must return to in progress').toBe(200);

  // Off the held queue, because it is no longer held.
  await expect(jobRows(page).filter({ hasText: ticketNo })).toHaveCount(0, {
    timeout: 20_000,
  });

  await openTicket(page, '/tech/assigned');
  await resolveFromSheet(page, 'New hinges fitted, frame packed out, door latches.');
});

test('the requester sees it resolved, and the plumber still cannot', async ({ page }) => {
  await login(page, USERS.requester);
  await openSearched(page, '/user/tickets', ticketNo);
  const row = jobRows(page).filter({ hasText: ticketNo });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row.getByText('Resolved')).toBeVisible();

  // Settling a ticket does not widen who may read it. The same 403 as before,
  // now against a ticket that has a resolution note worth leaking.
  await login(page, USERS.technician);
  const token = await bearer(page);
  const read = await page.request.get(`${API}/tickets/${ticketId}/`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(read.status(), 'a resolved ticket is not a public one').toBe(403);
});
