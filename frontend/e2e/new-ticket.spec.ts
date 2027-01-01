import { test, expect, type Page } from '@playwright/test';
import { apiGet, login, USERS, CARPENTRY, PLUMBING, NRB_HOSTEL, NRB_OFFICE_BLOCK, fillRow, raiseCard, rowCells, sendRequest, startRequest, uniqueSuffix } from './helpers';

// The New Ticket page: a table to write in, one row for each problem, worked from the keyboard or the mouse.

const TAP = `${PLUMBING.item} · ${PLUMBING.of}`;
const rows = (page: Page) => page.getByRole('combobox', { name: /^Issue, row \d+$/ });
const places = (page: Page) => page.getByRole('textbox', { name: /^(Room|Office|Area|Tenant|Item|Spot|Room\/Area), row \d+$/ });
const valuesOf = (cells: ReturnType<typeof places>) => cells.evaluateAll((all) => all.map((c) => (c as HTMLInputElement).value));
const send = (page: Page) => page.getByRole('button', { name: /^Send (ticket|\d+ tickets)$/ });

test.beforeEach(async ({ page }) => {
  await login(page, USERS.requester);
  await startRequest(page);
});

test('a list is written from the keyboard alone: Enter picks, moves on and starts the next row', async ({ page }) => {
  const one = rowCells(page, 1);
  await expect(one.building).toBeFocused();
  await page.keyboard.type(NRB_HOSTEL);
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(one.issue).toBeFocused();
  await page.keyboard.type('dripping tap');
  await page.keyboard.press('Enter');
  await expect(one.issue).toHaveValue(TAP);
  await expect(one.section).toHaveText(PLUMBING.trade);
  await expect(one.where).toBeFocused();
  await page.keyboard.type('12');
  await page.keyboard.press('Enter');

  // The next row keeps the building and the room, and waits for the next issue.
  const two = rowCells(page, 2);
  await expect(two.issue).toBeFocused();
  await expect(two.building).toHaveValue(NRB_HOSTEL);
  await expect(two.where).toHaveValue('Room 12');
  // Tab takes the closest match, as Enter does.
  await page.keyboard.type('door lock');
  await page.keyboard.press('Tab');
  await expect(two.issue).toHaveValue(/Door lock$/);
  await expect(two.where).toBeFocused();
  await expect(send(page)).toHaveText('Send 2 tickets');
  // Typing replaces the room brought down from the row above.
  await page.keyboard.type('14');
  await expect(two.where).toHaveValue('14');

  // A row left with only a place is not sent.
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveCount(3);
  await expect(send(page)).toHaveText('Send 2 tickets');
  expect((await sendRequest(page)).jobs).toHaveLength(2);

  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page).toHaveURL(/\/user\/tickets$/);
});

test('hostel rooms named together become a row each, a bare number takes its word, and an office’s comma is part of the place', async ({ page }) => {
  await fillRow(page, 1, { building: NRB_HOSTEL, issue: PLUMBING.item, of: PLUMBING.of, where: '12, 14B and 16' });
  // The press that leaves the cell still lands, though the rows move its button.
  await page.getByRole('button', { name: 'Add row' }).click();
  await expect(rows(page)).toHaveCount(4);
  await fillRow(page, 4, { building: NRB_OFFICE_BLOCK, issue: PLUMBING.item, of: PLUMBING.of, where: '2nd floor, Office 12' });
  await fillRow(page, 5, { building: NRB_OFFICE_BLOCK, issue: PLUMBING.item, of: PLUMBING.of, where: '7' });

  const card = await sendRequest(page);
  const sent = await Promise.all(card.jobs.map(async (j) => (await apiGet<{ location_detail: string }>(page, `/tickets/${j.id}/`)).location_detail));
  expect(sent).toEqual(['Room 12', 'Room 14B', 'Room 16', '2nd floor, Office 12', 'Office 7']);
});

test('rooms named together each get the description written after them, and a floor is not a room', async ({ page }) => {
  await fillRow(page, 1, { building: NRB_HOSTEL, issue: PLUMBING.item, of: PLUMBING.of, where: '12, 14' });
  await page.keyboard.press('Tab');
  await expect(rowCells(page, 1).description).toBeFocused();
  await page.keyboard.type('Since Monday');
  await page.getByRole('button', { name: 'Add row' }).click();
  await expect(rows(page)).toHaveCount(3);
  for (const n of [1, 2]) await expect(rowCells(page, n).description).toHaveValue('Since Monday');

  await rowCells(page, 3).where.fill('Ground floor, Room 3');
  await page.getByRole('button', { name: 'Add row' }).click();
  await expect(rows(page)).toHaveCount(4);
  await expect(rowCells(page, 3).where).toHaveValue('Ground floor, Room 3');
});

