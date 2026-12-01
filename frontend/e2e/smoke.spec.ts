import { test, expect, type Page } from '@playwright/test';
import { login, settled, USERS } from './helpers';

// Every page, visited, watching the network. `tsc` is green for a request to a
// route that does not exist, an empty chart and a column of em dashes; a 4xx or
// 5xx on the wire is not.

function watch(page: Page) {
  const failures: string[] = [];
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().includes('/api/v1/')) {
      failures.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
    }
  });
  page.on('pageerror', (e) => failures.push(`pageerror: ${e.message}`));
  // The fonts are served from the app itself; nothing goes to a third party for them.
  page.on('request', (r) => {
    const host = new URL(r.url()).hostname;
    if (host.endsWith('googleapis.com') || host.endsWith('gstatic.com')) failures.push(`third-party font: ${r.url()}`);
  });
  return failures;
}

const PAGES: Record<string, string[]> = {
  admin: [
    '/dashboard',
    '/dashboard/tickets',
    '/dashboard/reports',
    '/dashboard/technicians',
    '/dashboard/facilities',
    '/dashboard/campuses',
    '/dashboard/catalogue',
    '/dashboard/users',
    '/dashboard/sla-rules',
  ],
  hos: [
    '/hos',
    '/hos/tickets',
    '/hos/technicians',
    '/hos/facilities',
    '/hos/reports',
    '/hos/feedback',
  ],
  // Read-only across every campus: the ticket table lists, no ticket opens.
  manager: ['/director', '/director/tickets', '/director/reports', '/director/technicians', '/director/facilities', '/director/campuses', '/director/feedback'],
  technician: ['/tech', '/tech/section', '/tech/reports', '/tech/feedback'],
  requester: ['/user', '/user/tickets'],
};

for (const [role, paths] of Object.entries(PAGES)) {
  test(`${role}: every page loads with no failed request`, async ({ page }) => {
    const failures = watch(page);
    await login(page, USERS[role as keyof typeof USERS]);

    for (const path of paths) {
      await page.goto(path);
      // Every request the page makes has answered before the next page.
      await settled(page);
    }

    expect(failures, `${role} hit failing requests`).toEqual([]);
  });
}
