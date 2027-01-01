import { test, expect } from '@playwright/test';
import type { DashboardEnvelope, OverviewEnvelope } from '../src/types';
import { login, USERS, API, PLUMBING, apiGet, assignJob, authHeaders, jobRows, raiseCard, uniqueSuffix } from './helpers';

// The HOS and the HOD share one dashboard and one Reports page, built from the
// manager's pieces. The server decides the scope: their campus, and open work
// and figures by trade.

test('a list that will not load is said to have failed, never counted as none', async ({ page }) => {
  await login(page, USERS.hos);
  await expect(page.locator('header h1')).toHaveText('Dashboard');
  await page.route(/\/api\/v1\/(tickets|notifications)\/\?/, (route) => route.fulfill({ status: 500, json: { detail: 'Down.' } }));

  await page.goto('/hos/tickets');
  await expect(page.getByText('Could not load tickets')).toBeVisible();
  // The tab carries no count, which is not the same as none.
  await expect(page.getByRole('tab', { name: 'Unassigned', exact: true })).toBeVisible();

  await page.goto('/hos/notifications');
  await expect(page.getByText('Could not load notifications')).toBeVisible();
});

for (const role of ['hos', 'hod'] as const) {
  test(`${role}: the dashboard cuts open work by section, not by campus, and the badge counts what waits for them`, async ({ page }) => {
    await login(page, USERS[role]);
    await expect(page.locator('header h1')).toHaveText('Dashboard');
    const data = await apiGet<DashboardEnvelope>(page, '/analytics/dashboard/');

    const bars = page.getByRole('region', { name: 'Open work by section' });
    for (const t of data.open_work) {
      // A trade with nothing open has a bar of no width: present, named, not drawn.
      await expect(bars.getByRole('img', {
        name: `${t.label}: ${t.waiting} unassigned, ${t.with_technician} with a technician, ${t.on_hold} on hold`,
      })).toHaveCount(1);
    }

    // A row per section, not per campus.
    await expect(page.getByRole('table', { name: 'Sections' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Open work by campus' })).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Campuses' })).toHaveCount(0);

    const { count } = await apiGet<{ count: number }>(page, '/tickets/?waiting=1&page_size=1');
    if (role === 'hos') expect(count, 'the seed leaves the HOS something to assign').toBeGreaterThan(0);
    const badge = page.getByRole('link', { name: /^Tickets/ }).getByLabel(/ waiting for you$/);
    // With nothing waiting there is no badge at all.
    if (count) await expect(badge).toHaveText(String(count));
    else await expect(badge).toHaveCount(0);

    // A tab for each stage of the work, and none for what only a requester does.
    await page.getByRole('link', { name: /^Tickets/ }).click();
    await expect(jobRows(page).first()).toBeVisible();
    const tabs = await page.getByRole('tab').allInnerTexts();
    expect(tabs.map((t) => t.replace(/\s*\(\d+\)$/, ''))).toEqual(['All', 'Unassigned', 'In progress', 'On hold', 'Overdue', 'Escalated', 'Done']);
  });
}

for (const role of ['hos', 'hod'] as const) {
  test(`${role}: Reports reads their campus by section, with no campus picker`, async ({ page }) => {
    await login(page, USERS[role]);
    await page.getByRole('link', { name: 'Reports', exact: true }).click();
    await expect(page.locator('header h1')).toHaveText('Reports');
    const data = await apiGet<OverviewEnvelope>(page, '/analytics/overview/?days=90&bucket=week');

    const sections = page.getByRole('table', { name: 'By section' });
    await expect(sections.getByRole('row')).toHaveCount(data.trades.length + 1);
    for (const t of data.trades) {
      await expect(sections.getByRole('row', { name: new RegExp(`^${t.label}`) })).toContainText(String(t.total));
    }
    // Their scope is one campus: nothing to pick between.
    await expect(page.getByRole('combobox', { name: 'Campus' })).toHaveCount(0);
  });
}

