import { test, expect, type Page } from '@playwright/test';
import { apiGet, login, PLUMBING, USERS } from './helpers';

// The requester's dashboard (U1) is what needs them now: report by kind of
// work, follow each request by job card, rate what was fixed. The full list,
// a table, stays on My Tickets.

const tiles = (page: Page) => page.getByRole('region', { name: 'Report a fault: pick the kind of work' });

/** The issues the sheet offers for a kind of work already on it. */
async function issuesOffered(page: Page, trade: string): Promise<string[]> {
  const section = page.getByRole('dialog', { name: 'New Ticket' }).getByRole('region', { name: trade });
  await expect(section).toBeVisible();
  await section.getByRole('button', { name: 'Issue for row 1', exact: true }).click();
  const options = page.getByRole('option');
  await expect(options.first()).toBeVisible();
  // An option reads "Problem · Item"; the problem is what a job is raised on.
  const names = (await options.allInnerTexts()).map((t) => t.split(' · ')[0].trim());
  await page.keyboard.press('Escape');
  return names;
}

test('the dashboard reports by kind of work, follows requests by job card, and leaves the table to My Tickets', async ({ page }) => {
  await login(page, USERS.requester);
  await expect(page.locator('header h1')).toHaveText(/^Hello, /);
  await expect(tiles(page).getByRole('button', { name: PLUMBING.trade, exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('main [role="table"]')).toHaveCount(0);

  // Each request is a job card, or a ticket raised alone, with how far it has got; one opens.
  const requests = page.getByRole('region', { name: 'Your requests' }).getByRole('group', { name: /(JC|TKT)-/ });
  if (await requests.count()) {
    await expect(requests.first()).toContainText(/\d+ of \d+ done/);
    const no = (await requests.first().getAttribute('aria-label'))!.split(', ').at(-1)!;
    // It opens with what is broken, before any number.
    const { results } = await apiGet<{ results: { service_item: string }[] }>(page, `/tickets/?mine=1&search=${no}`);
    const said = await requests.first().innerText();
    expect(results.some((t) => said.startsWith(t.service_item)), said).toBe(true);
    await requests.first().getByRole('button').first().press('Enter');
    if (no.startsWith('JC-')) await expect(page.locator('header h1')).toHaveText(no);
    else await expect(page.getByRole('dialog').getByText(no).first()).toBeVisible();
    await page.goBack();
  }

  // A fix waiting for a rating is rated in its row: five stars, none chosen. Nothing is pressed; a press opens the rating.
  const rate = page.getByRole('region', { name: 'Rate your fixes' });
  const stars = rate.getByRole('radiogroup').first();
  await expect(stars.or(rate.getByText(/Nothing to rate/))).toBeVisible({ timeout: 20_000 });
  if (await stars.count()) {
    await expect(stars.getByRole('radio')).toHaveCount(5);
    await expect(stars.getByRole('radio', { checked: true })).toHaveCount(0);
  }

  await page.getByRole('button', { name: 'My Tickets' }).click();
  await expect(page.locator('header h1')).toHaveText('My Tickets');
  await expect(page.getByRole('table', { name: 'Tickets' })).toBeVisible();
  // The requester wrote the description; their own table leaves it out.
  await expect(page.getByRole('columnheader', { name: 'Description' })).toHaveCount(0);
});

test('the rating stars answer the arrow keys', async ({ page }) => {
  await login(page, USERS.requester);
  const rate = page.getByRole('region', { name: 'Rate your fixes' });
  await expect(rate.getByRole('radiogroup').first().or(rate.getByText(/Nothing to rate/))).toBeVisible({ timeout: 20_000 });
  const stars = rate.getByRole('radiogroup').first();
  test.skip(!(await stars.count()), 'the requester has nothing waiting for a rating');

  await stars.getByRole('radio', { name: '1 star' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(stars.getByRole('radio', { name: '5 stars' })).toHaveAttribute('aria-checked', 'true');
  await expect(stars.getByRole('radio', { name: '5 stars' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(stars.getByRole('radio', { name: '4 stars' })).toHaveAttribute('aria-checked', 'true');
});

test('a rating needs its stars before it sends, and Cancel sends nothing', async ({ page }) => {
  await login(page, USERS.requester);
  // A fix waiting for a rating, on its card's page, where its resolved jobs are rated together.
  const fix = page.getByRole('region', { name: 'Rate your fixes' }).getByText(/^JC-[A-Z]+-\d+\/\d+$/).first();
  await expect(fix).toBeVisible({ timeout: 20_000 });
  const cardNo = (await fix.innerText()).split('/')[0];
  await page.goto(`/user/cards/${cardNo}`);
  const rateButton = page.getByRole('button', { name: /^Rate (this fix|\d+ fixes)$/ }).first();

  let sent = 0;
  page.on('request', (r) => { if (r.url().includes('/feedback/') && r.method() === 'POST') sent += 1; });
  await rateButton.click();
  const form = page.getByRole('dialog', { name: /^Rate / });
  const send = form.getByRole('button', { name: 'Rate and close' });
  await expect(form.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(send).toBeDisabled();
  await form.getByLabel('Comment (optional)').fill('Not sure yet');
  await expect(send).toBeDisabled();
  await form.getByRole('radio', { name: '3 stars' }).click();
  await expect(send).toBeEnabled();

  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toBeHidden();
  expect(sent).toBe(0);
});

// A tile opens the sheet with its kind of work on it. Opening a second tile must
// resolve that trade too: the sheet reads the cached catalogue, and code that
// waited for the cached array to change would only ever fire once.
test('each kind-of-work tile opens the sheet on its own trade, the second as well as the first', async ({ page }) => {
  await login(page, USERS.requester);
  await tiles(page).getByRole('button', { name: PLUMBING.trade, exact: true }).click();
  expect(await issuesOffered(page, PLUMBING.trade)).toContain(PLUMBING.item);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  await tiles(page).getByRole('button', { name: 'Carpentry', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'New Ticket' });
  await expect(sheet.getByRole('region', { name: 'Carpentry' })).toBeVisible();
  await expect(sheet.getByRole('region', { name: PLUMBING.trade }), 'the sheet starts afresh').toHaveCount(0);
  expect((await issuesOffered(page, 'Carpentry')).length).toBeGreaterThan(0);
});
