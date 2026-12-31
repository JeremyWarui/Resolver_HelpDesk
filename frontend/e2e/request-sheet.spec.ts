import { test, expect } from '@playwright/test';
import { apiGet, login, USERS, PLUMBING, NRB_HOSTEL, NRB_OFFICE_BLOCK, startRequest, fillFacility, raiseCard, sendRequest, uniqueSuffix } from './helpers';

// The request sheet on a short laptop screen: however much is written on it,
// its body scrolls and its footer stays in reach. And the location field,
// which follows the facility's type.

test.use({ viewport: { width: 1366, height: 650 } });

test('a long request scrolls, every section whole, and the footer stays on a short screen', async ({ page }) => {
  await login(page, USERS.requester);
  const plumbing = await startRequest(page, PLUMBING.trade);
  for (let i = 0; i < 4; i += 1) {
    if (i > 0) await plumbing.getByRole('button', { name: 'Add facility' }).click();
    await fillFacility(page, plumbing, i, NRB_OFFICE_BLOCK, [[i + 1, PLUMBING.item, `Room ${i + 1}`]]);
  }

  const sheet = page.getByRole('dialog', { name: 'New Ticket' });
  await expect(sheet.locator('footer')).toContainText('4 jobs · 1 facility');
  await expect(sheet.getByRole('button', { name: 'Review and submit' })).toBeInViewport();
  const box = await sheet.boundingBox();
  expect(box!.y + box!.height, 'the sheet fits the screen').toBeLessThanOrEqual(650);

  // The body scrolls; no section squeezes to fit and hides its own rows.
  const whole = async (step: string) => {
    const section = page.getByRole('dialog', { name: step }).getByRole('region', { name: PLUMBING.trade });
    expect(await section.evaluate((el) => el.scrollHeight - el.clientHeight), 'the section shows all it holds').toBeLessThanOrEqual(1);
    const rows = section.getByText(PLUMBING.item);
    for (const row of [rows.first(), rows.last()]) {
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeInViewport();
    }
  };
  await whole('New Ticket');
  await sheet.getByRole('button', { name: 'Review and submit' }).click();
  await whole('Review and submit');
});

test('the location field follows the facility type: hostel rooms split, a tenant starts as the requester', async ({ page }) => {
  await login(page, USERS.requester);
  const me = await apiGet<{ full_name: string }>(page, '/auth/me/');
  const plumbing = await startRequest(page, PLUMBING.trade);
  const footer = page.getByRole('dialog', { name: 'New Ticket' }).locator('footer');

  await fillFacility(page, plumbing, 0, NRB_HOSTEL, [[1, PLUMBING.item, '12, 14']]);
  await expect(footer).toContainText('2 jobs · 1 facility');

  // An office's comma is part of the place, not a second job.
  await plumbing.getByRole('button', { name: 'Add facility' }).click();
  await fillFacility(page, plumbing, 1, NRB_OFFICE_BLOCK, [[2, PLUMBING.item, '2nd floor, Office 12']]);
  await expect(footer).toContainText('3 jobs · 2 facilities');

  await plumbing.getByRole('button', { name: 'Add facility' }).click();
  await plumbing.getByRole('button', { name: 'Facility', exact: true }).nth(2).click();
  await page.getByRole('combobox', { name: 'Facility' }).fill('Staff Quarters');
  await page.getByRole('option').filter({ has: page.getByText('Staff Quarters B', { exact: true }) }).click();
  await expect(plumbing.getByRole('textbox', { name: 'Tenant for row 3' })).toHaveValue(me.full_name);
});

