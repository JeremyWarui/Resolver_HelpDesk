import { test, expect, type Page } from '@playwright/test';
import { login, USERS, API, PLUMBING, apiGet, assignJob, authHeaders, raiseCard, uniqueSuffix } from './helpers';

// The HOS and the HOD share one dashboard and one Reports page, built from the
// manager's pieces. The server decides the scope: their campus, and open work
// and figures by trade.

interface Row { key: number; label: string }
interface Dashboard {
  open_by: string;
  open_work: (Row & { waiting: number; with_technician: number; on_hold: number })[];
}
interface Overview {
  trades: (Row & { total: number })[];
}

async function get<T>(page: Page, path: string): Promise<T> {
  return apiGet(page, `/analytics/${path}`);
}

for (const role of ['hos', 'hod'] as const) {
  test(`${role}: the dashboard cuts open work by trade, not by campus`, async ({ page }) => {
    await login(page, USERS[role]);
    await expect(page.locator('header h1')).toHaveText('Dashboard');
    const data = await get<Dashboard>(page, 'dashboard/');
    expect(data.open_by).toBe('trade');

    const bars = page.getByRole('region', { name: 'Open work by trade' });
    for (const t of data.open_work) {
      // A trade with nothing open has a bar of no width: present, named, not drawn.
      await expect(bars.getByRole('img', {
        name: `${t.label}: ${t.waiting} waiting, ${t.with_technician} with a technician, ${t.on_hold} on hold`,
      })).toHaveCount(1);
    }

    // A row per trade, not per campus.
    await expect(page.getByRole('table', { name: 'Trades' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Open work by campus' })).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Campuses' })).toHaveCount(0);
  });
}

for (const role of ['hos', 'hod'] as const) {
  test(`${role}: Reports reads their campus by section, with no campus picker`, async ({ page }) => {
    await login(page, USERS[role]);
    await page.getByRole('link', { name: 'Reports', exact: true }).click();
    await expect(page.locator('header h1')).toHaveText('Reports');
    const data = await get<Overview>(page, 'overview/?days=30&bucket=week');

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
