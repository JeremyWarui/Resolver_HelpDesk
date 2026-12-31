import { test, expect, type Locator, type Page } from '@playwright/test';
import { assignedCard, login, raiseTicket, resolvedCard, settled, uniqueSuffix, USERS, PLUMBING, apiGet, jobRows } from './helpers';

// On a phone the menu opens what each role acts on out and about, and no page
// is wider than the screen. The registers a requester or technician reads at a
// desk stay off it; the desk roles keep every section, with a notice.

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

/** On the desktop rail but not the phone menu. */
const DESKTOP_ONLY: Record<string, string[]> = {
  requester: ['My Tickets'],
  technician: ['Section Tickets'],
};

/** Each role's phone menu, in order. New Ticket opens the request sheet, not a page. */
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
const TITLE: Record<string, string | RegExp> = { 'manager:Ratings': 'Ratings by section', 'admin:Ratings': 'Ratings by section', 'requester:Dashboard': /^Hello, / };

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

    for (const label of menu.filter((n) => n !== 'New Ticket')) {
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

test('a page keeps its own buttons on a phone, where the top bar carries its title', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/users');
  const add = page.getByRole('button', { name: 'Add user' });
  await expect(add).toBeInViewport();
  await add.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('a requester raises a ticket on a phone, and the request sheet fits the screen', async ({ page }) => {
  await login(page, USERS.requester);
  await raiseTicket(page, {
    ...PLUMBING,
    description: 'E2E phone — basin tap loose',
    where: 'Ground floor washroom',
    beforeReview: async (sheet) => {
      const box = await sheet.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    },
  });
});

test('My Jobs fits a phone screen on every chip', async ({ page }) => {
  await login(page, USERS.technician);
  const chips = page.getByRole('group', { name: 'Show' }).getByRole('button');
  await expect(chips).toHaveCount(5);
  for (const chip of await chips.all()) {
    await chip.click();
    await settled(page);
    expect(await overflow(page), `${await chip.innerText()} is wider than the phone`).toBeLessThanOrEqual(0);
    // Every job carries its whole number, on a card or alone.
    for (const job of await page.getByRole('listitem').all()) await expect(job).toContainText(/(JC|TKT)-[A-Z]{3}-\d{5}/);
  }
});

test('a technician opens a ticket on a phone and its actions fit the screen', async ({ page }) => {
  await login(page, USERS.technician);
  // My Jobs is a list on a phone; Section Tickets keeps its rows, and always has some to open.
  await page.goto('/tech/section');
  const row = jobRows(page).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.click();

  const detail = page.getByRole('dialog').first();
  await expect(detail.getByRole('tab', { name: 'Activity' })).toBeVisible();
  const box = await detail.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

const NOTICE = 'laid out for a computer';

async function signIn(page: Page, role: keyof typeof USERS) {
  await login(page, USERS[role]);
  await expect(page.locator('header h1')).toBeAttached();
}

for (const role of ['hos', 'hod', 'manager', 'admin'] as const) {
  test(`${role}: a phone shows the made-for-a-computer note`, async ({ page }) => {
    await signIn(page, role);
    await expect(page.getByRole('note').filter({ hasText: NOTICE })).toBeVisible();
  });
}

test('the job panel keeps the whole place and its buttons on a phone when the next job is on another card', async ({ page, request }) => {
  const room = `Second floor washroom ${uniqueSuffix()}`;
  const [job] = (await assignedCard(request, [room], { start: true })).jobs;
  await assignedCard(request, [room]);

  await login(page, USERS.technician);
  await page.goto(`/tech?job=${job.id}`);
  const panel = page.getByRole('dialog').first();
  const next = panel.getByRole('button', { name: /^Resolve & next/ });
  await expect(next).toBeVisible();
  const box = (await next.boundingBox())!;
  expect(box.x + box.width, 'the button ends inside the screen').toBeLessThanOrEqual(390);
  const where = panel.getByRole('definition').first();
  await expect(where).toContainText(room);
  expect(await where.evaluate((el) => el.scrollWidth - el.clientWidth), 'the place wraps, never cut').toBeLessThanOrEqual(0);
});

test('Enter opens a job from its row on a phone, never from its tick box', async ({ page, request }) => {
  const [job] = (await assignedCard(request, [`Room ${uniqueSuffix()}`])).jobs;
  await login(page, USERS.technician);
  await page.goto(`/tech?search=${encodeURIComponent(job.ticket_no)}`);
  const tick = page.getByRole('checkbox', { name: `Select ${job.ticket_no}` });
  await tick.press('Enter');
  await expect(page).not.toHaveURL(/job=/);

  await page.getByRole('listitem').filter({ has: tick }).last().press('Enter');
  await expect(page).toHaveURL((url) => url.searchParams.get('job') === String(job.id));
});

test('the signed-out pages fit the screen', async ({ page }) => {
  for (const path of ['/login', '/forgot-password']) {
    await page.goto(path);
    await expect(page.getByLabel('Email')).toBeVisible();
    expect(await overflow(page), path).toBeLessThanOrEqual(0);
    const box = (await page.getByLabel('Email').boundingBox())!;
    expect(box.x + box.width, path).toBeLessThan(390);
  }
});

test('the note stays dismissed for that account only', async ({ page }) => {
  await signIn(page, 'hos');
  const notice = page.getByRole('note').filter({ hasText: NOTICE });
  await notice.getByRole('button', { name: 'Dismiss' }).click();
  await expect(notice).toBeHidden();
  await page.reload();
  await expect(page.locator('header h1')).toBeAttached();
  await expect(notice).toHaveCount(0);

  // Someone else signing in on the same phone still sees it.
  await page.evaluate(() => localStorage.removeItem('authToken'));
  await signIn(page, 'manager');
  await expect(notice).toBeVisible();
});

test('the note leaves My Requests alone, and a technician or requester never sees it', async ({ page }) => {
  await signIn(page, 'hos');
  await (await openMenu(page)).getByRole('link', { name: 'My Requests' }).click();
  await expect(page.locator('header h1')).toHaveText('My Requests');
  await expect(page.getByText(NOTICE)).toHaveCount(0);

  for (const who of ['technician', 'requester'] as const) {
    await page.evaluate(() => localStorage.clear());
    await signIn(page, who);
    await expect(page.getByText(NOTICE)).toHaveCount(0);
  }
});

test('a kind of work picked on the home page is in sight in the form, and every name is whole', async ({ page }) => {
  await signIn(page, 'requester');
  const tiles = page.getByRole('region', { name: 'Report a fault: pick the kind of work' }).getByRole('button');
  await expect(tiles.first()).toBeVisible();
  expect(await tiles.locator('.truncate').evaluateAll((names) => names.filter((n) => n.scrollWidth > n.clientWidth).map((n) => n.textContent))).toEqual([]);

  // The last tile's chip starts out of sight at the end of the row.
  const last = await tiles.last().innerText();
  await tiles.last().click();
  const chosen = page.getByRole('dialog', { name: 'New Ticket' }).getByRole('button', { name: new RegExp(`^${last}`), pressed: true });
  await expect(chosen).toBeInViewport({ ratio: 0.99 });
});

test('a long place never pushes a request or its card off the screen', async ({ page, request }) => {
  const place = `Second floor, past the conference hall, the third washroom on the left ${uniqueSuffix()}`;
  const [job] = (await resolvedCard(request, [place])).jobs;
  await signIn(page, 'requester');
  const inside = async (what: Locator) => {
    await expect(what).toBeVisible();
    const box = (await what.boundingBox())!;
    // Between the page's margins, so neither edge is cut.
    expect(box.x).toBeGreaterThanOrEqual(20);
    expect(box.x + box.width).toBeLessThanOrEqual(370);
  };

  const section = page.getByRole('region', { name: 'Your requests' });
  // Requests waiting only for a rating come after the live ones.
  const row = section.getByRole('group', { name: job.ticket_no.split('/')[0] });
  const more = section.getByRole('button', { name: /^Show \d+ more/ });
  await expect(section.getByRole('group').first()).toBeVisible();
  while (await more.count()) await more.click();
  await inside(row.getByRole('button', { name: 'Rate this fix' }));
  await inside(row.getByText('Resolved'));

  await row.getByText(PLUMBING.item).click();
  await expect(page).toHaveURL(/\/cards\//);
  await inside(page.getByRole('button', { name: 'Rate this fix' }));
  const onCard = page.getByRole('table', { name: `${PLUMBING.trade} jobs` }).getByRole('row');
  await inside(onCard.getByText(PLUMBING.item));
  await inside(onCard.getByText(place));
  await inside(onCard.getByRole('radiogroup'));
});

test('a message leaves the open job’s buttons clear', async ({ page, request }) => {
  const [job] = (await assignedCard(request, [`Room ${uniqueSuffix()}`])).jobs;
  await signIn(page, 'technician');
  await page.goto(`/tech/jobs/${job.id}`);
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: 'Start work' }).click();
  const message = page.locator('[data-sonner-toast]');
  await expect(message).toBeVisible();
  const close = (await panel.getByRole('button', { name: 'Close', exact: true }).boundingBox())!;
  await expect.poll(async () => (await message.boundingBox())!.y).toBeGreaterThanOrEqual(close.y + close.height);
});

test('a requester pages through every request in flight on the dashboard', async ({ page }) => {
  await signIn(page, 'requester');
  // A request is a job card, or a ticket raised alone, with a job live or waiting for a rating.
  const rows = [
    ...(await apiGet(page, `/tickets/?mine=1&status=active&page_size=100`)).results,
    ...(await apiGet(page, `/tickets/?mine=1&status=resolved&page_size=50`)).results,
  ] as { ticket_no: string; job_card_no: string | null }[];
  const total = new Set(rows.map((t) => t.job_card_no ?? t.ticket_no)).size;

  const section = page.getByRole('region', { name: 'Your requests' });
  const requests = section.getByRole('group', { name: /(JC|TKT)-/ });
  const more = section.getByRole('button', { name: /^Show \d+ more/ });
  // My Tickets is a table, kept for a computer.
  await expect(section.getByRole('button', { name: 'My Tickets' })).toBeHidden();

  if (total === 0) {
    await expect(section.getByText('No requests in flight')).toBeVisible();
    return;
  }
  await expect(requests).toHaveCount(Math.min(total, 5));
  while (await more.count()) await more.click();
  await expect(requests).toHaveCount(total);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test('a desk role sees no phone note', async ({ page }) => {
    await signIn(page, 'hos');
    await expect(page.locator('aside')).toBeVisible();
    await expect(page.getByText(NOTICE)).toBeHidden();
  });
});
