import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { login, USERS } from './helpers';

// The Reports page offers each role exactly the files the server will build
// for it, and the files arrive named and non-empty.

async function openReports(page: Page, label = 'Reports') {
  await page.getByRole('link', { name: label, exact: true }).click();
  await expect(page.locator('header h1')).toHaveText(label);
}

/** A download by its button ("Download Excel report"), or, given `item`, from the admin and manager's Download menu. */
async function download(page: Page, name: 'Excel' | 'PDF', item?: string) {
  const pending = page.waitForEvent('download');
  if (item) {
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    await page.getByRole('menuitem', { name: item }).click();
  } else await page.getByRole('button', { name: `Download ${name} report` }).click();
  const file = await pending;
  const path = await file.path();
  return { name: file.suggestedFilename(), bytes: readFileSync(path!) };
}

test('the manager downloads Service quality and the quarterly report, each as Excel and PDF, for every campus', async ({ page }) => {
  await login(page, USERS.manager);
  await openReports(page);

  const xlsx = await download(page, 'Excel', 'Service quality, Excel');
  expect(xlsx.name).toMatch(/^service-quality-every-campus-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.xlsx$/);
  // An .xlsx is a zip archive.
  expect(xlsx.bytes.subarray(0, 2).toString()).toBe('PK');

  const pdf = await download(page, 'PDF', 'Service quality, PDF for management');
  expect(pdf.name).toMatch(/^service-quality-.*\.pdf$/);
  expect(pdf.bytes.subarray(0, 4).toString()).toBe('%PDF');

  const quarterly = await download(page, 'Excel', 'Quarterly report, Excel');
  expect(quarterly.name).toMatch(/^helpdesk-report-every-campus-.*\.xlsx$/);
  expect(quarterly.bytes.subarray(0, 2).toString()).toBe('PK');

  const quarterlyPdf = await download(page, 'PDF', 'Quarterly report, PDF');
  expect(quarterlyPdf.name).toMatch(/^helpdesk-report-every-campus-.*\.pdf$/);
  expect(quarterlyPdf.bytes.subarray(0, 4).toString()).toBe('%PDF');
});

test('the HOS downloads both, scoped to their campus', async ({ page }) => {
  await login(page, USERS.hos);
  await openReports(page);

  expect((await download(page, 'Excel')).name).toContain('nairobi-campus');
  expect((await download(page, 'PDF')).name).toContain('nairobi-campus');
});

test('a technician downloads their own report as Excel and as PDF', async ({ page }) => {
  await login(page, USERS.technicianOtherTrade);
  await openReports(page, 'My Reports');
  expect((await download(page, 'Excel')).name).toContain('jobs-assigned-to');
  const pdf = await download(page, 'PDF');
  expect(pdf.name).toContain('jobs-assigned-to');
  expect(pdf.name).toMatch(/\.pdf$/);
  expect(pdf.bytes.subarray(0, 4).toString()).toBe('%PDF');
});

test('a financial year or quarter names the report and its files', async ({ page }) => {
  await login(page, USERS.hos);
  await openReports(page);

  await page.getByRole('button', { name: 'This month' }).click();
  await page.getByRole('menuitem', { name: 'Whole year' }).first().click();
  await expect(page.getByRole('button', { name: /^FY \d{4}\/\d{2}$/ })).toBeVisible();
  expect((await download(page, 'Excel')).name).toMatch(/^helpdesk-report-nairobi-campus-fy\d{4}-\d{2}\.xlsx$/);

  await page.getByRole('button', { name: /^FY / }).click();
  await page.getByRole('menuitem', { name: /^Quarter \d$/ }).first().click();
  await expect(page.getByRole('button', { name: /^FY \d{4}\/\d{2} Q\d$/ })).toBeVisible();
  const pdf = await download(page, 'PDF');
  expect(pdf.name).toMatch(/^helpdesk-report-nairobi-campus-fy\d{4}-\d{2}-q\d\.pdf$/);
  expect(pdf.bytes.subarray(0, 4).toString()).toBe('%PDF');
});

test('a technician reads their own work over a financial quarter', async ({ page }) => {
  await login(page, USERS.technicianOtherTrade);
  await openReports(page, 'My Reports');

  await page.getByRole('button', { name: 'This month' }).click();
  await page.getByRole('menuitem', { name: /^Quarter \d$/ }).first().click();
  expect((await download(page, 'PDF')).name).toMatch(/-fy\d{4}-\d{2}-q\d\.pdf$/);
});