test('a request that fails stays on the page with the server’s words, and is sent once however often it is tried', async ({ page }) => {
  await fillRow(page, 1, { building: NRB_HOSTEL, issue: PLUMBING.item, of: PLUMBING.of, where: '12' });
  let posts = 0;
  let go = () => {};
  const answered = new Promise<void>((done) => { go = done; });
  await page.route('**/job-cards/', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts += 1;
    if (posts === 1) return route.fulfill({ status: 400, json: { jobs: [{ service_item: ['That issue is retired.'] }] } });
    await answered;
    return route.continue();
  });
  await send(page).click();
  await expect(page.getByText('That issue is retired.')).toBeVisible();
  await expect(rowCells(page, 1).where).toHaveValue('Room 12');

  // While it is on its way nothing can change, here or after a look at another page.
  await send(page).click();
  const sending = page.getByRole('button', { name: 'Sending…' });
  await expect(sending).toBeDisabled();
  await expect(rowCells(page, 1).where).toBeDisabled();
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await page.getByRole('link', { name: 'New Ticket' }).click();
  await expect(sending).toBeDisabled();
  go();
  await expect(page.getByText(/^1 ticket sent\. Your job card is JC-NRB-\d+\.$/)).toBeVisible();
  await expect(send(page)).toBeEnabled();
  await expect(rowCells(page, 1).building).toHaveValue('');
  expect(posts).toBe(2);
});

test('an issue retired while it waits in the form has to be picked again', async ({ page }) => {
  await fillRow(page, 1, { building: NRB_HOSTEL, issue: PLUMBING.item, of: PLUMBING.of, where: '12' });
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await page.route('**/catalog/', (route) => route.fulfill({ json: [] }));
  // Past the time the catalogue is taken as fresh.
  await page.clock.setFixedTime(Date.now() + 6 * 60_000);
  const read = page.waitForResponse((r) => r.url().endsWith('/catalog/'));
  await page.getByRole('link', { name: 'New Ticket' }).click();
  await read;
  await expect(rowCells(page, 1).issue).toHaveValue('');
  await send(page).click();
  await expect(rowCells(page, 1).issue).toBeFocused();
  await expect(rowCells(page, 1).issue).toHaveAttribute('aria-invalid', 'true');
});

test('sending goes to what is missing: the building, the issue, then where in it', async ({ page }) => {
  const one = rowCells(page, 1);
  const error = page.getByRole('main').getByRole('alert');
  await send(page).click();
  await expect(error).toHaveText('Say what is wrong first.');
  await expect(one.building).toBeFocused();

  // A water tank problem, which the catalogue offers at equipment.
  await fillRow(page, 1, { issue: 'Overflowing', of: 'Water tank' });
  await send(page).click();
  await expect(error).toHaveText('1 row needs something filled in.');
  await expect(one.building).toBeFocused();
  await expect(one.building).toHaveAttribute('aria-invalid', 'true');

  // The building's type names the place.
  await fillRow(page, 1, { building: 'Standby Generator' });
  await send(page).click();
  const item = page.getByRole('textbox', { name: 'Item, row 1' });
  await expect(item).toBeFocused();
  await expect(item).toHaveAttribute('aria-invalid', 'true');
  await item.fill('East side');
  await expect(error).toBeEmpty();

  // Words that matched nothing are still a problem to settle.
  await page.getByRole('button', { name: 'Add row' }).click();
  await rowCells(page, 2).issue.fill('zzz');
  await page.keyboard.press('Escape');
  await send(page).click();
  await expect(rowCells(page, 2).issue).toBeFocused();
  await page.getByRole('button', { name: 'Remove row 2' }).click();
  expect((await sendRequest(page)).jobs).toHaveLength(1);
});

