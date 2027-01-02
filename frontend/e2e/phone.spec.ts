import { test, expect, type Page } from '@playwright/test';
import { login, raiseTicket, settled, USERS, PLUMBING } from './helpers';

// On a phone the menu opens what each role acts on out and about, and no page
// is wider than the screen. The registers a requester or technician reads at a
// desk stay off it; the desk roles keep every section.

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

/** On the desktop rail but not the phone menu. */
const DESKTOP_ONLY: Record<string, string[]> = {
  requester: ['My Tickets'],
  technician: ['Section Tickets'],
};

/** Each role's phone menu, in order. */
const MENU: Record<string, string[]> = {
  requester: ['Dashboard', 'New Ticket', 'Notifications'],
  technician: ['My Jobs', 'My Reports', 'My Feedback', 'Notifications'],
  hos: ['Dashboard', 'Tickets', 'Technicians', 'Facilities', 'Reports', 'Ratings', 'Notifications'],
  hod: ['Dashboard', 'Tickets', 'Technicians', 'Facilities', 'Reports', 'Ratings', 'Notifications'],
  manager: ['Dashboard', 'Tickets', 'Reports', 'Technicians', 'Facilities', 'Campuses', 'Ratings', 'Notifications'],
  admin: ['Dashboard', 'Tickets', 'Reports', 'Technicians', 'Facilities', 'Campuses', 'Ratings', 'Service Catalogue', 'Users', 'SLA Rules', 'System Feedback', 'Notifications'],
};

/** How far the page is wider than the screen, in CSS pixels. */
async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

async function openMenu(page: Page) {
  await page.getByRole('button', { name: 'Open menu' }).click();
  return page.getByRole('dialog', { name: 'Menu' });
}

/** A page titled other than its menu item; `role:label` first, then the label alone. */
const TITLE: Record<string, string | RegExp> = { 'requester:Dashboard': /^Hello, / };

for (const [role, menu] of Object.entries(MENU)) {
  test(`${role}: every section is reachable from the phone menu and fits the screen`, async ({ page }) => {
    await login(page, USERS[role as keyof typeof USERS]);

    // The desktop rail is hidden on a phone; the menu button replaces it.
    await expect(page.locator('aside')).toBeHidden();

    const menuLinks = (await openMenu(page)).getByRole('navigation', { name: 'Sections' }).getByRole('link');
    const names = (await menuLinks.allInnerTexts()).map((t) => t.replace(/\s*\d+\+?$/, '').trim());
    expect(names, `${role}'s phone menu`).toEqual(menu);
    for (const absent of DESKTOP_ONLY[role] ?? []) expect(names).not.toContain(absent);
    await page.keyboard.press('Escape');

    for (const label of menu) {
      const drawer = await openMenu(page);
      // A counted queue's name carries its badge after the label.
      await drawer.getByRole('link', { name: new RegExp(`^${label}`) }).click();
      await expect(drawer).toBeHidden();
      await expect(page.locator('header h1')).toHaveText(TITLE[`${role}:${label}`] ?? TITLE[label] ?? label);
      await settled(page);
      expect(await overflow(page), `${role} › ${label} is wider than the phone`).toBeLessThanOrEqual(0);
    }
  });
}

test('a requester raises a ticket on a phone, and the form fits the screen', async ({ page }) => {
  await login(page, USERS.requester);
  await raiseTicket(page, {
    ...PLUMBING,
    description: 'E2E phone — basin tap loose',
    where: 'Ground floor washroom',
    beforeSend: async () => expect(await overflow(page)).toBeLessThanOrEqual(0),
  });
  // The phone's menu has no My Tickets, so Done goes home, where the request is followed.
  await expect(page).toHaveURL(/\/user$/);
});
