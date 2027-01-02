import { test, expect, type Locator, type Page } from '@playwright/test';
import { apiGet, expectStatus, findJob, login, uniqueSuffix, USERS, PLUMBING, NRB_OFFICE_BLOCK, jobRows, openSearched, resolveOpen, startRequest, fillRow, sendRequest, ticketPopup } from './helpers';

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

/** Open the ticket from the requester's My Tickets and wait for it. */
async function openTicket(page: Page): Promise<void> {
  await (await myTicketRow(page)).click();
  await expect(page.getByRole('dialog').getByText(ticketNo)).toBeVisible();
}

/** Open the ticket from the technician's first page. */
async function openJob(page: Page, table: 'Free to claim' | 'My jobs'): Promise<void> {
  await (await findJob(page, table, ticketNo)).click();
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
  // routed to exactly that pair. It waits under Free to claim for someone to claim.
  await login(page, USERS.technician);
  await openJob(page, 'Free to claim');

  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText(DESCRIPTION)).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Claim' })).toBeVisible();
  // The photo the requester attached reaches the person doing the work.
  await expect(sheet.getByRole('img', { name: EVIDENCE_NAME })).toBeVisible();
});

test('claiming drives it from open straight to in progress', async ({ page }) => {
  // Claim is two hops in one action — open → assigned → in_progress — both
  // logged. The technician should not have to press twice to start work they
  // just volunteered for.
  await login(page, USERS.technician);
  await openJob(page, 'Free to claim');

  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Claim' }).click();

  await expect(sheet.getByRole('button', { name: 'Claim' })).toBeHidden();
  await expectStatus(page, 'In Progress');

  // The assignee logs what they found, under the details.
  await sheet.getByRole('textbox', { name: 'Comment' }).fill(COMMENT);
  await sheet.getByRole('button', { name: 'Send' }).click();
  await expect(sheet.getByText(COMMENT)).toBeVisible();
});

test('while it is in progress the requester sees the history but not the comments', async ({ page }) => {
  await login(page, USERS.requester);
  await openTicket(page);

  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('region', { name: 'What happened' }).getByText('Work started')).toBeVisible();
  await expect(sheet.getByText(COMMENT)).toHaveCount(0);
  await expect(sheet.getByRole('region', { name: 'Comments' })).toHaveCount(0);
});

test('the assignee resolves it, and the requester sees it resolved', async ({ page }) => {
  await login(page, USERS.technician);
  await openJob(page, 'My jobs');

  // A job under way can be resolved, held or escalated, and resolving needs a word on what was done.
  const sheet = ticketPopup(page);
  for (const move of ['Put on hold', 'Escalate to the head of section']) await expect(sheet.getByRole('button', { name: move })).toBeEnabled();
  await expect(sheet.getByRole('button', { name: 'Resolve', exact: true })).toBeDisabled();
  await resolveOpen(page, 'Replaced the washer and tested the tap.');

  // And the requester sees the result, the half that matters to them, on the
  // list row.
  await login(page, USERS.requester);
  const row = await myTicketRow(page);
  await expect(row.getByText('Resolved')).toBeVisible();

  // Resolved, the requester can read what the technician wrote, but not reply.
  await row.getByText(ticketNo).click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByText(COMMENT)).toBeVisible();
  await expect(detail.getByRole('textbox', { name: 'Comment' })).toHaveCount(0);
  await expect(detail.getByText('Rate the work')).toBeVisible();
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

