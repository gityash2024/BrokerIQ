import { expect, test } from '@playwright/test';
import { API, createBrokerFixture } from './fixtures';

test('invoice finance and send controls respect explicit read-only grants without changing the authorized flow', async ({ page, request }) => {
  const { session: admin } = await createBrokerFixture(request);
  const adminHeaders = { Authorization: 'Bearer ' + admin.accessToken };
  const created = await request.post(API + '/broker/invoices', {
    headers: adminHeaders,
    data: { clientName: 'Invoice permission fixture', items: [{ description: 'Brokerage', amount: 1000 }] },
  });
  expect(created.status()).toBe(201);
  const invoice = await created.json();
  const identity = { name: 'Read-only finance member', email: `finance.${crypto.randomUUID()}@e2e.test` };
  const invite = await request.post(API + '/broker/team/invite', {
    headers: adminHeaders,
    data: { ...identity, role: 'BROKER_ADMIN', rolePermissions: ['deals:view'] },
  });
  expect(invite.status()).toBe(201);
  const code = new URL((await invite.json()).link).pathname.split('/').pop();
  const registration = await request.post(API + '/auth/register', {
    data: { ...identity, password: 'FixtureFinance123!', accountType: 'USER' },
  });
  expect(registration.status()).toBe(201);
  const accepted = await request.post(API + '/invites/' + code + '/accept', {
    headers: { Authorization: 'Bearer ' + (await registration.json()).accessToken },
  });
  expect(accepted.status()).toBe(201);
  const viewer = await accepted.json();
  expect(viewer.user.rolePermissions).toEqual(['deals:view']);

  await page.goto('/login');
  await page.evaluate((session) => {
    localStorage.setItem('biq.auth', JSON.stringify(session));
    localStorage.setItem('biq.lang', 'en');
  }, admin);
  await page.goto('/broker/invoices');
  await expect(page.getByText(invoice.number, { exact: true })).toBeVisible();
  const card = page.getByRole('group', { name: invoice.number, exact: true });
  await expect(card.getByRole('button', { name: 'Paid', exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();

  await page.goto('/login');
  await page.evaluate((session) => localStorage.setItem('biq.auth', JSON.stringify(session)), viewer);
  await page.goto('/broker/invoices');
  await expect(page.getByText(invoice.number, { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Payments', exact: true })).toBeEnabled();
  await expect(card.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await expect(card.getByRole('button', { name: 'Paid', exact: true })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Cancel invoice', exact: true })).toHaveCount(0);
  const denied = await request.patch(API + '/broker/invoices/' + invoice.id, {
    headers: { Authorization: 'Bearer ' + viewer.accessToken },
    data: { status: 'PAID' },
  });
  expect(denied.status()).toBe(403);
  const original = await request.get(API + '/broker/invoices/' + invoice.id, { headers: adminHeaders });
  expect(original.status()).toBe(200);
  expect((await original.json()).status).toBe('SENT');
});
