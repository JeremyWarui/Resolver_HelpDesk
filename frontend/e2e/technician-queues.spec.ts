import { test, expect } from '@playwright/test';
import { login, USERS, API, assignedCard, authHeaders, ticketPopup, uniqueSuffix } from './helpers';

// A technician's work: My Jobs holds their own and the ones free to claim, and Section Tickets their section's.

test('the technician escalates a job they are working, saying why, and it climbs to the HOS', async ({ page, request }) => {
  const [job] = (await assignedCard(request, [`Room ${uniqueSuffix()}`], { start: true })).jobs;
  await login(page, USERS.technician);
  await page.goto(`/tech?job=${job.id}`);
  await ticketPopup(page).getByRole('button', { name: 'Escalate to the head of section' }).click();
  const ask = page.getByRole('dialog', { name: 'Escalate to the head of section' });
  const send = ask.getByRole('button', { name: 'Escalate', exact: true });
  await expect(send, 'it needs a word on why').toBeDisabled();
  await ask.getByLabel('What do you need from them?').fill('The main valve is behind a locked plant room.');
  const escalated = page.waitForResponse((r) => r.url().endsWith(`/tickets/${job.id}/escalate/`));
  await send.click();
  expect((await escalated).status()).toBe(204);
  await expect(page.getByText(`${job.ticket_no} escalated.`)).toBeVisible();
  await expect(ticketPopup(page).getByRole('region', { name: 'What happened' }).getByText('The main valve is behind a locked plant room.')).toBeVisible();
  // The next step up is offered now.
  await expect(ticketPopup(page).getByRole('button', { name: 'Escalate to the head of department' })).toBeVisible();

  const after = await (await request.get(`${API}/tickets/${job.id}/`, { headers: await authHeaders(request, USERS.technician) })).json();
  expect(after.current_level).toBe('hos');
});
