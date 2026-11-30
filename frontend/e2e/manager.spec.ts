import { test, expect, type Page } from '@playwright/test';
import { API, bearer, login, USERS, jobRows } from './helpers';

// The manager reads the whole organisation: the admin's sections, read-only,
// without the configuration screens. The ticket table lists every campus, and a
// job opens to read; nothing on it acts.

/** Every write sent to one ticket while the page is open. */
function ticketWrites(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (r.method() !== 'GET' && /\/api\/v1\/tickets\/\d+\//.test(path)) seen.push(`${r.method()} ${path}`);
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

test('the manager lists every campus’s tickets and reads one, with nothing to act with', async ({ page }) => {
  const writes = ticketWrites(page);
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
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('list', { name: 'Progress' })).toBeVisible();
  await expect(panel.getByRole('tab')).toHaveText(['Activity', /^Comments/, /^Photos/]);
  await expect(panel.getByText('Technician', { exact: true })).toBeVisible();
  // Read only: no Update tab, no Assign, no menu, no comment box.
  await expect(panel.getByRole('button', { name: /^(Re)?assign$|^More actions$|^Claim$|^Start work$/ })).toHaveCount(0);
  await panel.getByRole('tab', { name: /^Comments/ }).click();
  await expect(panel.getByPlaceholder('Add a comment…')).toHaveCount(0);
  await panel.getByRole('tab', { name: /^Photos/ }).click();
  expect(writes, 'reading a job writes nothing').toEqual([]);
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

