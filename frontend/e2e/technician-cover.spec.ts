import { test, expect, type Page } from '@playwright/test';
import type { CoverEnvelope } from '../src/types';
import { login, USERS, apiGet } from './helpers';

// Cover on the Technicians page: the No cover chip lists every campus and
// trade with nobody to send, as /analytics/cover/ counts them, and each campus
// chip the technicians who hold a trade there, as /technicians/ lists them.

async function cover(page: Page): Promise<CoverEnvelope> {
  return apiGet(page, `/analytics/cover/`);
}

const rows = (page: Page) => page.getByRole('table', { name: 'Technicians' }).locator('[role="row"]').filter({ has: page.getByRole('cell') });
const chip = (page: Page, name: string) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name: new RegExp(`^${name}`) });

async function openTechnicians(page: Page) {
  await page.getByRole('link', { name: 'Technicians', exact: true }).click();
  await expect(page.locator('header h1')).toHaveText('Technicians');
}

test('No cover lists every campus and trade with nobody to send', async ({ page }) => {
  await login(page, USERS.admin);
  await openTechnicians(page);
  const gaps = (await cover(page)).cells.filter((c) => c.technicians === 0);

  await chip(page, 'No cover').click();
  await expect(chip(page, 'No cover')).toContainText(String(gaps.length));
  if (gaps.length) await expect(rows(page)).toHaveCount(gaps.length);
  for (const row of await rows(page).all()) await expect(row).toContainText('No cover');
});

test('a gap opens a new technician with its campus and trade filled in', async ({ page }) => {
  await login(page, USERS.admin);
  await openTechnicians(page);
  const data = await cover(page);
  const gap = data.cells.find((c) => c.technicians === 0);
  test.skip(!gap, 'every trade is covered');
  const campus = data.campuses.find((c) => c.id === gap!.campus)!.name;
  const trade = data.trades.find((t) => t.id === gap!.trade)!.name;

  await chip(page, 'No cover').click();
  await rows(page).filter({ hasText: campus }).filter({ hasText: trade }).first().click();
  const form = page.getByRole('dialog', { name: 'New user' });
  await expect(form.getByRole('combobox', { name: 'Campus' })).toHaveText(campus);
  await expect(form.getByRole('button', { name: trade })).toHaveAttribute('aria-pressed', 'true');
  await form.getByRole('button', { name: 'Cancel' }).click();
});

test('each campus chip lists the technicians who hold a trade there', async ({ page }) => {
  await login(page, USERS.admin);
  await openTechnicians(page);
  const data = await cover(page);
  const technicians = await apiGet<{ campus_ids: number[] }[]>(page, `/technicians/`);
  for (const campus of data.campuses) {
    const there = technicians.filter((t) => t.campus_ids.includes(campus.id)).length;
    await chip(page, campus.name).click();
    await expect(chip(page, campus.name)).toContainText(String(there));
    if (there) await expect(rows(page)).toHaveCount(there);
  }
});

test('an HOS reads their own campus, without a campus chip or the controls to change it', async ({ page }) => {
  await login(page, USERS.hos);
  await openTechnicians(page);
  const data = await cover(page);

  expect(data.campuses.map((c) => c.name)).toEqual(['Nairobi']);
  await expect(page.getByRole('group', { name: 'Show' }).getByRole('button')).toHaveText([/^All/, /^No cover/]);
  await expect(page.getByRole('button', { name: 'Add technician' })).toHaveCount(0);
  await rows(page).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
