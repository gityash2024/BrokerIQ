import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { API, browserAdminSession } from './fixtures';

test('Support can handle tickets without entering another administrator workspace', async ({ page, request }) => {
  test.skip(process.env.BROKER_FIRST !== 'false', 'Support staff sign-in requires the full-platform launch configuration.');
  const email = `support.${randomUUID()}@e2e.test`;
  const password = 'FixtureSupport123';
  const registered = await request.post(API + '/auth/register', { data: { name: 'Support regression fixture', email, password, accountType: 'USER' } });
  expect(registered.status()).toBe(201);
  const customer = await registered.json();
  const role = await request.patch(API + '/admin/users/' + customer.user.id, {
    headers: { Authorization: 'Bearer ' + browserAdminSession().accessToken },
    data: { role: 'SUPPORT' },
  });
  expect(role.status()).toBe(200);
  const login = await request.post(API + '/auth/login', { data: { email, password } });
  expect(login.status()).toBe(200);
  const session = await login.json();
  expect(session.user.role).toBe('SUPPORT');
  const subject = 'Support verification ' + randomUUID();
  const ticket = await request.post(API + '/public/contact', {
    data: { name: 'Browser support fixture', subject, message: 'Verify ticket handling in the isolated test database.' },
  });
  expect(ticket.status()).toBe(201);
  const id = (await ticket.json()).id;
  const forbiddenRequests: string[] = [];
  page.on('response', (response) => {
    if (response.url().startsWith(API) && [401, 403].includes(response.status())) forbiddenRequests.push(response.url());
  });
  await page.goto('/login');
  await page.evaluate((value) => localStorage.setItem('biq.auth', JSON.stringify(value)), session);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/admin/support');
    await expect(page.getByRole('heading', { name: 'Support inbox' })).toBeVisible();
    const card = page.locator('.card').filter({ hasText: subject });
    await expect(card).toBeVisible();
    await card.getByPlaceholder('Internal note…').fill('Verified internal note ' + width);
    await card.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Closed', exact: true }).click();
    await expect(card.getByPlaceholder('Internal note…')).toHaveValue('Verified internal note ' + width);
    await card.getByRole('button', { name: 'Reopen', exact: true }).click();
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(card).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  await page.goto('/admin/settings/app');
  await expect(page).toHaveURL(/\/admin\/support$/);
  await expect(page.getByRole('heading', { name: 'Support inbox' })).toBeVisible();
  expect(forbiddenRequests).toEqual([]);
  const tickets = await request.get(API + '/admin/support', { headers: { Authorization: 'Bearer ' + session.accessToken } });
  expect(tickets.status()).toBe(200);
  expect((await tickets.json()).find((row: { id: string }) => row.id === id)).toMatchObject({ status: 'OPEN', note: 'Verified internal note 1440' });
});
