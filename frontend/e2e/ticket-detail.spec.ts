import { test, expect } from '@playwright/test';
import { apiGet, login, USERS, jobCell, jobRows } from './helpers';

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
};
/** Who an escalated ticket has reached, as its pill's title says it. */
const LEVEL_NAME: Record<string, string> = { hos: 'the head of section', hod: 'the head of department' };

test('the panel matches the job at every status it is found in', async ({ page }) => {
  await login(page, USERS.requester);
  await page.getByRole('link', { name: 'My Tickets' }).click();

  const rows = jobRows(page);
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });

  // The row shows Overdue in place of a late job's status and no level, so both come from the API.
  const mine = await apiGet<{ results: { ticket_no: string; status: string; current_level: string }[] }>(page, '/tickets/?mine=1&page_size=100');
  const truth = new Map(mine.results.map((t) => [t.ticket_no, t]));

  // One row per status the table shows, so every mapping is exercised that the data allows.
  const seen = new Set<string>();
  let escalatedChecked = false;
  for (const row of await rows.all()) {
    const ticketNo = (await jobCell(row).innerText()).trim();
    const ticket = truth.get(ticketNo);
    if (!ticket) continue;
    const { pill, step } = STATUS[ticket.status];
    const level = LEVEL_NAME[ticket.current_level] ?? null;
    const wanted = !seen.has(ticket.status) || (level && !escalatedChecked);
    if (!wanted) continue;
    seen.add(ticket.status);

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
      : ticket.status === 'pending' ? /^Clock paused/ : /^(Due|Overdue by) /;
    await expect(panel.getByText(target).first()).toBeVisible();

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
