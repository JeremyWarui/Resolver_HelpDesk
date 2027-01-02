import { test, expect } from '@playwright/test';
import { API, assignJob, authHeaders, expectStatus, login, USERS, PLUMBING, resolvedCard, ticketPopup, uniqueSuffix } from './helpers';

// The ticket, open over the page: what it says and its comments on the left, what the reader can do and what happened on the right.

test('an HOS opens a finished ticket again until it is rated, and then only reads it', async ({ page, request }) => {
  const [job] = (await resolvedCard(request, [`Room ${uniqueSuffix()}`], USERS.requester)).jobs;
  await login(page, USERS.hos);
  await page.goto(`/hos/jobs/${job.id}`);
  const popup = ticketPopup(page);
  await expectStatus(page, 'Resolved');
  await popup.getByRole('button', { name: 'Not fixed, open it again' }).click();
  // The question has the focus, and Escape closes it without closing the ticket.
  const ask = page.getByRole('dialog', { name: 'Open it again' });
  const wrong = ask.getByLabel('What is still wrong?');
  await expect(wrong).toBeFocused();
  await wrong.press('Escape');
  await expect(ask).toHaveCount(0);
  await expectStatus(page, 'Resolved');

  const rated = await request.post(`${API}/tickets/${job.id}/feedback/`, { headers: await authHeaders(request, USERS.requester), data: { rating: 4 } });
  expect(rated.ok()).toBeTruthy();
  await page.reload();
  await expectStatus(page, 'Closed');
  await expect(popup.getByRole('region', { name: 'What happened' }).getByText('Rated 4 stars')).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Not fixed, open it again' })).toHaveCount(0);
});

test('a requester whose job is not fixed opens it again, and the next technician reads why', async ({ page, request }) => {
  const [job] = (await resolvedCard(request, [`Room ${uniqueSuffix()}`], USERS.requester)).jobs;
  await login(page, USERS.requester);
  await page.goto(`/user/jobs/${job.id}`);
  await ticketPopup(page).getByRole('button', { name: 'Not fixed, open it again' }).click();
  const ask = page.getByRole('dialog', { name: 'Open it again' });
  const send = ask.getByRole('button', { name: 'Open it again' });
  await expect(send, 'it needs to say what is wrong').toBeDisabled();
  await ask.getByLabel('What is still wrong?').fill('The tap still drips at night.');
  await send.click();
  await expect(page.getByText(`${job.ticket_no} is open again.`)).toBeVisible();
  await expectStatus(page, 'Unassigned');

  const technician = await (await request.get(`${API}/auth/me/`, { headers: await authHeaders(request, USERS.technician) })).json();
  expect((await assignJob(request, await authHeaders(request, USERS.hos), job, technician.id)).ok).toBeTruthy();
  await login(page, USERS.technician);
  await page.goto(`/tech/jobs/${job.id}`);
  const history = ticketPopup(page).getByRole('region', { name: 'What happened' });
  await expect(history.getByText(/^Opened again by /)).toBeVisible();
  await expect(history.getByText('The tap still drips at night.')).toBeVisible();
});

test('a resolved ticket is rated from its stars, which closes it and takes the way back with it', async ({ page, request }) => {
  const room = `Room ${uniqueSuffix()}`;
  const [job] = (await resolvedCard(request, [room], USERS.requester)).jobs;
  await login(page, USERS.requester);
  await page.goto(`/user/jobs/${job.id}`);
  const popup = ticketPopup(page);
  await expect(popup.getByText('Rate the work')).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Not fixed, open it again' })).toBeVisible();
  await popup.getByRole('radio', { name: '5 stars' }).click();

  // The box asks about the fix in the requester's words, not its number.
  const form = page.getByRole('dialog', { name: /^Rate / });
  await expect(form.getByText(new RegExp(`^How was the work on ${PLUMBING.item}.*, ${room}\\?$`))).toBeVisible();
  await expect(form.getByRole('radio', { name: '5 stars' })).toHaveAttribute('aria-checked', 'true');
  await form.getByLabel('Comment (optional)').fill('Fixed the same morning.');
  const rated = page.waitForResponse((r) => r.url().includes(`/tickets/${job.id}/feedback/`) && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Rate and close' }).click();
  expect((await rated).ok()).toBeTruthy();

  await expectStatus(page, 'Closed');
  await expect(popup.getByText('Rate the work')).toHaveCount(0);
  await expect(popup.getByRole('button', { name: 'Not fixed, open it again' })).toHaveCount(0);
});
