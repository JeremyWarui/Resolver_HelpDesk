import { test, expect, type Page } from '@playwright/test';
import { choose, jobRows, login, ticketPopup, ticketTab, uniqueSuffix, USERS } from './helpers';

// The Service Catalogue end to end against the real backend: the issues people can report.

const search = (page: Page, text: string) => page.getByRole('searchbox', { name: 'Search issues' }).fill(text);
const issue = (page: Page, text: string) => jobRows(page).filter({ hasText: text });

async function openCatalogue(page: Page) {
  await login(page, USERS.admin);
  await page.goto('/dashboard/catalogue');
  await expect(jobRows(page).first()).toBeVisible({ timeout: 20_000 });
}

test('an issue is added with the priority its tickets start as, renamed, then deleted', async ({ page }) => {
  const name = `E2E issue ${uniqueSuffix()}`;
  await openCatalogue(page);
  await page.getByRole('button', { name: 'Add issue' }).click();
  const form = page.getByRole('dialog', { name: 'Add issue' });
  await form.getByLabel('Issue', { exact: true }).fill(name);
  await choose(page, form, 'Section', 'Plumbing');
  await choose(page, form, 'Item', 'Shower');
  await choose(page, form, 'Starts as', 'High');
  await form.getByRole('button', { name: 'Add issue' }).click();
  await expect(form).toHaveCount(0);

  await ticketTab(page, 'Plumbing').click();
  await search(page, name);
  await expect(issue(page, name)).toContainText('Shower');
  await expect(issue(page, name).getByRole('combobox')).toHaveText('High');

  await issue(page, name).getByRole('button', { name }).click();
  await ticketPopup(page).getByLabel('Issue', { exact: true }).fill(`${name} v2`);
  await ticketPopup(page).getByRole('button', { name: 'Save' }).click();
  await issue(page, `${name} v2`).getByRole('button', { name: `${name} v2` }).click();
  await ticketPopup(page).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: `Delete ${name} v2?` }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(issue(page, name)).toHaveCount(0);
});
