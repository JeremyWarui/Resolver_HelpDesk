import { test, expect, type APIRequestContext } from '@playwright/test';
import { API, apiGet, assignJob, authHeaders, login, USERS, PLUMBING, jobRows, raiseCard, uniqueSuffix } from './helpers';

// The job panel leads with what the job is and where it stands: a title, the
// status, five steps whose current one matches it, and one line on its target.

/** Every status by its API code: the pill's word, and the step it stands at. */
const STATUS: Record<string, { pill: string; step: string }> = {
  open: { pill: 'Open', step: 'Raised' },
  assigned: { pill: 'Assigned', step: 'Assigned' },
  in_progress: { pill: 'In Progress', step: 'Started' },
  pending: { pill: 'On Hold', step: 'On Hold' },
  resolved: { pill: 'Resolved', step: 'Resolved' },
  closed: { pill: 'Closed', step: 'Closed' },
  cancelled: { pill: 'Cancelled', step: 'Raised' },
};
/** Who an escalated ticket has reached, as its pill's title says it. */
const LEVEL_NAME: Record<string, string> = { hos: 'the head of section', hod: 'the head of department' };

test('the panel matches the job at every status it is found in', async ({ page }) => {
  await login(page, USERS.requester);
  await page.getByRole('link', { name: 'My Tickets' }).click();

  const rows = jobRows(page);
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });

  // The row shows no level, so it comes from the API, as does whether the job is late.
  const mine = await apiGet<{ results: { ticket_no: string; status: string; current_level: string; is_breaching: boolean }[] }>(page, '/tickets/?mine=1&page_size=100');

  // One row per status the table shows, so every mapping is exercised that the data allows.
  // Rows are found by number: a card whose jobs are all rated folds once its totals load,
  // so the rows on screen change under a list taken earlier.
  const seen = new Set<string>();
  let escalatedChecked = false;
  for (const ticket of mine.results) {
    const ticketNo = ticket.ticket_no;
    const row = rows.filter({ has: page.getByText(ticketNo, { exact: true }) }).first();
    if (!(await row.isVisible())) continue;
    const { pill, step } = STATUS[ticket.status];
    const level = LEVEL_NAME[ticket.current_level] ?? null;
    const wanted = !seen.has(ticket.status) || (level && !escalatedChecked);
    if (!wanted) continue;
    seen.add(ticket.status);

    // The row says the same status as the panel, late or not; a late live job also says how late.
    const statusCell = row.getByRole('cell').filter({ has: page.getByText(pill, { exact: true }) });
    await expect(statusCell).toHaveCount(1);
    const late = ticket.is_breaching && !['pending', 'resolved', 'closed', 'cancelled'].includes(ticket.status);
    if (late) await expect(statusCell).toContainText(/Overdue \d+[mhd]$/);
    else await expect(statusCell).not.toContainText('Overdue');

    await row.click();
    const panel = page.getByRole('dialog');
    await expect(panel.getByText(ticketNo, { exact: true })).toBeVisible();

    // Five steps, the current one named for where the job stands, and the pill beside the title saying the same.
    const progress = panel.getByRole('list', { name: 'Progress' });
    await expect(progress.getByRole('listitem')).toHaveCount(5);
    await expect(progress.locator('[aria-current="step"]')).toContainText(step);
    await expect(panel.locator('header').getByText(pill, { exact: true })).toBeVisible();

    // The title is the service, not the number.
    await expect(panel.getByRole('heading', { level: 2 })).not.toHaveText(ticketNo);

    // One line on the target: settled work says how long it took, held work that the clock is paused, live work when it is due.
    const target = ticket.status === 'resolved' || ticket.status === 'closed' ? /^Done in /
      : ticket.status === 'pending' ? /^Clock paused/ : late ? /^Overdue by / : /^Due /;
    if (ticket.status !== 'cancelled') await expect(panel.getByText(target).first()).toBeVisible();
    // Settled work names its target and whether it was met.
    if (ticket.status === 'resolved' || ticket.status === 'closed') await expect(panel.getByText(/^Done in .+, target .+, (on time|missed)$/)).toBeVisible();

    // A settled job's trail says who resolved it.
    const trail = panel.getByRole('list', { name: 'Activity' });
    await expect(trail).toBeVisible();
    if (ticket.status === 'resolved' || ticket.status === 'closed') await expect(trail.getByText(/resolved the job/).first()).toBeVisible();

    // The escalation pill follows the level, and is absent below it.
    if (level) {
      await expect(panel.getByTitle(`Escalated to ${level}`)).toBeVisible();
      escalatedChecked = true;
    } else {
      await expect(panel.locator('[title^="Escalated to"]')).toHaveCount(0);
    }

    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }
  expect(seen.size, 'more than one status was checked').toBeGreaterThan(1);
});

