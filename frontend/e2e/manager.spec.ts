import { test, expect, type Page } from '@playwright/test';
import { API, bearer, login, USERS, jobRows } from './helpers';

// The manager reads the whole organisation: the admin's sections, read-only,
// without the configuration screens. The ticket table lists every campus;
// no ticket opens.

function ticketDetailRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (/\/api\/v1\/tickets\/\d+\//.test(path)) seen.push(`${r.method()} ${path}`);
  });
  return seen;
}

test('the manager has the admin sections bar the configuration ones', async ({ page }) => {
  await login(page, USERS.manager);
  const nav = page.getByRole('navigation', { name: 'Sections' });

  await expect(nav.getByRole('link')).toHaveText([
    'Dashboard', 'Tickets', 'Reports', 'Technicians', 'Facilities', 'Campuses', 'Feedback',
    // An unread count rides after the label.
    /^Notifications/,
  ]);
});

test('the manager lists every campus’s tickets but cannot open one', async ({ page }) => {
  const opened = ticketDetailRequests(page);
  await login(page, USERS.manager);
  await page.getByRole('link', { name: 'Tickets', exact: true }).click();

  const rows = jobRows(page);
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });

  // The list the table reads holds tickets from every campus. Asked per campus,
  // because the first page is newest-first and other specs keep adding Nairobi
  // tickets to it.
  const token = await bearer(page);
  const headers = { Authorization: `Bearer ${token}` };
  const campusList = await (await page.request.get(`${API}/campuses/`, { headers })).json();
  const campuses: { id: number; code: string }[] = campusList.results ?? campusList;
  expect(campuses.length).toBe(5);
  for (const campus of campuses) {
    const res = await page.request.get(`${API}/tickets/?campus=${campus.id}&page_size=1`, { headers });
    expect((await res.json()).count, `the manager lists ${campus.code} tickets`).toBeGreaterThan(0);
  }

  await rows.first().click();
  await page.waitForTimeout(1000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(opened, 'no ticket was fetched').toEqual([]);
});

test('the manager reads campuses without the controls to change them', async ({ page }) => {
  await login(page, USERS.manager);
  await page.getByRole('link', { name: 'Campuses', exact: true }).click();

  const rows = page.getByRole('table', { name: 'Campuses' }).locator('[role="row"]').filter({ has: page.getByRole('cell') });
  await expect(rows).toHaveCount(5, { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Add campus' })).toHaveCount(0);
  // A row opens nothing for a reader.
  await rows.first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the server refuses the manager a ticket that is not their own', async ({ page }) => {
  await login(page, USERS.manager);
  const token = await bearer(page);
  const headers = { Authorization: `Bearer ${token}` };

  const list = await page.request.get(`${API}/tickets/`, { headers });
  expect(list.status()).toBe(200);
  const first = (await list.json()).results[0];
  expect(first, 'the list is not empty').toBeTruthy();

  const detail = await page.request.get(`${API}/tickets/${first.id}/`, {
    headers,
  });
  expect(detail.status()).toBe(403);
});
