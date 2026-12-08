import { expect, test } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { API, createBrokerFixture } from './fixtures';

for (const width of [390, 1440])
  test(`editing inventory at ${width}px appends units without recreating or losing the original record`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const { session } = await createBrokerFixture(request);
    const headers = { Authorization: 'Bearer ' + session.accessToken };
    const created = await request.post(API + '/inventory', {
      headers,
      data: {
        houseNo: 'Unit edit regression',
        sector: 'Sector 45',
        purpose: 'RENT',
        category: 'RESIDENTIAL',
        propertyType: 'APARTMENT',
        roomKind: 'BHK',
        bhk: 2,
        floor: '1',
        unitLabel: 'A',
        area: 1100,
        areaUnit: 'SQ_FT',
        monthlyRent: 26000,
        furnishing: 'SEMI_FURNISHED',
        availability: 'UNKNOWN',
        notes: 'Preserve this original record',
        details: { possessionDate: '2026-12-01' },
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const original = await created.json();
    await page.goto('/login');
    await page.evaluate((value) => localStorage.setItem('biq.auth', JSON.stringify(value)), session);
    await page.goto(`/broker/inventory/${original.id}/edit`);
    const dismissTour = page.getByRole('button', { name: 'Not now', exact: true });
    if (await dismissTour.isVisible()) await dismissTour.click();
    await page.getByRole('button', { name: 'Add unit', exact: false }).click();
    const unit = page.getByRole('group', { name: 'Unit 2', exact: true });
    await unit.getByRole('combobox', { name: 'Configuration', exact: true }).selectOption('1_RK');
    await unit.getByLabel('Floor', { exact: true }).fill('2');
    await unit.getByLabel('Unit reference', { exact: true }).fill('B');
    await unit.getByLabel('Monthly rent ₹', { exact: true }).fill('15000');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`inventory-unit-edit-${width}.png`), fullPage: true });
    const saved = page.waitForResponse((response) => response.url().endsWith(`/inventory/${original.id}/units`) && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Save property', exact: true }).click();
    const response = await saved;
    expect(response.status(), await response.text()).toBe(201);
    const body = response.request().postDataJSON();
    expect(body.property.expectedRevision).toBe(original.revision);
    expect(body.units).toHaveLength(1);
    const result = await response.json();
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({ id: original.id, createdAt: original.createdAt, notes: original.notes });
    expect(result.items[1]).toMatchObject({ roomKind: 'RK', floor: '2', unitLabel: 'B', monthlyRent: 15000 });
    await expect(page).toHaveURL(new RegExp(`/broker/inventory/${original.id}$`));
    const retained = await (await request.get(`${API}/inventory/${original.id}`, { headers })).json();
    expect(retained).toMatchObject({ id: original.id, notes: original.notes, details: { possessionDate: '2026-12-01' } });
    // A retry after a slow response must not append the same unit again.
    const retry = await request.post(`${API}/inventory/${original.id}/units`, { headers, data: body });
    expect(retry.status(), await retry.text()).toBe(201);
    expect((await retry.json()).items.map((item: { id: string }) => item.id)).toEqual(result.items.map((item: { id: string }) => item.id));
  });

test('edit permission without create keeps existing fields editable and Add unit disabled', async ({ page, request }) => {
  const { session: owner } = await createBrokerFixture(request);
  const requireApi = createRequire(resolve(__dirname, '../../api/package.json'));
  const { PrismaClient } = requireApi('@prisma/client');
  const { hash } = requireApi('bcryptjs');
  const db = new PrismaClient();
  const email = `unit.edit.only.${Date.now()}@e2e.test`;
  let memberId: string;
  try {
    const member = await db.user.create({
      data: {
        email,
        passwordHash: await hash('FixtureBroker123', 12),
        name: 'Isolated edit-only agent',
        emailVerified: true,
        role: 'BROKER_AGENT',
        organizationId: owner.user.organization!.id,
        delegatedPermissions: ['$role-permissions', 'inventory:view', 'inventory:edit'],
      },
    });
    memberId = member.id;
  } finally {
    await db.$disconnect();
  }
  const created = await request.post(API + '/inventory', {
    headers: { Authorization: 'Bearer ' + owner.accessToken },
    data: { houseNo: 'Edit-only unit', sector: 'Sector 45', purpose: 'RENT', roomKind: 'BHK', bhk: 2, assignedToId: memberId },
  });
  expect(created.status(), await created.text()).toBe(201);
  const item = await created.json();
  const login = await request.post(API + '/auth/login', { data: { email, password: 'FixtureBroker123' } });
  expect(login.status(), await login.text()).toBe(200);
  const session = await login.json();
  await page.goto('/login');
  await page.evaluate((value) => localStorage.setItem('biq.auth', JSON.stringify(value)), session);
  await page.goto(`/broker/inventory/${item.id}/edit`);
  const dismissTour = page.getByRole('button', { name: 'Not now', exact: true });
  if (await dismissTour.isVisible()) await dismissTour.click();
  await expect(page.getByRole('button', { name: 'Add unit', exact: false })).toBeDisabled();
  await expect(page.getByLabel('BHK / number of rooms', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save property', exact: true })).toBeEnabled();
});
