import { test, expect, type Page } from '@playwright/test';
import { login, USERS } from './helpers';

// Every admin sidebar item must change both the URL and the rendered page,
// My Requests included: it is a section with its own address, in the rail's
// lower group.

const SIDEBAR_ITEMS: Array<{ label: string; path: string; title: string }> = [
  { label: 'Tickets', path: '/dashboard/tickets', title: 'Tickets' },
  { label: 'Reports', path: '/dashboard/reports', title: 'Reports' },
  { label: 'Technicians', path: '/dashboard/technicians', title: 'Technicians' },
  { label: 'Facilities', path: '/dashboard/facilities', title: 'Facilities' },
  { label: 'Campuses', path: '/dashboard/campuses', title: 'Campuses' },
  { label: 'Service Catalogue', path: '/dashboard/catalogue', title: 'Service Catalogue' },
  { label: 'Users', path: '/dashboard/users', title: 'Users' },
  { label: 'SLA Rules', path: '/dashboard/sla-rules', title: 'SLA Rules' },
  { label: 'Dashboard', path: '/dashboard', title: 'Dashboard' },
];

const headerTitle = (page: Page) => page.locator('header h1');

test('admin sidebar navigates to every section', async ({ page }) => {
  await login(page, USERS.admin);
  await expect(headerTitle(page)).toHaveText('Dashboard');

  for (const { label, path, title } of SIDEBAR_ITEMS) {
    await page.getByRole('link', { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path.replace(/\//g, '\\/')}$`));
    await expect(headerTitle(page)).toHaveText(title);
  }
});

test('My Requests is a section of its own, lit while open, and any sidebar item leaves it', async ({ page }) => {
  await login(page, USERS.admin);
  await expect(headerTitle(page)).toHaveText('Dashboard');

  const myRequests = page.getByRole('link', { name: 'My Requests' });
  await myRequests.click();
  await expect(page).toHaveURL(/\/dashboard\/my-requests$/);
  await expect(headerTitle(page)).toHaveText('My Requests');
  await expect(myRequests).toHaveAttribute('aria-current', 'page');

  await page.getByRole('link', { name: 'Tickets', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/tickets$/);
  await expect(headerTitle(page)).toHaveText('Tickets');
  await expect(myRequests).not.toHaveAttribute('aria-current', 'page');

  // The address opens it directly, as a bookmark would.
  await page.goto('/dashboard/my-requests');
  await expect(headerTitle(page)).toHaveText('My Requests');
});

test('a menu page’s code is fetched ahead, and the top bar runs while the page loads', async ({ page }) => {
  const code: string[] = [];
  page.on('request', (r) => { if (r.resourceType() === 'script') code.push(r.url()); });
  await login(page, USERS.admin);
  await expect.poll(() => code.some((url) => url.includes('SLARulesPage')), { timeout: 15_000 }).toBe(true);
  const fetched = code.length;

  // The page's first data is slow to come, as on a cold server.
  await page.route('**/api/v1/escalations/', async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  const bar = page.getByRole('progressbar', { name: 'Loading the page' });
  await page.getByRole('link', { name: 'SLA Rules', exact: true }).click();

  await expect(headerTitle(page)).toHaveText('SLA Rules');
  await expect(bar).toBeVisible();
  await expect(page.getByLabel('Escalation check', { exact: true }).getByText('Every', { exact: false })).toBeVisible();
  await expect(bar).toBeHidden();
  expect(code.slice(fetched).filter((url) => url.includes('SLARulesPage')), 'the page’s code came ahead of the click').toEqual([]);
});
