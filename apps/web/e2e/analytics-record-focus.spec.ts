import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { AuthResponse } from '@brokeriq/shared';
import { API, createBrokerFixture } from './fixtures';

async function financialFixture(request: APIRequestContext) {
  const { session } = await createBrokerFixture(request);
  const headers = { Authorization: 'Bearer ' + session.accessToken };
  const lead = await request.post(API + '/leads', {
    headers,
    data: { name: 'Financial record focus', phone: `9${String(Date.now()).slice(-9)}`, source: 'MANUAL' },
  });
  expect(lead.status()).toBe(201);
  const deal = await request.post(API + '/deals', {
    headers,
    data: {
      leadId: (await lead.json()).id,
      title: 'Exact record focus deal',
      dealValue: 1000,
      commissionAmount: 1000,
      status: 'CLOSED',
      closedAt: new Date().toISOString(),
    },
  });
  expect(deal.status()).toBe(201);
  const invoice = await request.post(API + '/broker/invoices', {
    headers,
    data: { clientName: 'Record focus invoice', items: [{ description: 'Brokerage', amount: 1000 }] },
  });
  expect(invoice.status()).toBe(201);
  return { session, deal: await deal.json(), invoice: await invoice.json() };
}

async function authenticated(page: Page, session: AuthResponse) {
  await page.addInitScript((value) => {
    localStorage.setItem('biq.auth', JSON.stringify(value));
    document.cookie = `biq_role=${value.user.role};path=/`;
    localStorage.setItem('biq.lang', 'en');
    localStorage.setItem('biq.lang.prompted', '1');
    for (const key of ['deals', 'invoices', 'workspace', 'broker']) localStorage.setItem(`biq.tour.v1:${value.user.id}:${value.user.role}:${key}`, 'done');
  }, session);
}

test('Analytics deal link opens only the exact projected record in a read-only preview and close does not reopen it', async ({ page, request }) => {
  const { session, deal } = await financialFixture(request);
  await authenticated(page, session);
  await page.goto(`/broker/deals?record=${encodeURIComponent(deal.id)}`);
  const dialog = page.getByRole('dialog', { name: 'Deal details', exact: true });
  // Next's readiness request can cache the pre-setup module policy. Wait for
  // ConfigProvider's 15-second live-policy refresh before testing record focus.
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByText(deal.title, { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Back to deals', exact: true }).click();
  await expect(page).not.toHaveURL(/record=/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Deals & commission', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/broker/deals?record=missing-isolated-record');
  await expect(page.getByRole('dialog').getByText('Deal not found', { exact: true })).toBeVisible({ timeout: 30_000 });
});

test('Analytics invoice link opens the exact authenticated invoice payment view and leaves its financial state unchanged', async ({ page, request }) => {
  const { session, invoice } = await financialFixture(request);
  await authenticated(page, session);
  await page.goto(`/broker/invoices?record=${encodeURIComponent(invoice.id)}`);
  const dialog = page.getByRole('dialog', { name: `${invoice.number} · Payments`, exact: true });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByText('Verified received', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page).not.toHaveURL(/record=/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const unchanged = await request.get(`${API}/broker/invoices/${invoice.id}`, { headers: { Authorization: 'Bearer ' + session.accessToken } });
  expect(unchanged.status()).toBe(200);
  expect(await unchanged.json()).toMatchObject({ status: invoice.status, total: invoice.total, paidAmount: invoice.paidAmount });
});
