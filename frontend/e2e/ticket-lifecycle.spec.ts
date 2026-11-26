import { test, expect, type Locator, type Page } from '@playwright/test';
import { login, uniqueSuffix, USERS, PLUMBING, NRB_OFFICE_BLOCK, API, authHeaders, jobRows, openSearched } from './helpers';

// The path the whole product exists to serve: a requester raises a ticket
// through the wizard, the technician it routes to claims it and works it, and
// it comes back resolved.
//
// Worth driving in a browser rather than trusting types, because every step
// here is a place where the frontend and backend agree only by convention:
// the wizard posts a `location` shape the create serializer validates,
// claim depends on `open` implying unassigned, and the Update tab's moves come
// from `VALID_NEXT_STATUS`, a hand-maintained mirror of `ALLOWED` in lifecycle.py.
//
// Serial: each step needs the ticket the previous one left behind. Tickets are
// append-only (TicketLog is immutable), so this leaves its ticket in place —
// the `E2E` marker in the description is how you find them.

test.describe.configure({ mode: 'serial' });

const suffix = uniqueSuffix();
const DESCRIPTION = `E2E ${suffix} — tap dripping continuously in the wash room`;
const COMMENT = `Washer is worn through; replacing it today (${suffix}).`;

/** Set by the first test, read by the rest. */
let ticketNo = '';
let ticketId = 0;

/** The requester's My Tickets, searched for this ticket; returns its row. */
async function myTicketRow(page: Page): Promise<Locator> {
  await openSearched(page, '/user/tickets', ticketNo);
  return jobRows(page).filter({ hasText: ticketNo });
}

/** Open the ticket from the requester's My Tickets and wait for the detail sheet. */
async function openTicket(page: Page): Promise<void> {
  await (await myTicketRow(page)).click();
  await expect(page.getByRole('dialog').getByText(ticketNo)).toBeVisible();
}

/** Open the ticket from the technician's My Jobs, on the tab it sits under. */
async function openJob(page: Page, tab: 'Available' | 'Active'): Promise<void> {
  await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
  // The card's title is the button that opens it; Claim is the other one.
  const card = page.getByRole('article', { name: new RegExp(`${ticketNo}$`) });
  await card.getByRole('button', { name: PLUMBING.item, exact: true }).click();
  await expect(page.getByRole('dialog').getByText(ticketNo)).toBeVisible();
}

const EVIDENCE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const EVIDENCE_NAME = 'evidence.png';

test('a requester raises a plumbing ticket with an office-block location', async ({ page }) => {
  await login(page, USERS.requester);

  await page.getByRole('button', { name: 'New Ticket' }).first().click();
  const wizard = page.getByRole('dialog');

  // ── Step 1: trade, then facility, then the fault ──────────────────────────
  await wizard.getByRole('button', { name: PLUMBING.trade }).click();
  // A location is a facility off the register plus where in it.
  await wizard.getByRole('button', { name: 'Office' }).click();
  await wizard.getByRole('combobox').last().click();
  await page.getByRole('option', { name: NRB_OFFICE_BLOCK }).click();
  await wizard.getByRole('button', { name: PLUMBING.item }).click();
  await wizard.getByRole('button', { name: 'Next' }).click();

  // ── Step 2: where in it, the description and a photo ──────────────────────
  await wizard.getByLabel('Where in it').fill(`Floor 2, Room ${suffix.slice(-3)}`);
  await wizard.getByPlaceholder('Describe the fault — what is wrong, and since when…').fill(DESCRIPTION);

  // The uploader stages the file; the request goes out after the ticket exists.
  // The assertion that matters is the POST below, not the file row.
  await wizard.locator('input[type="file"]').setInputFiles({
    name: EVIDENCE_NAME,
    mimeType: 'image/png',
    buffer: EVIDENCE_PNG,
  });
  await expect(wizard.getByText(EVIDENCE_NAME)).toBeVisible();
  await wizard.getByRole('button', { name: 'Add to job card' }).click();

  // ── Step 3: the job card, with the contact number, and submit ─────────────
  await expect(wizard.getByText(PLUMBING.item)).toBeVisible();
  await wizard.getByPlaceholder('0712 345 678').fill('0712 345 678');

  const created = page.waitForResponse(
    (r) =>
      /\/job-cards\/$/.test(new URL(r.url()).pathname) &&
      r.request().method() === 'POST' &&
      r.ok(),
  );
  const uploaded = page.waitForResponse(
    (r) =>
      r.url().includes('/attachments/') && r.request().method() === 'POST' && r.ok(),
  );
  await wizard.getByRole('button', { name: /Submit job card/ }).click();
  const body = await (await created).json();
  expect((await uploaded).status(), 'the staged file must actually be uploaded').toBe(201);

  // Create answers the card and each job's `{id, ticket_no}` and nothing
  // else — deliberately, so the caller refetches through the scoped read path
  // rather than trusting a write response. That the ticket opens unassigned is
  // asserted in the next test, where the Claim button only renders for
  // `open` + no assignee.
  ticketNo = body.jobs[0].ticket_no;
  ticketId = body.jobs[0].id;
  expect(ticketNo, 'the backend must allocate a ticket number').toBeTruthy();

  await expect(wizard.getByText('Request submitted')).toBeVisible();
});

