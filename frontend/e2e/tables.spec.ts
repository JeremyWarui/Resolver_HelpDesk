import { test, expect } from '@playwright/test';
import { apiGet, jobCell, jobRows, login, loginAsAdmin, USERS } from './helpers';

// Two things `tsc` and `npm run build` are both happy with, because neither is
// a type error: a list that silently stops short, and a string built from the
// wrong fields.

// The register must hold every facility, not the server's first page of 20.
// A register that quietly stops short is worse than no register: the buildings
// it omits look like buildings that do not exist.
test('the register holds every facility, not just the first server page', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto('/dashboard/facilities');

  const all = page.getByRole('button', { name: /All facilities/ });
  await expect(all).toBeVisible({ timeout: 20_000 });

  // The rail states the count it believes it has; the rows are what it drew.
  // Asserting both catches a count that outruns the list.
  const railText = await all.innerText();
  const claimed = Number(railText.match(/(\d+) facilit/)?.[1]);
  expect(claimed, 'the rail must state a count').toBeGreaterThan(20);

  const rows = page.getByRole('listitem');
  await expect(async () => {
    expect(await rows.count()).toBe(claimed);
  }).toPass({ timeout: 20_000 });

  // Picking a campus narrows to that campus and nothing else.
  const campus = page.getByRole('button', { name: /Nairobi/ }).first();
  const campusCount = Number((await campus.innerText()).match(/(\d+) facilit/)?.[1]);
  await campus.click();
  await expect(async () => {
    expect(await rows.count()).toBe(campusCount);
  }).toPass({ timeout: 20_000 });
  expect(campusCount).toBeLessThan(claimed);
});

// The search must match what the Title column renders (`service_item.name`),
// or a service name plainly visible in the table matches no row. The term is read off a visible row so this does not depend on which
// items the seed dealt out.
test('searching a service name shown in the table finds its row', async ({ page }) => {
  await login(page, USERS.technician);
  await page.goto('/tech/assigned');

  const firstRow = jobRows(page).first();
  await expect(firstRow).toBeVisible({ timeout: 20_000 });

  // Issue is the second cell; the first is the job number.
  const serviceName = (await firstRow.getByRole('cell').nth(1).innerText()).trim();
  expect(serviceName.length, 'need a service name to search for').toBeGreaterThan(0);

  await page.goto(`/tech/assigned?search=${encodeURIComponent(serviceName)}`);
  const matches = jobRows(page);
  await expect(matches.first()).toBeVisible({ timeout: 20_000 });
  await expect(matches.first().getByRole('cell').nth(1)).toHaveText(serviceName);
});

// A rail that re-cuts the rows instead of filtering them is invisible to `tsc`
// and to any test that only counts rows: both views render, both look plausible,
// and the reader has to relearn the card on every tab. Comparing one row's text
// across the two views is what catches it.
test('the rail filters the list, it never restructures the card', async ({ page }) => {
  await loginAsAdmin(page);

  await page.goto('/dashboard/facilities');
  await expect(page.getByRole('listitem').first()).toBeVisible({ timeout: 20_000 });
  const row = (name: string) =>
    page.getByRole('listitem').filter({ hasText: name }).first().innerText();

  const facilityAtAll = (await row('Standby Generator')).trim();
  await page.getByRole('button', { name: /Baringo/ }).first().click();
  await expect(page.getByRole('listitem').first()).toBeVisible();
  expect((await row('Standby Generator')).trim()).toBe(facilityAtAll);

  // The same rule on the Technicians page. Daniel works three
  // trades at Embu; filtered to Embu, his row still reads as it does under All.
  await page.goto('/dashboard/technicians');
  // The open-jobs badge arrives with its own request; read the row once it has.
  const daniel = page.getByRole('listitem').filter({ hasText: 'Daniel Kiptoo' }).first();
  await expect(daniel).toContainText(/\d+ open/, { timeout: 20_000 });
  const techAtAll = (await row('Daniel Kiptoo')).trim();
  await page.getByRole('button', { name: /^Embu/ }).first().click();
  await expect(page.getByRole('listitem').first()).toBeVisible();
  expect((await row('Daniel Kiptoo')).trim()).toBe(techAtAll);
});

// The tickets table is paged by the server. Sorting or searching only the rows
// the browser holds would hide every ticket past page 1, so both go to the API.
test('search and sort on the tickets table reach past the first page', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto('/dashboard/tickets');
  const rows = jobRows(page);
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });

  // The oldest ticket, which the default newest-first order puts on a late page.
  const oldest = (await apiGet(page, '/tickets/?ordering=created_at&page_size=1')).results[0].ticket_no;
  const lowest = (await apiGet(page, '/tickets/?ordering=ticket_no&page_size=1')).results[0].ticket_no;

  // From page 2, a search lands on page 1 of its own results.
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText(/^Page 2 of/)).toBeVisible();

  const box = page.getByRole('search').getByRole('searchbox', { name: 'Search' });
  await box.fill(oldest);
  await box.press('Enter');
  await expect(rows).toHaveCount(1, { timeout: 20_000 });
  await expect(jobCell(rows.first())).toHaveText(oldest);
  // One page of results has no pager.
  await expect(page.getByText(/^Page \d+ of/)).toHaveCount(0);

  await page.getByRole('button', { name: `Clear the search for ${oldest}` }).click();
  await expect(async () => expect(await rows.count()).toBeGreaterThan(1)).toPass({ timeout: 20_000 });

  // Grouped by job card, the order within the page still comes from the server.
  await page.getByRole('button', { name: /^Group:/ }).click();
  await page.getByRole('menuitemradio', { name: 'None' }).click();
  await page.getByRole('columnheader', { name: 'Job' }).getByRole('button').click();
  await expect(jobCell(rows.first())).toHaveText(lowest, { timeout: 20_000 });
});

// The top bar's box searches the role's ticket table on the server: Ctrl K
// reaches it from any page, and Enter opens the table with the search applied.
test('the top bar search opens the ticket table already searched, from any page', async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto('/dashboard/facilities');
  const ticketNo = (await apiGet(page, '/tickets/?ordering=created_at&page_size=1')).results[0].ticket_no;

  const box = page.getByRole('search').getByRole('searchbox', { name: 'Search' });
  await expect(box).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(box).toBeFocused();
  await box.fill(ticketNo);
  await box.press('Enter');

  await expect(page).toHaveURL((url) => url.pathname === '/dashboard/tickets' && url.searchParams.get('search') === ticketNo);
  await expect(page.locator('header h1')).toHaveText('Tickets');
  const rows = jobRows(page);
  await expect(rows).toHaveCount(1, { timeout: 20_000 });
  await expect(jobCell(rows.first())).toHaveText(ticketNo);
  await expect(page.getByRole('button', { name: `Clear the search for ${ticketNo}` })).toBeVisible();

  // A search for nothing that exists finds nothing, rather than everything.
  await box.fill('NO-SUCH-TICKET-000');
  await box.press('Enter');
  await expect(page.getByText('No jobs match')).toBeVisible({ timeout: 20_000 });
  await expect(rows).toHaveCount(0);
});