test('the HOS watches a job someone else holds: no Update tab, but Reassign and the menu', async ({ page, request }) => {
  const hosAuth = await authHeaders(request, USERS.hos);
  const techAuth = await authHeaders(request, USERS.technician);
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  const technician = await (await request.get(`${API}/auth/me/`, { headers: techAuth })).json();
  expect((await assignJob(request, hosAuth, job, technician.id)).ok).toBeTruthy();

  await login(page, USERS.hos);
  await page.goto(`/hos/tickets?job=${job.id}`);
  const panel = page.getByRole('dialog');
  await expect(panel.getByText(job.ticket_no, { exact: true })).toBeVisible();
  // Starting, holding and resolving are the assignee's.
  await expect(panel.getByRole('tab')).toHaveText(['Activity', /^Comments/, /^Photos/]);
  await expect(panel.getByRole('button', { name: 'Start work' })).toHaveCount(0);
  await expect(panel.getByRole('radiogroup', { name: 'What to do' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Reassign' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'More actions' })).toBeVisible();
  await expect(panel.getByText('Technician', { exact: true })).toBeVisible();
});

test('an HOS who holds a job works it in the technician panel', async ({ page, request }) => {
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  const hosAuth = await authHeaders(request, USERS.hos);
  const me = await (await request.get(`${API}/auth/me/`, { headers: hosAuth })).json();
  const detail = await (await request.get(`${API}/tickets/${job.id}/`, { headers: hosAuth })).json();
  // Assignment only reaches technicians, so the job is served as the HOS's own.
  const held = { ...detail, status: 'assigned', assigned_to: { id: me.id, full_name: me.full_name } };
  await page.route(new RegExp(`/tickets/${job.id}/$`), (route) => route.fulfill({ json: held }));
  await login(page, USERS.hos);
  await page.goto(`/hos/tickets?job=${job.id}`);
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('tab')).toHaveText(['Update', 'Activity', /^Comments/, /^Photos/]);
  await expect(panel.getByRole('button', { name: 'Start work' })).toBeVisible();
  await expect(panel.getByText('Requester', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: /^(Re)?assign$/ })).toHaveCount(0);
});

test('the HOS assigns from the panel with a priority and a note, which the technician reads over the moves', async ({ page, request }) => {
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  await login(page, USERS.hos);
  await page.goto(`/hos/tickets?job=${job.id}`);
  const panel = page.getByRole('dialog').first();
  const step = panel.getByRole('list', { name: 'Progress' }).locator('[aria-current="step"]');

  const assign = async () => {
    await panel.getByRole('button', { name: 'Assign', exact: true }).click();
    const form = page.getByRole('dialog', { name: `Assign ${job.ticket_no}` });
    await form.getByRole('combobox', { name: 'Assign to' }).click();
    await page.getByRole('option', { name: /Esther Wairimu/ }).click();
    await form.getByRole('combobox', { name: 'Priority' }).click();
    await page.getByRole('option', { name: 'High', exact: true }).click();
    await form.getByRole('textbox', { name: 'Handover note' }).fill('Shut the riser valve first.');
    await form.getByRole('button', { name: 'Assign', exact: true }).click();
    // The panel itself moves on, not only the table behind it.
    await expect(step).toContainText('Assigned');
    await expect(panel.getByText('High', { exact: true })).toBeVisible();
  };

  await assign();
  const toast = page.getByText(`${job.ticket_no} assigned to Esther Wairimu.`);
  const said = (await toast.boundingBox())!;
  expect(said.x + said.width, 'the message leaves the panel clear').toBeLessThan((await panel.boundingBox())!.x);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(step).toContainText('Raised');
  await expect(panel.getByText('Unassigned').first()).toBeVisible();
  await assign();

  await login(page, USERS.technician);
  await page.goto(`/tech?job=${job.id}`);
  const update = page.getByRole('dialog').first().getByRole('tabpanel');
  await expect(update.getByText('Peter said when assigning it')).toBeVisible();
  await expect(update.getByText('Shut the riser valve first.')).toBeVisible();
});

test('an assignment the server never answers says so, and keeps what was filled in', async ({ page, request }) => {
  const [job] = (await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}`])).jobs;
  await page.route('**/tickets/bulk-assign/', (route) => route.abort());
  await login(page, USERS.hos);
  await page.goto(`/hos/tickets?job=${job.id}`);
  await page.getByRole('dialog').first().getByRole('button', { name: 'Assign', exact: true }).click();
  const form = page.getByRole('dialog', { name: `Assign ${job.ticket_no}` });
  await form.getByRole('combobox', { name: 'Assign to' }).click();
  await page.getByRole('option', { name: /Esther Wairimu/ }).click();
  await form.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByText('No answer from the server. Check the job before trying again.')).toBeVisible();
  await expect(form.getByRole('combobox', { name: 'Assign to' })).toContainText('Esther Wairimu');
});