test('a job is late when the server says so, whatever the clock on the screen reads', async ({ page, request }) => {
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  // A browser clock a fortnight fast: every target of a job raised now is behind it.
  await page.clock.setSystemTime(Date.now() + 14 * 24 * 3600 * 1000);
  await login(page, USERS.requester);
  await page.goto(`/user/jobs/${job.id}`);

  const panel = page.getByRole('dialog');
  await expect(panel.getByText(job.ticket_no, { exact: true })).toBeVisible();
  await expect(panel.getByText(/^Due /)).toBeVisible();
  await expect(panel.getByText(/^Overdue by /)).toHaveCount(0);
  await expect(panel.getByText(/ left$/)).toHaveCount(0);
});

test('a job has its own address, which opens its panel', async ({ page }) => {
  await login(page, USERS.requester);
  const mine = await apiGet<{ results: { id: number; ticket_no: string }[] }>(page, '/tickets/?mine=1&page_size=1');
  const [job] = mine.results;
  await page.goto(`/user/jobs/${job.id}`);
  await expect(page).toHaveURL((url) => url.searchParams.get('job') === String(job.id));
  await expect(page.getByRole('dialog').getByText(job.ticket_no, { exact: true })).toBeVisible();

  // Closing it takes it off the address.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).not.toHaveURL(/job=/);
});

test('another job switches the panel, and a click on the page beside it closes it', async ({ page, request }) => {
  const suffix = uniqueSuffix();
  const card = await raiseCard(request, PLUMBING, [`Room ${suffix}-1`, `Room ${suffix}-2`]);
  const [first, second] = card.jobs;
  await login(page, USERS.requester);
  await page.goto(`/user/cards/${card.card_no}`);

  const rows = page.getByRole('table', { name: `${PLUMBING.trade} jobs` }).getByRole('row');
  const panel = page.getByRole('dialog');
  // Each row is clicked at its left end, clear of the panel over the right of the page.
  await rows.nth(0).click({ position: { x: 30, y: 20 } });
  await expect(panel.getByText(first.ticket_no, { exact: true })).toBeVisible();

  await rows.nth(1).click({ position: { x: 30, y: 20 } });
  await expect(page).toHaveURL((url) => url.searchParams.get('job') === String(second.id));
  await expect(panel.getByText(second.ticket_no, { exact: true })).toBeVisible();

  // A control on the page does its own thing and leaves the panel open: here, folding the section away.
  await page.getByRole('button', { name: PLUMBING.trade, exact: true }).click();
  await expect(rows).toHaveCount(0);
  await expect(panel.getByText(second.ticket_no, { exact: true })).toBeVisible();

  await page.locator('main').click({ position: { x: 10, y: 5 } });
  await expect(panel).toBeHidden();
  await expect(page).not.toHaveURL(/job=/);
});

