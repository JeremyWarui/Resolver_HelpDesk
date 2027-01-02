import { test, type Page } from '@playwright/test';
import { fillRow } from '../helpers';
import { matches, open, type Who } from './fixtures';

// The main screens against their pictures in docs/design/baselines, one test a screen. What a screen does is
// the functional specs' business; here is only how it looks.

const PHONE = { width: 390, height: 844 };

interface Screen {
  /** The picture's name. */
  name: string;
  who: Who | null;
  path: string;
  phone?: true;
  /** What to press or type before the picture is taken. */
  first?: (page: Page) => Promise<void>;
}

async function writeThreeProblems(page: Page) {
  await fillRow(page, 1, { building: 'Wamalwa', issue: 'Tap dripping', where: '12', description: 'Drips all night' });
  await fillRow(page, 2, { building: 'Administration Block', issue: 'Lighting fault', where: 'Office 12' });
  await fillRow(page, 3, { building: 'Lower Staff Estate', issue: 'Blocked', where: 'Caroline Wafula', description: 'House 7' });
}

const SCREENS: Screen[] = [
  // Signed out
  { name: 'sign-in', who: null, path: '/login' },

  // The requester
  { name: 'requester-dashboard', who: 'requester', path: '/user' },
  { name: 'requester-dashboard-phone', who: 'requester', path: '/user', phone: true },
  { name: 'requester-tickets', who: 'requester', path: '/user/tickets' },
  { name: 'requester-ticket', who: 'requester', path: '/user/tickets?job=104' },
  { name: 'new-ticket', who: 'requester', path: '/user/new', first: writeThreeProblems },
  { name: 'new-ticket-phone', who: 'requester', path: '/user/new', phone: true, first: writeThreeProblems },
  { name: 'notifications', who: 'requester', path: '/user/notifications' },

  // The technician
  { name: 'my-jobs', who: 'technician', path: '/tech' },
  { name: 'my-jobs-phone', who: 'technician', path: '/tech', phone: true },
  { name: 'technician-ticket', who: 'technician', path: '/tech?job=101' },
  { name: 'technician-ticket-phone', who: 'technician', path: '/tech?job=101', phone: true },

  // The HOS and the HOD
  { name: 'hos-dashboard', who: 'hos', path: '/hos' },
  { name: 'hos-tickets', who: 'hos', path: '/hos/tickets' },
  {
    name: 'assign-tickets', who: 'hos', path: '/hos/tickets?show=open',
    first: async (page) => { await page.getByRole('checkbox', { name: 'Select every row' }).click(); await page.getByRole('button', { name: /^Assign \d+ tickets$/ }).click(); },
  },
  { name: 'technicians', who: 'hos', path: '/hos/technicians' },
  { name: 'facilities', who: 'hos', path: '/hos/facilities' },

  // The manager
  { name: 'reports-overview', who: 'manager', path: '/director/reports' },
  { name: 'reports-buildings', who: 'manager', path: '/director/reports?tab=buildings' },
  { name: 'ratings', who: 'manager', path: '/director/feedback' },

  // The admin
  { name: 'admin-dashboard', who: 'admin', path: '/dashboard' },
  { name: 'users', who: 'admin', path: '/dashboard/users' },
  { name: 'user', who: 'admin', path: '/dashboard/users?open=14' },
  { name: 'catalogue', who: 'admin', path: '/dashboard/catalogue' },
  { name: 'sla-rules', who: 'admin', path: '/dashboard/sla-rules' },
];

for (const { name, who, path, phone, first } of SCREENS) {
  test(name, async ({ page }) => {
    if (phone) await page.setViewportSize(PHONE);
    await open(page, who, path);
    await first?.(page);
    await matches(page, name);
  });
}
