import { test, expect } from '@playwright/test';
import { API, resolvedCard, authHeaders, login, USERS, PLUMBING, CARPENTRY, NRB_HOSTEL, NRB_OFFICE_BLOCK, startRequest, fillFacility, sendRequest, openSearched, raiseCard, jobRows, uniqueSuffix } from './helpers';

// One job card, three jobs: a leaking tap named in two rooms of one hostel,
// which is two jobs, and a door in a third. Each job is a ticket numbered under
// the card and routed to its own trade, and the card page follows them all.
// Nobody has the door yet, so the requester can withdraw it, and a job added
// later is numbered on after the card's last.
test('a requester raises several jobs on one job card, follows them, cancels one and adds another', async ({ page }) => {
  const room = 100 + (Date.now() % 800);
  await login(page, USERS.requester);

  const plumbing = await startRequest(page, PLUMBING.trade);
  await fillFacility(page, plumbing, 0, NRB_HOSTEL, [[1, PLUMBING.item, `${room}, ${room + 1}`, 'E2E card: tap drips all night']]);
  await expect(plumbing.getByText('2 jobs', { exact: true })).toBeVisible();

  const sheet = page.getByRole('dialog', { name: 'New Ticket' });
  await sheet.getByRole('button', { name: `Add ${CARPENTRY.trade}` }).click();
  const carpentry = sheet.getByRole('region', { name: CARPENTRY.trade });
  await fillFacility(page, carpentry, 0, NRB_OFFICE_BLOCK, [[1, CARPENTRY.item, 'Main entrance', 'E2E card: door drags on the floor']]);
  await expect(sheet.locator('footer')).toContainText(`3 jobs · 2 facilities · goes to ${PLUMBING.trade}, ${CARPENTRY.trade}`);

  const card = await sendRequest(page);
  expect(card.card_no).toMatch(/^JC-NRB-\d{5}$/);
  expect(card.jobs.map((j) => j.ticket_no)).toEqual([`${card.card_no}/1`, `${card.card_no}/2`, `${card.card_no}/3`]);

  const sent = page.getByRole('dialog', { name: 'Request sent' });
  await expect(sent.getByRole('listitem')).toHaveText([/Plumbing · 2 jobs/, /Carpentry · 1 job/]);
  await expect(sent).toContainText(/has 3 jobs, due by \d+ \w+/);

  // The card page: every job on it, each its own row under its kind of work.
  await sent.getByRole('button', { name: 'Open job card' }).click();
  await expect(page).toHaveURL(new RegExp(`/user/cards/${card.card_no}$`));
  await expect(page.locator('header h1')).toHaveText(card.card_no);
  await expect(page.getByText('0 of 3 done')).toBeVisible();
  const taps = page.getByRole('table', { name: `${PLUMBING.trade} jobs` }).getByRole('row');
  // The bare numbers typed in a hostel are rooms to everyone who reads the job.
  await expect(taps).toContainText([`Room ${room}`, `Room ${room + 1}`]);
  const door = page.getByRole('table', { name: `${CARPENTRY.trade} jobs` }).getByRole('row');
  await expect(door).toHaveCount(1);

  await door.getByRole('button', { name: 'Actions for /3' }).click();
  await page.getByRole('textbox', { name: 'Reason' }).fill('E2E card: a colleague fixed it');
  const cancelled = page.waitForResponse((r) => r.url().endsWith(`/tickets/${card.jobs[2].id}/cancel/`));
  await page.getByRole('button', { name: 'Cancel job' }).click();
  expect((await cancelled).status()).toBe(204);
  // Nothing on the door is left to do, so its section folds to a word.
  await expect(page.getByRole('button', { name: `${CARPENTRY.trade} cancelled` })).toBeVisible();
  await expect(page.getByText('0 of 2 done')).toBeVisible();

  await page.getByRole('button', { name: 'Add jobs' }).click();
  const more = page.getByRole('dialog', { name: `Add jobs to ${card.card_no}` });
  await more.getByRole('button', { name: `Add ${PLUMBING.trade}`, exact: true }).click();
  await fillFacility(page, more.getByRole('region', { name: PLUMBING.trade }), 0, NRB_HOSTEL, [[1, PLUMBING.item, `${room + 2}`, 'E2E card: and this one']]);
  const added = await sendRequest(page);
  expect(added.card_no).toBe(card.card_no);
  expect(added.jobs.map((j) => j.ticket_no)).toEqual([`${card.card_no}/4`]);
});

