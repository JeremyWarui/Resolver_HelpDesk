import { test, expect, type Page } from '@playwright/test';
import { login, USERS } from './helpers';

// The priority column shows for the roles whose VIEWS include it, and nowhere else.

const PRIORITY = 'Priority';

/** The header cells of the ticket table on the page. */
function headers(page: Page) {
  return page.getByRole('table', { name: 'Tickets' }).getByRole('columnheader');
}

test('the HOS sees Priority by default — they are the one who set it', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await login(page, USERS.hos);

  await page.getByRole('link', { name: 'Tickets', exact: true }).click();
  await expect(page).toHaveURL(/\/hos\/tickets$/);

  await expect(
    headers(page).filter({ hasText: PRIORITY }),
    'the HOS sets priority on assignment and must be able to see what they set',
  ).toHaveCount(1);
});

test('the technician gets Priority hidden, and can turn it on', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await login(page, USERS.technician);

  await expect(headers(page)).not.toHaveCount(0);
  await expect(headers(page).filter({ hasText: PRIORITY })).toHaveCount(0);
  await page.getByRole('button', { name: 'Columns' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Priority' }).click();
  await page.keyboard.press('Escape');
  await expect(headers(page).filter({ hasText: PRIORITY })).toHaveCount(1);
});

test('the admin gets Priority hidden, and can turn it on', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await login(page, USERS.admin);

  await page.getByRole('link', { name: 'Tickets', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/tickets$/);
  await expect(headers(page)).not.toHaveCount(0); // the table rendered at all

  await expect(
    headers(page).filter({ hasText: PRIORITY }),
    'the admin neither sets priority nor works by it, so it starts hidden',
  ).toHaveCount(0);

  // Hidden, not removed — the column is still in the table and the Columns
  // menu is how anyone who wants it gets it back.
  await page.getByRole('button', { name: 'Columns' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Priority' }).click();
  await page.keyboard.press('Escape');

  await expect(
    headers(page).filter({ hasText: PRIORITY }),
    'the Columns menu must be able to bring Priority back',
  ).toHaveCount(1);
});

