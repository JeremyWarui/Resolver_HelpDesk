import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { login, seedPassword, USERS, API, PLUMBING, apiGet, assignJob, authHeaders, raiseCard, uniqueSuffix } from './helpers';

/** The Notifications page's messages, one card each, under their day. */
const messages = (page: Page) => page.getByRole('main').locator('section > ul > li');

// The Notifications page: every role has it in the sidebar with an unread
// count, it filters server-side, and a row opens its ticket.

/** A plumbing job the requester raised just now, for the HOS to assign to the technician. */
async function plumbingTicketToAssign(request: APIRequestContext) {
  const requesterAuth = await authHeaders(request, USERS.requester);
  const hosAuth = await authHeaders(request, USERS.hos);
  const techAuth = await authHeaders(request, USERS.technician);
  const card = await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`]);
  const technician = await (await request.get(`${API}/auth/me/`, { headers: techAuth })).json();
  return { requesterAuth, hosAuth, plumbing: card.jobs[0], technician };
}

test('an assignment reaches the requester, unread, and opens its ticket', async ({ page, request }) => {
  // Set up: the HOS assigns one of the requester's open tickets.
  const { requesterAuth, hosAuth, plumbing, technician } = await plumbingTicketToAssign(request);

  // Start from nothing unread, so the one assignment is all the page shows.
  await request.post(`${API}/notifications/read-all/`, { headers: requesterAuth });
  const assigned = await assignJob(request, hosAuth, plumbing, technician.id, { messages: true });
  expect(assigned.ok, 'the HOS assigns the ticket').toBeTruthy();

  await login(page, USERS.requester);

  // The sidebar counts it.
  const navItem = page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: /Notifications/ });
  const badge = navItem.getByLabel(/^\d+ unread$/);
  await expect(badge).toBeVisible();
  expect(Number(await badge.innerText())).toBeGreaterThan(0);
  await navItem.click();
  await expect(page).toHaveURL(/\/user\/notifications$/);
  await expect(page.locator('header h1')).toHaveText('Notifications');

  // Unread is a server-side filter, and holds exactly what arrived.
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Unread/ }).click();
  const row = messages(page).filter({ hasText: plumbing.ticket_no });
  await expect(row.first()).toBeVisible();

  // A message opens its ticket and is read from then on. Older messages may name
  // the same ticket, so count rather than assume one.
  const unreadBefore = await row.count();
  await row.first().click();
  await expect(page.getByRole('dialog').getByText(plumbing.ticket_no).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row).toHaveCount(unreadBefore - 1);
});

test('the top bar names who is signed in, and its bell opens notifications and says what is unread', async ({ page }) => {
  await login(page, USERS.technician);
  const me = await apiGet(page, `/auth/me/`);
  await expect(page.getByTestId('signed-in-as')).toHaveText(me.full_name);

  const unread = await (await apiGet(page, `/notifications/?limit=1`)).unread_count;
  const bell = page.locator('header').getByRole('link', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName(unread > 0 ? `Notifications, ${unread} unread` : 'Notifications');
  await bell.click();
  await expect(page).toHaveURL(/\/tech\/notifications$/);
  await expect(page.locator('header h1')).toHaveText('Notifications');

  // On a phone the drawer is closed, and the bell still carries the count.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(bell).toBeVisible();
  await expect(page.locator('header').getByRole('button', { name: 'Open menu' })).toBeVisible();
});

test('the page shows about a screenful, and Load more adds the next one', async ({ page, request }) => {
  // The page's own rule: a row is about 80px under a 240px header, 6 to 20 rows.
  const viewportHeight = page.viewportSize()!.height;
  const pageSize = Math.min(20, Math.max(6, Math.floor((viewportHeight - 240) / 80)));

  const requesterAuth = await authHeaders(request, USERS.requester);
  const feed = await (await request.get(`${API}/notifications/`, {
    headers: requesterAuth, params: { limit: pageSize + 1 },
  })).json();
  test.skip(feed.results.length <= pageSize, 'the requester has one page of notifications or fewer');

  await login(page, USERS.requester);
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: /Notifications/ }).click();
  const rows = messages(page);
  await expect(rows).toHaveCount(pageSize);

  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(rows.nth(pageSize)).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(pageSize);
});

test('a ticket link opened signed out, as from an email, asks for a sign-in and then opens the ticket', async ({ page, request }) => {
  const { plumbing } = await plumbingTicketToAssign(request);

  await page.goto(`/hos/jobs/${plumbing.id}`);
  await page.getByLabel('Email').fill(USERS.hos);
  await page.getByLabel('Password', { exact: true }).fill(seedPassword());
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('dialog').getByText(plumbing.ticket_no).first()).toBeVisible();
});

test('signing in never leaves for an address outside the role\'s own pages', async ({ page }) => {
  for (const next of ['//example.org/user', 'https://example.org', '/hos/tickets']) {
    await page.goto(`/login?next=${encodeURIComponent(next)}`);
    await page.getByLabel('Email').fill(USERS.requester);
    await page.getByLabel('Password', { exact: true }).fill(seedPassword());
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/^http:\/\/[^/]+\/user$/);
    await page.evaluate(() => localStorage.clear());
  }
});

test('the HOS handover note reaches the technician as a message', async ({ page, request }) => {
  const { hosAuth, plumbing, technician } = await plumbingTicketToAssign(request);

  const handover = `Shut the mains valve first (${Date.now().toString(36)})`;
  const assigned = await assignJob(request, hosAuth, plumbing, technician.id, { note: handover, messages: true });
  expect(assigned.ok, 'the HOS assigns with a handover note').toBeTruthy();

  await login(page, USERS.technician);
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: /Notifications/ }).click();
  const message = page.getByRole('main').getByText(handover);
  await expect(message).toBeVisible();
  // It sits on the row that says the job is theirs.
  await expect(messages(page).filter({ hasText: handover }))
    .toContainText(`${plumbing.ticket_no} has been assigned to you`);
});
