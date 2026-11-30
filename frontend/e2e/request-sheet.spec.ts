import { test, expect } from '@playwright/test';
import { apiGet, login, USERS, PLUMBING, NRB_HOSTEL, NRB_OFFICE_BLOCK, startRequest, fillFacility } from './helpers';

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

  const sheet = page.getByRole('dialog', { name: 'New request' });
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
  await whole('New request');
  await sheet.getByRole('button', { name: 'Review and submit' }).click();
  await whole('Review and submit');
});

test('the location field follows the facility type: hostel rooms split, a tenant starts as the requester', async ({ page }) => {
  await login(page, USERS.requester);
  const me = await apiGet<{ full_name: string }>(page, '/auth/me/');
  const plumbing = await startRequest(page, PLUMBING.trade);
  const footer = page.getByRole('dialog', { name: 'New request' }).locator('footer');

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


test('a new request starts with the profile phone as its contact, and says to pick the kind of work first', async ({ page }) => {
  await login(page, USERS.requester);
  const me = await apiGet<{ phone: string }>(page, '/auth/me/');
  expect(me.phone, 'the seed gives every account a phone').toMatch(/^\+2547\d{8}$/);
  await page.getByRole('button', { name: 'New request' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'New request' });

  await expect(sheet.getByText('Pick the kind of work first. You can add more kinds before you send.').locator('visible=true')).toHaveCount(1);
  const contact = sheet.getByRole('textbox', { name: 'Contact number' });
  await expect(contact).toHaveValue(`0${me.phone.slice(4, 7)} ${me.phone.slice(7, 10)} ${me.phone.slice(10)}`);
  await contact.fill('0700 000 001');
  await expect(contact).toHaveValue('0700 000 001');
});

test('closing a request asks before throwing its jobs away; an empty one closes at once', async ({ page }) => {
  await login(page, USERS.requester);
  await startRequest(page, PLUMBING.trade);
  const sheet = page.getByRole('dialog', { name: 'New request' });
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
