import { test, expect } from '@playwright/test';
import { apiGet, jobCell, jobRows, login, USERS } from './helpers';

// The ticket table searches, sorts and pages over every ticket, not only the rows it shows.

test('search and sort on the tickets table reach past the first page', async ({ page }) => {
  await login(page, USERS.admin);
  await page.goto('/dashboard/tickets');
  const rows = jobRows(page);
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });

  // The oldest ticket, which the default newest-first order puts on a late page.
  const oldest = (await apiGet(page, '/tickets/?ordering=created_at&page_size=1')).results[0].ticket_no;
  const lowest = (await apiGet(page, '/tickets/?ordering=ticket_no&page_size=1')).results[0].ticket_no;

  // A page holds 15 until someone picks another number, and the choice is kept.
  await expect(rows).toHaveCount(15);
  const size = page.getByRole('combobox', { name: 'Per page' });
  await size.click();
  await page.getByRole('option', { name: '25' }).click();
  await expect(rows).toHaveCount(25);
  await page.reload();
  await expect(rows).toHaveCount(25, { timeout: 20_000 });
  await size.click();
  await page.getByRole('option', { name: '10', exact: true }).click();
  await expect(rows).toHaveCount(10);
  await size.click();
  await page.getByRole('option', { name: '15' }).click();
  await expect(rows).toHaveCount(15);

  // From page 2, a search lands on page 1 of its own results.
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText(/^Page 2 of/)).toBeVisible();

  const box = page.getByRole('searchbox', { name: 'Search tickets' });
  await box.fill(oldest);
  await expect(rows).toHaveCount(1, { timeout: 20_000 });
  await expect(jobCell(rows.first())).toHaveText(oldest);
  // Ten or fewer have no pager.
  await expect(page.getByText(/^Page \d+ of/)).toHaveCount(0);

  await box.fill('');
  await expect(async () => expect(await rows.count()).toBeGreaterThan(1)).toPass({ timeout: 20_000 });

  await page.getByRole('columnheader', { name: 'Ticket No' }).getByRole('button').click();
  await expect(jobCell(rows.first())).toHaveText(lowest, { timeout: 20_000 });
});