test('the ticket reaches the plumbing technician at that campus', async ({ page }) => {
  // Scope is pairwise (campus AND trade), so this asserts more than "a list
  // rendered": Esther Wairimu is linked to (Nairobi, Plumbing) and the ticket
  // routed to exactly that pair. It waits under Available for someone to claim.
  await login(page, USERS.technician);
  await openJob(page, 'Available');

  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText(DESCRIPTION)).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Claim' })).toBeVisible();
  // The photo the requester attached reaches the person doing the work.
  await sheet.getByRole('tab', { name: /^Photos/ }).click();
  await expect(sheet.getByRole('img', { name: EVIDENCE_NAME })).toBeVisible();
});

test('claiming drives it from open straight to in progress', async ({ page }) => {
  // Claim is two hops in one action — open → assigned → in_progress — both
  // logged. The technician should not have to press twice to start work they
  // just volunteered for.
  await login(page, USERS.technician);
  await openJob(page, 'Available');

  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Claim' }).click();

  await expect(sheet.getByRole('button', { name: 'Claim' })).toBeHidden();
  await expect(sheet.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Started');

  // The assignee logs what they found, from the box under the Comments tab.
  await sheet.getByRole('tab', { name: /^Comments/ }).click();
  await sheet.getByPlaceholder('Add a comment…').fill(COMMENT);
  await sheet.getByRole('button', { name: 'Send' }).click();
  await expect(sheet.getByText(COMMENT)).toBeVisible();
});

test('while it is in progress the requester sees the trail but not the comments', async ({ page }) => {
  await login(page, USERS.requester);
  await openTicket(page);

  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('list', { name: 'Activity' })).toBeVisible();
  await expect(sheet.getByText(COMMENT)).toHaveCount(0);
  await expect(sheet.getByRole('tab', { name: /^Comments/ })).toHaveCount(0);
});

test('the assignee resolves it, and the requester sees it resolved', async ({ page }) => {
  await login(page, USERS.technician);
  await openJob(page, 'Active');

  const sheet = page.getByRole('dialog');
  // The moves are the Update tab's choices. Only the transitions
  // `VALID_NEXT_STATUS` allows are offered, so this also asserts that in_progress →
  // resolved is offered at all.
  await expect(sheet.getByRole('radio')).toHaveText(['Hold', 'Resolve', 'Escalate']);
  await sheet.getByRole('radio', { name: 'Resolve' }).click();
  await sheet.getByLabel('What was done').fill('Replaced the washer and tested the tap.');
  await sheet.getByRole('button', { name: /^Resolve( only)?$/ }).click();
  await expect(sheet.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Resolved');

  // And the requester sees the result — the half that matters to them. Read it
  // off the list row rather than opening the ticket: resolved work waiting on
  // the requester raises a "Rate resolution" prompt, which intercepts the
  // click on the dashboard.
  await login(page, USERS.requester);
  const row = await myTicketRow(page);
  await expect(row.getByText('Resolved')).toBeVisible();

  // Resolved, the requester can read what the technician wrote, but not reply.
  await row.getByText(ticketNo).click();
  const detail = page.getByRole('dialog');
  await detail.getByRole('tab', { name: /^Comments/ }).click();
  await expect(detail.getByText(COMMENT)).toBeVisible();
  await expect(detail.getByPlaceholder('Add a comment…')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();

  // Rating is the requester's half of the lifecycle: feedback, then close.
  // The Actions cell keys on `has_feedback`, which list rows carry; `feedback`
  // is on the detail shape alone.
  await expect(row.getByRole('button', { name: 'Rate & close' })).toBeVisible();
  await row.getByRole('button', { name: 'Rate & close' }).click();

  const rating = page.getByRole('dialog').filter({ hasText: 'Rate resolution' });
  await rating.getByLabel('4 stars').click();
  await rating.getByRole('button', { name: 'Submit & close ticket' }).click();
  await expect(rating).toBeHidden({ timeout: 20_000 });

  const ratedRow = page.getByRole('row').filter({ hasText: ticketNo });
  await expect(ratedRow.getByText('Closed')).toBeVisible({ timeout: 20_000 });
  await expect(ratedRow.getByRole('button', { name: 'Rate & close' })).toHaveCount(0);
});

test('a technician at the same campus but a different trade cannot see it', async ({ request }) => {
  // The sharp negative. Anthony Gitau is at Nairobi like the assignee, but
  // linked to Carpentry and Painting — never Plumbing. Scope is pairwise
  // (campus AND trade) via Exists on TechnicianTrade; the plausible
  // regression is scoping by campus alone, and this is the case that would
  // catch it from the UI. `scoped_ticket_qs` fails closed, so an unscoped
  // ticket is not merely hidden from a list — the server refuses it.
  const read = (auth: Record<string, string>) => request.get(`${API}/tickets/${ticketId}/`, { headers: auth });
  expect((await read(await authHeaders(request, USERS.technician))).status(), 'the plumber reads it').toBe(200);
  expect((await read(await authHeaders(request, USERS.technicianOtherTrade))).status()).toBe(403);
});
