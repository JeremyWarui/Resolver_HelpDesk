import { test, expect, type Page } from '@playwright/test';
import { login, PLUMBING, USERS } from './helpers';

// The requester's dashboard cards name a trade and nothing else. Clicking one
// opens the request sheet with that kind of work already on it, its issues
// ready to pick, not an empty sheet.
//
// The empty case is the one worth guarding. The sheet resolves the trade out
// of the cached catalogue, and `useQuery` hands back the same array on every
// render once it is cached: code that waits for that array's identity to
// change only fires on a refetch. `tsc` has no opinion about any of it.

/** The issues the sheet offers for a kind of work already on it. */
async function issuesOffered(page: Page, trade: string): Promise<string[]> {
  const section = page.getByRole('dialog', { name: 'New request' }).getByRole('region', { name: trade });
  await expect(section).toBeVisible();
  await section.getByRole('combobox', { name: 'Issue for row 1' }).click();
  const options = page.getByRole('option');
  await expect(options.first()).toBeVisible();
  const names = await options.allInnerTexts();
  await page.keyboard.press('Escape');
  return names;
}

test('a service card opens the sheet on that trade, its issues ready to pick', async ({ page }) => {
  await login(page, USERS.requester);
  const card = page.getByRole('button', { name: `${PLUMBING.trade} Services` });
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.click();
  expect(await issuesOffered(page, PLUMBING.trade)).toContain(PLUMBING.item);
});

// Opening a second time with a different trade must resolve that trade too.
test('a second card, opened after the first, resolves its own trade', async ({ page }) => {
  await login(page, USERS.requester);
  await page.getByRole('button', { name: `${PLUMBING.trade} Services` }).click();
  expect(await issuesOffered(page, PLUMBING.trade)).toContain(PLUMBING.item);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  await page.getByRole('button', { name: 'Carpentry Services' }).click();
  const sheet = page.getByRole('dialog', { name: 'New request' });
  await expect(sheet.getByRole('region', { name: 'Carpentry' })).toBeVisible();
  await expect(sheet.getByRole('region', { name: PLUMBING.trade }), 'the sheet starts afresh').toHaveCount(0);
  expect((await issuesOffered(page, 'Carpentry')).length).toBeGreaterThan(0);
});
