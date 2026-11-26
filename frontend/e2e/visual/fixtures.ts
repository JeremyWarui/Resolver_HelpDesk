import type { Page } from '@playwright/test';
import type { User } from '../../src/types';
import type { NotificationFeed } from '../../src/lib/api/notifications';

// The people and numbers the design kit draws, served in place of the API, so
// a page and its baseline show the same data.

const API = 'http://localhost:8001/api/v1';

export const ESTHER: User = {
  id: 7,
  username: 'esther.wairimu',
  first_name: 'Esther',
  last_name: 'Wairimu',
  full_name: 'Esther Wairimu',
  email: 'esther.wairimu@ksg.ac.ke',
  role: 'technician',
  primary_campus_id: 1,
  primary_campus_name: 'Nairobi',
  home_campus_id: 1,
  home_campus_name: 'Nairobi',
};

/** Two unread, as the sidebar badge in the kit shows. */
const NOTIFICATIONS: NotificationFeed = { results: [], unread_count: 2, has_more: false };

/** Signs `user` in from storage and answers every API call from the fixtures. */
export async function serveAs(page: Page, user: User) {
  await page.addInitScript((u) => {
    localStorage.setItem('authToken', 'visual-fixture');
    localStorage.setItem('currentUser', JSON.stringify(u));
  }, user);
  await page.route(`${API}/**`, (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/me/') return route.fulfill({ json: user });
    if (path === '/notifications/') return route.fulfill({ json: NOTIFICATIONS });
    return route.fulfill({ json: [] });
  });
}

/** Opens a route once the page and its fonts have settled. */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
}
