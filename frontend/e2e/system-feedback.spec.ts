import { test, expect } from '@playwright/test';
import { login, loginAsAdmin, uniqueSuffix, USERS } from './helpers';

// System feedback: anyone but the admin sends it from the sidebar (N7); the
// admin reads it with who sent it and from where, and replies, which reaches
// the sender as a notification (N8).

test.describe.configure({ mode: 'serial' });

const message = `E2E feedback ${uniqueSuffix()}: the sheet should remember my last building`;
const reply = `Noted, it is on the list (${uniqueSuffix()})`;

test('a requester sends feedback from the sidebar, by kind', async ({ page }) => {
  await login(page, USERS.requester);
  await page.getByRole('link', { name: 'My Tickets' }).click();
  await expect(page).toHaveURL(/\/user\/tickets$/);

  await page.getByRole('button', { name: 'Send feedback' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send feedback' });

  // Too short to send.
  const send = dialog.getByRole('button', { name: 'Send', exact: true });
  await dialog.getByLabel('Tell us').fill('hi');
  await expect(send).toBeDisabled();

  await dialog.getByRole('button', { name: 'Question' }).click();
  await expect(dialog.getByRole('button', { name: 'Question' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByLabel('Tell us').fill(message);
  await send.click();

  await expect(page.getByText('Your feedback was sent').first()).toBeVisible();
  await expect(dialog).toBeHidden();
});

test('the admin reads it under New, where it was sent from, and replies', async ({ page }) => {
  await loginAsAdmin(page);
  // The admin is who reads it, so the admin has nothing to send.
  await expect(page.getByRole('button', { name: 'Send feedback' })).toHaveCount(0);

  await page.getByRole('link', { name: /System Feedback/ }).click();
  await expect(page.locator('header h1')).toHaveText('System Feedback');

  const rows = page.getByRole('table', { name: 'System feedback' }).locator('[role="row"]');
  const entry = rows.filter({ hasText: message });
  await expect(entry).toBeVisible();
  await expect(entry).toContainText('Caroline Wafula');
  await expect(entry).toContainText('Question');

  await entry.click();
  const read = page.getByRole('dialog', { name: 'Caroline Wafula' });
  await expect(read).toContainText('from My Tickets, on a computer');
  await read.getByLabel('Reply').fill(reply);
  await read.getByRole('button', { name: 'Send reply' }).click();
  await expect(entry).toHaveCount(0);

  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Answered/ }).click();
  await expect(rows.filter({ hasText: message })).toBeVisible();
});

test('the reply reaches the sender as a notification', async ({ page }) => {
  await login(page, USERS.requester);
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: /Notifications/ }).click();
  await expect(page.getByText('Your feedback has a reply').first()).toBeVisible();
  await expect(page.getByText(reply)).toBeVisible();
});

test('nobody but the admin has the System Feedback page', async ({ page }) => {
  await login(page, USERS.hos);
  await expect(page.getByRole('link', { name: /System Feedback/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send feedback' })).toBeVisible();
});
