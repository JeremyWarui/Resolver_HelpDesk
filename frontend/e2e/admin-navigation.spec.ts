import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin } from './helpers';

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
  await loginAsAdmin(page);
  await expect(headerTitle(page)).toHaveText('Dashboard');

  for (const { label, path, title } of SIDEBAR_ITEMS) {
    await page.getByRole('link', { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path.replace(/\//g, '\\/')}$`));
    await expect(headerTitle(page)).toHaveText(title);
  }
});

test('My Requests is a section of its own, lit while open, and any sidebar item leaves it', async ({ page }) => {
  await loginAsAdmin(page);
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