test('a bare number is sent as the place it numbers, and anything already named is sent as written', async ({ page }) => {
  await login(page, USERS.requester);
  const plumbing = await startRequest(page, PLUMBING.trade);
  await fillFacility(page, plumbing, 0, NRB_HOSTEL, [[1, PLUMBING.item, '12, 14B'], [2, PLUMBING.item, 'Room 20']]);
  await plumbing.getByRole('button', { name: 'Add facility' }).click();
  await fillFacility(page, plumbing, 1, NRB_OFFICE_BLOCK, [[3, PLUMBING.item, '2nd floor, Office 12'], [4, PLUMBING.item, '2nd']]);

  const card = await sendRequest(page);
  const places = await Promise.all(card.jobs.map(async (j) => (await apiGet<{ location_detail: string }>(page, `/tickets/${j.id}/`)).location_detail));
  expect(places).toEqual(['Room 12', 'Room 14B', 'Room 20', '2nd floor, Office 12', '2nd']);
});

test('a new request starts with the profile phone as its contact, and says to pick the kind of work first', async ({ page }) => {
  await login(page, USERS.requester);
  const me = await apiGet<{ phone: string }>(page, '/auth/me/');
  expect(me.phone, 'the seed gives every account a phone').toMatch(/^\+2547\d{8}$/);
  await page.getByRole('button', { name: 'New Ticket' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'New Ticket' });

  await expect(sheet.getByText('Pick the kind of work first. You can add more kinds before you send.').locator('visible=true')).toHaveCount(1);
  const contact = sheet.getByRole('textbox', { name: 'Contact number' });
  await expect(contact).toHaveValue(`0${me.phone.slice(4, 7)} ${me.phone.slice(7, 10)} ${me.phone.slice(10)}`);
  await contact.fill('0700 000 001');
  await expect(contact).toHaveValue('0700 000 001');
});

test('closing a request asks before throwing its jobs away; an empty one closes at once', async ({ page }) => {
  await login(page, USERS.requester);
  await startRequest(page, PLUMBING.trade);
  const sheet = page.getByRole('dialog', { name: 'New Ticket' });
  const ask = page.getByRole('alertdialog', { name: 'Discard this ticket?' });

  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toBeHidden();
  await expect(ask).toHaveCount(0);

  const plumbing = await startRequest(page, PLUMBING.trade);
  await fillFacility(page, plumbing, 0, NRB_HOSTEL, [[1, PLUMBING.item, '12, 14']]);

  // Close, Escape and Cancel each ask, and Keep editing leaves every job in place.
  for (const leave of [
    () => sheet.getByRole('button', { name: 'Close' }).click(),
    () => page.keyboard.press('Escape'),
    () => sheet.getByRole('button', { name: 'Cancel' }).click(),
  ]) {
    await leave();
    await expect(ask).toContainText('Your 2 jobs will be lost.');
    await ask.getByRole('button', { name: 'Keep editing' }).click();
    await expect(ask).toBeHidden();
    await expect(sheet.locator('footer')).toContainText('2 jobs · 1 facility');
  }

  await sheet.getByRole('button', { name: 'Close' }).click();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(sheet).toBeHidden();
});

test('the issue field searches problem and item, offers the most reported first, and Enter moves on to the place', async ({ page, request }) => {
  // Two jobs on the same problem at the office block make it the most reported there.
  await raiseCard(request, PLUMBING, [`Room ${uniqueSuffix()}-a`, `Room ${uniqueSuffix()}-b`]);
  await login(page, USERS.requester);
  const plumbing = await startRequest(page, PLUMBING.trade);
  await plumbing.getByRole('button', { name: 'Facility', exact: true }).click();
  await page.getByRole('combobox', { name: 'Facility' }).fill(NRB_OFFICE_BLOCK);
  await page.getByRole('option').filter({ has: page.getByText(NRB_OFFICE_BLOCK, { exact: true }) }).click();
  await plumbing.getByRole('button', { name: 'Issue for row 1', exact: true }).click();
  const reported = page.getByRole('group', { name: `Most reported at ${NRB_OFFICE_BLOCK}` });
  await expect(reported.getByRole('option').filter({ hasText: `${PLUMBING.item} · ${PLUMBING.of}` })).toContainText(/\d+ here/);

  // The problem and its item are searched together.
  await page.getByRole('combobox', { name: 'Issue for row 1' }).fill('basin tap');
  await expect(page.getByRole('option').first()).toContainText('Hand wash basin');
  await page.getByRole('combobox', { name: 'Issue for row 1' }).fill(PLUMBING.item);
  await page.keyboard.press('Enter');

  // Enter picks it and moves to the place, with no row added.
  await expect(plumbing.getByRole('button', { name: 'Issue for row 1', exact: true })).toContainText(PLUMBING.item);
  await expect(plumbing.getByRole('textbox', { name: 'Office for row 1' })).toBeFocused();
  await expect(plumbing.getByRole('button', { name: /^Issue for row/ })).toHaveCount(1);
});

