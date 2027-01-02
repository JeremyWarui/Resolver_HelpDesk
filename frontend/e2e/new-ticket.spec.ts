import { test, expect, type Page } from '@playwright/test';
import { login, USERS, PLUMBING, NRB_HOSTEL, fillRow, rowCells, sendRequest, startRequest } from './helpers';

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