test('a tenant starts as the requester, and an issue not offered at the building is cleared', async ({ page }) => {
  const me = await apiGet<{ full_name: string; phone: string }>(page, '/auth/me/');
  await expect(page.getByLabel('Phone')).toHaveValue(`0${me.phone.slice(4, 7)} ${me.phone.slice(7, 10)} ${me.phone.slice(10)}`);

  await fillRow(page, 1, { building: 'Staff Quarters B', issue: PLUMBING.item, of: PLUMBING.of });
  const tenant = page.getByRole('textbox', { name: 'Tenant, row 1' });
  await expect(tenant).toHaveValue(me.full_name);

  // A room is not a tenant.
  await fillRow(page, 1, { building: NRB_HOSTEL });
  await expect(rowCells(page, 1).where).toHaveValue('');
  await fillRow(page, 1, { where: '12' });
  await fillRow(page, 1, { building: 'Staff Quarters B' });
  await expect(tenant).toHaveValue(me.full_name);

  // Equipment has no basin, and its place is not a person.
  await fillRow(page, 1, { building: 'Standby Generator' });
  await expect(rowCells(page, 1).issue).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Item, row 1' })).toHaveValue('');
});

test('the issue list starts with what is often reported in the building, and knows everyday words', async ({ page, request }) => {
  // Two jobs on the same problem at the office block make it one often reported there.
  await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}-a`, `Room ${uniqueSuffix()}-b`]);
  await fillRow(page, 1, { building: NRB_OFFICE_BLOCK });
  const box = rowCells(page, 1).issue;
  await box.click();
  await expect(page.getByRole('group', { name: 'Often reported' }).getByRole('option').filter({ hasText: TAP })).toBeVisible();

  await fillRow(page, 1, { building: NRB_HOSTEL });
  for (const [typed, found] of [
    ['leaking tap', 'Tap dripping · Hand wash basin'],
    ['burst pipe', 'Waste pipe leaking · Pipes & drains'],
    ['clogged toilet', 'Blocked · Toilet'],
    ['sink blocked', 'Blocked · Hand wash basin'],
    ['shower not working', 'Low water pressure · Shower'],
    ['lights not working', 'Blown · Main room light'],
    ['bulb burnt', 'Blown · Main room light'],
    ['no electricity', 'No power in room · Power'],
    ['door not closing', 'Binding or hard to close · Door'],
    ['broken door', 'Door damaged · Door'],
    ['my door won\'t open', 'Key not opening · Door lock'],
    ['a leaking pipe', 'Waste pipe leaking · Pipes & drains'],
    ['switches', 'Broken · Switch'],
    ['wall paint', 'Needs repainting · Wall'],
  ]) {
    await box.fill(typed);
    await expect(page.getByRole('option').filter({ hasText: found }).first(), typed).toBeVisible();
  }

  // A word matches from its start: "lock" is not in "Blocked".
  await box.fill('lock');
  await expect(page.getByRole('option').filter({ hasText: 'Door lock' }).first()).toBeVisible();
  await expect(page.getByRole('option').filter({ hasText: 'Blocked' })).toHaveCount(0);
});

test('an issue that is not in the list goes to the section chosen for it, in the requester’s own words', async ({ page }) => {
  const { building, issue, section, where, description } = rowCells(page, 1);
  await fillRow(page, 1, { building: NRB_OFFICE_BLOCK });
  await issue.fill('choo');
  const other = page.getByRole('group', { name: 'No match. Which section should look at it?' }).getByRole('option');
  await expect(other.filter({ hasText: 'Something else' })).toHaveCount(5);
  await other.filter({ hasText: 'Plumbing' }).click();
  await expect(issue).toHaveValue('Something else');
  await expect(description).toHaveValue('choo');
  await expect(where).toBeFocused();

  // Without the words there is nothing to send.
  await where.fill('Office 3');
  await description.fill('');
  await send(page).click();
  await expect(description).toBeFocused();
  await description.fill('E2E: the choo is broken');

  // Another section keeps what was said, and sends it there.
  await section.click();
  await page.getByRole('option', { name: 'Masonry', exact: true }).click();
  await expect(issue).toHaveValue('Something else');
  await expect(building).toHaveValue(NRB_OFFICE_BLOCK);
  const card = await sendRequest(page);
  const job = await apiGet<{ trade: { name: string }; description: string }>(page, `/tickets/${card.jobs[0].id}/`);
  expect([job.trade.name, job.description]).toEqual(['Masonry', 'E2E: the choo is broken']);
});

test('a section chosen first narrows the issues, and choosing another clears an issue that is not its own', async ({ page }) => {
  const { issue, section } = rowCells(page, 1);
  const choose = async (name: string) => { await section.click(); await page.getByRole('option', { name, exact: true }).click(); };
  await choose(CARPENTRY.trade);
  await expect(issue).toBeFocused();
  await issue.fill('blocked');
  await expect(page.getByRole('option').filter({ hasText: PLUMBING.trade })).toHaveCount(0);

  // Any section opens the whole list again.
  await choose('Any section');
  await issue.fill('block');
  await expect(page.getByRole('option').filter({ hasText: PLUMBING.trade }).first()).toBeVisible();

  await fillRow(page, 1, { issue: CARPENTRY.item, of: CARPENTRY.of });
  await choose(PLUMBING.trade);
  await expect(issue).toHaveValue('');
  await expect(section).toHaveText(PLUMBING.trade);
});

test('a pasted list becomes rows, its rooms and issues read from the words', async ({ page }) => {
  await page.getByRole('button', { name: 'Paste a list' }).click();
  const box = page.getByRole('dialog', { name: 'Paste a list' });
  const add = box.getByRole('button', { name: 'Add to the table' });
  await expect(add).toBeDisabled();
  await box.getByRole('combobox', { name: 'Building' }).fill(NRB_HOSTEL);
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await box.getByRole('textbox', { name: 'Problems' }).fill('12 tap dripping\n14, 15 key not opening\ntap dripping in room 20\nthe wobbly thing\n30 toilet broken');
  await add.click();
  await expect(box).toBeHidden();

  await expect(rows(page)).toHaveCount(6);
  expect(await valuesOf(places(page))).toEqual(['Room 12', 'Room 14', 'Room 15', 'Room 20', '', 'Room 30']);
  // Words that do not say what is wrong are kept beside the issue guessed from them.
  await expect(rowCells(page, 6).description).toHaveValue(/toilet broken/);
  await page.getByRole('button', { name: 'Remove row 6' }).click();
  // The focus stays by the row that went.
  await expect(page.getByRole('button', { name: 'Remove row 5' })).toBeFocused();
  await expect(rowCells(page, 2).issue).toHaveValue(/^Key not opening/);
  // Words that match nothing stay in the cell, to be picked.
  await expect(rowCells(page, 5).issue).toHaveValue('the wobbly thing');

  // The same list pasted straight into an issue cell, at the row's building.
  await page.getByRole('button', { name: 'Remove row 5' }).click();
  await page.getByRole('button', { name: 'Add row' }).click();
  await rowCells(page, 5).issue.evaluate((cell) => {
    const data = new DataTransfer();
    data.setData('text', '21 tap dripping\n22 tap dripping');
    cell.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(rows(page)).toHaveCount(6);
  await expect(rowCells(page, 6).where).toHaveValue('Room 22');
  await expect(send(page)).toHaveText('Send 6 tickets');
});

test('nothing written is lost by accident: a row, a whole request and a look at another page all come back', async ({ page }) => {
  await fillRow(page, 1, { building: NRB_HOSTEL, issue: PLUMBING.item, of: PLUMBING.of, where: '12' });
  await page.getByRole('button', { name: 'Copy row 1' }).click();
  await expect(rowCells(page, 2).where).toBeFocused();
  await rowCells(page, 2).where.fill('14');
  const written = ['Room 12', 'Room 14'];

  await page.getByRole('button', { name: 'Remove row 1' }).click();
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => valuesOf(places(page))).toEqual(written);

  await page.getByRole('link', { name: 'Dashboard' }).click();
  await page.getByRole('link', { name: 'New Ticket' }).click();
  await expect.poll(() => valuesOf(places(page))).toEqual(written);

  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page).toHaveURL(/\/user\/tickets$/);
  await expect(page.getByText('2 tickets thrown away.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => valuesOf(places(page))).toEqual(written);

  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('button', { name: 'New Ticket' }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rowCells(page, 1).building).toHaveValue('');
});

test('a card takes twenty tickets, and the form says so before sending', async ({ page }) => {
  await fillRow(page, 1, { building: NRB_HOSTEL, issue: PLUMBING.item, of: PLUMBING.of, where: Array.from({ length: 21 }, (_, i) => i + 1).join(', ') });
  let asked = false;
  page.on('request', (r) => { asked ||= r.url().includes('/job-cards/') && r.method() === 'POST'; });
  await send(page).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('One job card takes 20 tickets. Remove 1, and send them next.');
  expect(asked).toBe(false);
  await page.getByRole('button', { name: 'Remove row 21' }).click();
  await expect(send(page)).toHaveText('Send 20 tickets');
  await expect(page.getByRole('main').getByRole('alert')).toBeEmpty();
});