test('a card’s jobs are in the order they were written wherever they are listed', async ({ page, request }) => {
  const card = await resolvedCard(request, ['Room 12', 'Room 14', 'Room 16']);
  const numbers = card.jobs.map((j) => j.ticket_no);

  await login(page, USERS.requester);
  const waiting = page.getByRole('region', { name: 'Rate your fixes' }).getByText(new RegExp(`^${card.card_no}/`));
  await expect(waiting).toHaveText(numbers);

  // A table with no card headings keeps them in order too.
  await login(page, USERS.hos);
  await page.goto(`/hos/tickets?search=${card.card_no}`);
  await page.getByRole('button', { name: /^Group:/ }).click();
  await page.getByRole('menuitemradio', { name: 'None' }).click();
  await expect(jobRows(page)).toContainText(numbers);
  // Every job on it ties on these columns, so sorting by one changes nothing, up or down.
  for (const column of ['Section', 'Raised']) {
    for (const sort of ['ascending', 'descending']) {
      const heading = page.getByRole('columnheader', { name: column });
      const sorted = page.waitForResponse((r) => r.url().includes('ordering=') && r.url().includes('page_size=20'));
      await heading.getByRole('button').click();
      await sorted;
      await expect(heading).toHaveAttribute('aria-sort', sort);
      await expect(jobRows(page)).toContainText(numbers);
    }
  }
});

test('My Tickets lists a card’s jobs under the card, without naming the requester to themselves', async ({ page, request }) => {
  const suffix = uniqueSuffix();
  const card = await raiseCard(request, PLUMBING, [`Room ${suffix}-1`, `Room ${suffix}-2`, `Room ${suffix}-3`]);

  await login(page, USERS.requester);
  await openSearched(page, '/user/tickets', card.card_no);

  const header = page.locator('[role="row"][data-group]').filter({ hasText: card.card_no });
  await expect(header).toContainText('3 jobs');
  await expect(header).not.toContainText('Caroline');
  for (const job of card.jobs) await expect(jobRows(page).filter({ hasText: job.ticket_no })).toBeVisible();
});

// A phone goes back to the dashboard: its menu leaves out the My Tickets table.
for (const [viewport, list, path] of [
  [{ width: 1280, height: 800 }, 'My Tickets', '/user/tickets'],
  [{ width: 390, height: 844 }, 'Dashboard', '/user'],
] as const) {
  test(`a card page leads back to where cards are listed, ${viewport.width}px wide`, async ({ page, request }) => {
    const card = await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`]);
    await page.setViewportSize(viewport);
    await login(page, USERS.requester);
    await page.goto(`/user/cards/${card.card_no}`);
    await expect(page.getByText('0 of 1 done')).toBeVisible();

    const back = page.getByRole('link', { name: `Back to ${list}` }).filter({ visible: true });
    await expect(back).toHaveCount(1);
    await back.click();
    await expect(page).toHaveURL((url) => url.pathname === path);
    // A section of its own has no way back: it is where the way back leads.
    await expect(page.getByRole('link', { name: /^Back to/ }).filter({ visible: true })).toHaveCount(0);
  });
}

test('a cancelled job’s trail says who cancelled it and why', async ({ page, request }) => {
  const card = await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`]);
  const [job] = card.jobs;
  const requester = await authHeaders(request, USERS.requester);
  const me = await (await request.get(`${API}/auth/me/`, { headers: requester })).json();
  const cancelled = await request.post(`${API}/tickets/${job.id}/cancel/`, { headers: requester, data: { note: 'E2E: fixed it myself' } });
  expect(cancelled.status()).toBe(204);

  await login(page, USERS.hos);
  await page.goto(`/hos/tickets?job=${job.id}`);
  const panel = page.getByRole('dialog');
  await panel.getByRole('tab', { name: 'Activity' }).click();
  const trail = panel.getByRole('list', { name: 'Activity' });
  await expect(trail.getByText(`${me.full_name.split(' ')[0]} cancelled it`, { exact: true })).toBeVisible();
  await expect(trail.getByText('E2E: fixed it myself')).toBeVisible();
});