test('the issue field knows everyday words, and offers to describe what it does not', async ({ page }) => {
  await login(page, USERS.requester);
  const plumbing = await startRequest(page, PLUMBING.trade);
  await plumbing.getByRole('button', { name: 'Facility', exact: true }).click();
  await page.getByRole('combobox', { name: 'Facility' }).fill('Wamalwa');
  await page.getByRole('option').first().click();
  await plumbing.getByRole('button', { name: 'Issue for row 1', exact: true }).click();
  const box = page.getByRole('combobox', { name: 'Issue for row 1' });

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

  await box.fill('choo');
  await expect(page.getByRole('group', { name: 'No match. Describe it instead' }).getByRole('option')).toHaveText([/Other plumbing/, /Other/, /Other/, /Other/, /Other/]);
  // What was typed is kept as the description.
  await box.press('Enter');
  await expect(plumbing.getByRole('textbox', { name: 'Description for row 1' })).toHaveValue('choo');
});

test('a problem from another kind of work moves the row there, and an Other problem needs a description', async ({ page }) => {
  await login(page, USERS.requester);
  const plumbing = await startRequest(page, PLUMBING.trade);
  await fillFacility(page, plumbing, 0, NRB_OFFICE_BLOCK, [[1, PLUMBING.item, 'Office 2', '']]);
  await plumbing.getByRole('button', { name: 'Add issue' }).click();
  await plumbing.getByRole('textbox', { name: /^Office for row 2$/ }).fill('Office 3');

  // A carpentry problem, picked from the plumbing row, carries its kind of work and moves the row.
  await plumbing.getByRole('button', { name: 'Issue for row 2', exact: true }).click();
  await page.getByRole('combobox', { name: 'Issue for row 2' }).fill('Key not opening');
  await page.getByRole('option').filter({ hasText: 'Key not opening · Door lock' }).first().click();
  const carpentry = page.getByRole('dialog', { name: 'New Ticket' }).getByRole('region', { name: 'Carpentry' });
  await expect(carpentry.getByRole('button', { name: 'Issue for row 1', exact: true })).toContainText('Key not opening');
  await expect(carpentry.getByRole('textbox', { name: /^Office for row 1$/ })).toHaveValue('Office 3');
  await expect(plumbing.getByRole('button', { name: 'Issue for row 2', exact: true })).toHaveCount(0);

  // "Other": the description becomes needed for that row, and Review stops at it.
  await plumbing.getByRole('button', { name: 'Issue for row 1', exact: true }).click();
  await page.getByRole('combobox', { name: 'Issue for row 1' }).fill('Describe the problem');
  await page.getByRole('option').filter({ hasText: 'Describe the problem · Other plumbing' }).first().click();
  await page.getByRole('dialog', { name: 'New Ticket' }).getByRole('button', { name: 'Review and submit' }).click();
  await expect(page.getByRole('dialog', { name: 'New Ticket' }).locator('footer')).toContainText('Say what is wrong where the issue is "Other".');
  await expect(plumbing.getByRole('textbox', { name: 'Description for row 1' })).toBeFocused();
});

