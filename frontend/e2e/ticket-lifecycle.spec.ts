import { test, expect, type Locator, type Page } from '@playwright/test';
import { apiGet, login, myJobs, uniqueSuffix, USERS, PLUMBING, NRB_OFFICE_BLOCK, jobRows, openSearched, resolveFromSheet, startRequest, fillRow, sendRequest } from './helpers';

// A requester raises a job on the New Ticket page; the technician it routes to claims and works it; the requester rates it.

test.describe.configure({ mode: 'serial' });

const suffix = uniqueSuffix();
const DESCRIPTION = `E2E ${suffix} — tap dripping continuously in the wash room`;
const COMMENT = `Washer is worn through; replacing it today (${suffix}).`;

/** Set by the first test, read by the rest. */
let ticketNo = '';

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

/** Open the ticket from the technician's My Jobs, under the tab it sits under. */
async function openJob(page: Page, tab: 'Available' | 'My work'): Promise<void> {
  await myJobs(page, tab, ticketNo);
  await jobRows(page).filter({ hasText: ticketNo }).first().click();
  await expect(page.getByRole('dialog').getByText(ticketNo)).toBeVisible();
}

const EVIDENCE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const EVIDENCE_NAME = 'evidence.png';

test('a requester raises a plumbing ticket with an office-block location', async ({ page }) => {
  await login(page, USERS.requester);

  // A building off the register, the issue, where in it, and a photo.
  await startRequest(page);
  await fillRow(page, 1, { building: NRB_OFFICE_BLOCK, issue: PLUMBING.item, of: PLUMBING.of, where: `Floor 2 Room ${suffix.slice(-3)}`, description: DESCRIPTION });

  // The photo is held on the page; the request goes out after the ticket exists.
  // The assertion that matters is the POST below, not the button.
  await page.getByLabel('Photo file for row 1').setInputFiles({
    name: EVIDENCE_NAME,
    mimeType: 'image/png',
    buffer: EVIDENCE_PNG,
  });
  await expect(page.getByRole('button', { name: '1 photo on row 1. Add another' })).toBeVisible();

  const uploaded = page.waitForResponse(
    (r) => r.url().includes('/attachments/') && r.request().method() === 'POST' && r.ok(),
  );
  const card = await sendRequest(page);
  expect((await uploaded).status(), 'the photo must actually be uploaded').toBe(201);

  ticketNo = card.jobs[0].ticket_no;
  expect(ticketNo, 'the backend must allocate a ticket number').toBeTruthy();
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
  await openJob(page, 'My work');

  const sheet = page.getByRole('dialog');
  // The moves are the Update tab's choices. Only the transitions
  // `VALID_NEXT_STATUS` allows are offered, so this also asserts that in_progress →
  // resolved is offered at all.
  await expect(sheet.getByRole('radio')).toHaveText(['Hold', 'Resolve', 'Escalate']);
  // Resolve is the common move, so the tab opens on it.
  await resolveFromSheet(page, 'Replaced the washer and tested the tap.');

  // And the requester sees the result, the half that matters to them, on the
  // list row.
  await login(page, USERS.requester);
  const row = await myTicketRow(page);
  await expect(row.getByText('Resolved')).toBeVisible();

  // Resolved, the requester can read what the technician wrote, but not reply.
  await row.getByText(ticketNo).click();
  const detail = page.getByRole('dialog');
  await detail.getByRole('tab', { name: /^Comments/ }).click();
  await expect(detail.getByText(COMMENT)).toBeVisible();
  await expect(detail.getByPlaceholder('Add a comment…')).toHaveCount(0);
  await expect(detail.getByRole('region', { name: 'Rate this fix' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();

  // Rating is the requester's half of the lifecycle. A press on the stars opens
  // the rating with those stars chosen and room for a comment; sending both closes it.
  const stars = row.getByRole('radiogroup', { name: /^Rate / });
  await expect(stars.getByRole('radio')).toHaveCount(5);
  await stars.getByRole('radio', { name: '4 stars' }).click();
  const form = page.getByRole('dialog', { name: /^Rate / });
  await expect(form.getByRole('radio', { name: '4 stars' })).toHaveAttribute('aria-checked', 'true');
  const said = `Quick and tidy (${suffix}).`;
  await form.getByLabel('Comment (optional)').fill(said);
  const rated = page.waitForResponse((r) => r.url().includes('/feedback/') && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Rate and close' }).click();
  expect((await rated).ok(), 'the rating must be accepted').toBeTruthy();
  await expect(form).toBeHidden();

  await expect(row).toContainText('Closed');
  const id = (await apiGet<{ results: { id: number; ticket_no: string }[] }>(page, `/tickets/?search=${encodeURIComponent(ticketNo)}`))
    .results.find((t) => t.ticket_no === ticketNo)!.id;
  const job = await apiGet<{ status: string; rating: number | null }>(page, `/tickets/${id}/`);
  expect(job.status).toBe('closed');
  expect(job.rating).toBe(4);
});