/** A job `sender` raised, assigned to the technician and resolved. */
async function resolvedJob(request: APIRequestContext, sender: string) {
  const techAuth = await authHeaders(request, USERS.technician);
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`], sender)).jobs;
  const technician = await (await request.get(`${API}/auth/me/`, { headers: techAuth })).json();
  expect((await assignJob(request, await authHeaders(request, USERS.hos), job, technician.id)).ok).toBeTruthy();
  for (const status of ['in_progress', 'resolved']) {
    const moved = await request.post(`${API}/tickets/${job.id}/status/`, { headers: techAuth, data: { status, reason: 'Replaced the washer.' } });
    expect(moved.ok(), `the job moves to ${status}`).toBeTruthy();
  }
  return job;
}

test('an HOS reopens a job they raised, and is not offered it on one they did not', async ({ page, request }) => {
  const own = await resolvedJob(request, USERS.hos);
  const other = await resolvedJob(request, USERS.requester);
  await login(page, USERS.hos);
  const panel = page.getByRole('dialog', { name: PLUMBING.item });

  await page.goto(`/hos/jobs/${other.id}`);
  await expect(panel.getByText(other.ticket_no, { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Copy link' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Reopen' })).toHaveCount(0);

  await page.goto(`/hos/jobs/${own.id}`);
  await expect(panel.getByText(own.ticket_no, { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Reopen' }).click();
  // The question has the focus, and Escape closes it without closing the job.
  const wrong = page.getByRole('textbox', { name: 'What is still wrong?' });
  await expect(wrong).toBeFocused();
  await wrong.press('Escape');
  await expect(wrong).toBeHidden();
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Reopen' }).click();
  await wrong.fill('It drips again.');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reopen' }).click();
  await expect(page.getByText(`${own.ticket_no} reopened.`)).toBeVisible();
  await expect(panel.locator('header').getByText('Open', { exact: true })).toBeVisible();
});

test('a requester whose job is not fixed reopens it from the rating', async ({ page, request }) => {
  const job = await resolvedJob(request, USERS.requester);
  await login(page, USERS.requester);
  await page.goto(`/user/cards/${job.ticket_no.split('/')[0]}`);
  await page.getByRole('radio', { name: '1 star', exact: true }).click();
  await page.getByRole('textbox', { name: 'Comment' }).fill('The tap still drips at night.');
  await page.getByRole('button', { name: 'Not fixed? Reopen it' }).click();
  // The comment carries over, and reopening needs to say what is wrong.
  const wrong = page.getByRole('textbox', { name: 'What is still wrong?' });
  await expect(wrong).toHaveValue('The tap still drips at night.');
  await wrong.clear();
  await expect(page.getByRole('alertdialog').getByRole('button', { name: 'Reopen' })).toBeDisabled();
  await wrong.fill('The tap still drips at night.');
  // By keyboard, inside a row that opens the job on Enter.
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reopen' }).press('Enter');
  await expect(page.getByText(`${job.ticket_no} reopened.`)).toBeVisible();
  await expect(page.getByRole('row').getByText('Open', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/cards\/[^/?]+$/);

  // The next technician reads why it came back.
  const technician = await (await request.get(`${API}/auth/me/`, { headers: await authHeaders(request, USERS.technician) })).json();
  expect((await assignJob(request, await authHeaders(request, USERS.hos), job, technician.id)).ok).toBeTruthy();
  await login(page, USERS.technician);
  await page.goto(`/tech/jobs/${job.id}`);
  const panel = page.getByRole('dialog', { name: PLUMBING.item });
  await expect(panel.getByText('said when reopening it')).toBeVisible();
  await expect(panel.getByText('The tap still drips at night.')).toBeVisible();
});

test('a resolved job opens on a Rate this fix row, and rating it there closes it', async ({ page, request }) => {
  const job = await resolvedJob(request, USERS.requester);
  await login(page, USERS.requester);
  await page.goto(`/user/jobs/${job.id}`);
  const panel = page.getByRole('dialog', { name: PLUMBING.item });
  const row = panel.getByRole('region', { name: 'Rate this fix' });
  await expect(row).toBeVisible();
  await expect(row.getByRole('radio')).toHaveCount(5);

  await row.getByRole('radio', { name: '5 stars' }).click();
  const form = page.getByRole('dialog', { name: `Rate ${job.ticket_no}` });
  await expect(form.getByRole('radio', { name: '5 stars' })).toHaveAttribute('aria-checked', 'true');
  await form.getByLabel('Comment (optional)').fill('Fixed the same morning.');
  const rated = page.waitForResponse((r) => r.url().includes(`/tickets/${job.id}/feedback/`) && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Rate and close' }).click();
  expect((await rated).ok()).toBeTruthy();

  await expect(panel.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Closed');
  await expect(row).toHaveCount(0);
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('a photo that will not upload leaves the job resolved, and says only the photo failed', async ({ page, request }) => {
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  const technician = await authHeaders(request, USERS.technician);
  const me = await (await request.get(`${API}/auth/me/`, { headers: technician })).json();
  expect((await assignJob(request, await authHeaders(request, USERS.hos), job, me.id)).ok).toBeTruthy();

  let down = true;
  await page.route(`**/tickets/${job.id}/attachments/`, (route) => (down && route.request().method() === 'POST' ? route.abort() : route.continue()));
  await login(page, USERS.technician);
  await page.goto(`/tech?job=${job.id}`);
  const panel = page.getByRole('dialog').first();
  await panel.getByRole('button', { name: 'Start work' }).click();
  await panel.getByLabel('What was done').fill('Replaced the washer.');
  await panel.getByLabel('After photo', { exact: true }).setInputFiles({ name: 'after.png', mimeType: 'image/png', buffer: PNG });
  await panel.getByRole('button', { name: /^Resolve( only)?$/ }).click();

  await expect(page.getByText(`The photos on ${job.ticket_no} did not upload.`)).toBeVisible();
  await expect(page.getByText(`Could not resolve ${job.ticket_no}`)).toHaveCount(0);
  await expect(panel.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]')).toContainText('Resolved');

  // Trying again sends the same photo, still as the proof of the fix.
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(panel.getByRole('list', { name: 'Activity' }).getByText('After', { exact: true })).toBeVisible();

  // Starting work carries no note of its own, so the requester's message says it once.
  const logs = await (await request.get(`${API}/tickets/${job.id}/logs/`, { headers: technician })).json();
  expect(logs.results.find((l: { to_value: string }) => l.to_value === 'in_progress').reason).toBe('');
});

test('on a short screen the panel scrolls under its tabs, which stay in reach with the buttons', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 600 });
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  const technician = await authHeaders(request, USERS.technician);
  const me = await (await request.get(`${API}/auth/me/`, { headers: technician })).json();
  expect((await assignJob(request, await authHeaders(request, USERS.hos), job, me.id, { note: 'Ask for the key.' })).ok).toBeTruthy();
  expect((await request.post(`${API}/tickets/${job.id}/status/`, { headers: technician, data: { status: 'in_progress' } })).ok()).toBeTruthy();

  await login(page, USERS.technician);
  await page.goto(`/tech?job=${job.id}`);
  const panel = page.getByRole('dialog').first();
  await panel.getByRole('button', { name: 'After photo' }).scrollIntoViewIfNeeded();
  for (const reach of [
    panel.getByRole('button', { name: 'After photo' }), panel.getByRole('tab', { name: 'Update' }),
    panel.getByRole('button', { name: 'Close' }), panel.getByRole('button', { name: /^Resolve/ }).last(),
  ]) await expect(reach).toBeInViewport({ ratio: 0.95 });
});
