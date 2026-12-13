import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { API, createBrokerFixture } from './fixtures';
import { inventoryMonth, type AuthResponse } from '@brokeriq/shared';
async function login(page: Page, session: AuthResponse) {
  await page.addInitScript((s) => {
    localStorage.setItem('biq.auth', JSON.stringify(s));
    localStorage.setItem('biq.lang', 'en');
    localStorage.setItem('biq.lang.prompted', '1');
    document.cookie = `biq_role=${s.user.role};path=/`;
    for (const k of ['inventory', 'inbox', 'workspace', 'broker']) localStorage.setItem(`biq.tour.v1:${s.user.id}:${s.user.role}:${k}`, 'done');
  }, session);
}
const prisma = () => new (createRequire(resolve(__dirname, '../../api/package.json'))('@prisma/client').PrismaClient)();
for (const width of [390, 1440])
  test(`property highlights and compact existing actions remain usable at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const { session } = await createBrokerFixture(request);
    await login(page, session);
    const headers = { Authorization: 'Bearer ' + session.accessToken };
    const res = await request.post(API + '/inventory', {
      headers,
      data: {
        sector: 'Sector 46',
        houseNo: 'CLIENT-UI-46',
        purpose: 'RENT',
        monthlyRent: 48000,
        bhk: 3,
        roomKind: 'BHK',
        amenities: ['LIFT'],
        details: { tenantTypes: ['FAMILY', 'BACHELORS'], possessionDate: '2026-12-01' },
      },
    });
    expect(res.status()).toBe(201);
    const item = await res.json();
    await page.goto('/broker/inventory/' + item.id);
    await expect(page.getByRole('heading', { name: /48,000/ })).toBeVisible({ timeout: 30000 });
    const actions = page.getByRole('generic', { name: 'Property actions', exact: true });
    await expect(page.getByRole('button', { name: 'Property detail access', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Review Half-access media', exact: true })).toBeVisible();
    await expect(page.getByLabel('Lift', { exact: true }).first()).toBeVisible();
    await expect(page.getByLabel('Family · Bachelors', { exact: true }).first()).toBeVisible();
    const access = page.getByRole('button', { name: 'Property detail access', exact: true });
    const media = page.getByRole('button', { name: 'Review Half-access media', exact: true });
    const a = await access.boundingBox(),
      m = await media.boundingBox();
    expect(a!.height).toBeGreaterThanOrEqual(44);
    expect(m!.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(a!.y - m!.y)).toBeLessThan(65);
    await access.click();
    await expect(page.getByRole('dialog', { name: 'Property detail access', exact: true })).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Property detail access', { exact: true }).first()).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: test.info().outputPath(`property-actions-${width}.png`), fullPage: true });
  });
test('Inbox details-only draft rechecks the reviewed property and preserves the existing composer on changed access/data', async ({ page, request }) => {
  const { session } = await createBrokerFixture(request);
  await login(page, session);
  const headers = { Authorization: 'Bearer ' + session.accessToken };
  const db = prisma();
  let id = '',
    conversationId = '';
  try {
    const org = session.user.organization!.id;
    const property = await db.inventoryItem.create({
      data: {
        organizationId: org,
        createdById: session.user.id,
        sector: 'Sector 46',
        houseNo: 'ISOLATED-SHARE',
        category: 'RESIDENTIAL',
        propertyType: 'APARTMENT',
        roomKind: 'BHK',
        bhk: 2,
        area: 1000,
        areaUnit: 'SQ_FT',
        furnishing: 'FULLY_FURNISHED',
        ownerPhone: '+919811100062',
        purpose: 'RENT',
        monthlyRent: 25000,
        status: 'ACTIVE',
        availability: 'AVAILABLE',
        verificationStatus: 'VERIFIED',
        directoryMonth: inventoryMonth(),
        amenities: ['LIFT'],
        details: { tenantTypes: ['FAMILY'] },
      },
    });
    id = property.id;
    conversationId = (
      await db.conversation.create({
        data: {
          organizationId: org,
          channel: 'WHATSAPP',
          contactKey: '919811100061-' + randomUUID(),
          contactPhone: '+919811100061',
          contactName: 'Isolated client sharing',
          lastInboundAt: new Date(),
        },
      })
    ).id;
  } finally {
    await db.$disconnect();
  }
  await page.goto('/broker/inbox?channel=WHATSAPP&c=' + conversationId);
  const share = page.getByRole('button', { name: 'Share property', exact: true });
  await expect(share).toBeVisible({ timeout: 30000 });
  await share.click();
  const dialog = page.getByRole('dialog', { name: 'Share property', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('checkbox').filter({ hasText: 'ISOLATED-SHARE' }).check();
  await dialog.getByLabel('Choose sharing format', { exact: true }).selectOption('DETAILS');
  await dialog.getByRole('button', { name: 'Preview 1 property', exact: true }).click();
  await expect(dialog).toContainText('25,000');
  await expect(dialog).toContainText('Lift: Yes');
  await expect(dialog).not.toContainText('Allowed tenants');
  await expect(dialog).not.toContainText('Family');
  const changed = await request.patch(API + '/inventory/' + id, { headers, data: { monthlyRent: 26000 } });
  expect(changed.status()).toBe(200);
  await dialog.getByRole('button', { name: 'Add properties to editable draft', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Preview 1 property', exact: true })).toBeVisible();
  await expect(dialog).toContainText('26,000');
  await expect(dialog.getByRole('button', { name: 'Add properties to editable draft', exact: true })).toHaveCount(0);
});

test('compact cards keep highlights and jump controls hide on idle without hiding keyboard focus', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { session } = await createBrokerFixture(request);
  await login(page, session);
  const db = prisma();
  try {
    await db.inventoryItem.createMany({
      data: Array.from({ length: 15 }, (_, index) => ({
        organizationId: session.user.organization!.id,
        createdById: session.user.id,
        sector: 'Sector 46',
        houseNo: `UI-SCROLL-${index}`,
        purpose: 'RENT',
        monthlyRent: 48000,
        bhk: 3,
        roomKind: 'BHK',
        category: 'RESIDENTIAL',
        propertyType: 'APARTMENT',
        area: 1400,
        areaUnit: 'SQ_FT',
        furnishing: 'FULLY_FURNISHED',
        ownerPhone: '+919811100062',
        status: 'ACTIVE',
        availability: 'AVAILABLE',
        directoryMonth: inventoryMonth(),
        amenities: ['LIFT'],
        details: { tenantTypes: ['FAMILY', 'BACHELORS'] },
      })),
    });
  } finally {
    await db.$disconnect();
  }
  await page.goto('/broker/inventory/data');
  await page.getByRole('button', { name: 'Card view', exact: true }).click();
  await expect(page.getByText(/UI-SCROLL-/).first()).toBeVisible();
  await expect(page.getByLabel('Lift', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('inventory-cards-390.png'), fullPage: true });
  await page.evaluate(() => window.scrollTo(0, 1800));
  const top = page.getByRole('button', { name: 'Start of results', exact: true });
  await expect(top).toBeVisible();
  const controls = top.locator('..');
  await expect(controls).toHaveClass(/opacity-100/);
  await expect(controls).toHaveClass(/(?:^| )opacity-0(?: |$)/, { timeout: 3500 });
  await top.focus();
  await expect(controls).toHaveClass(/opacity-100/);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(1700); // Exercise the idle deadline with keyboard focus held.
  await expect(controls).toHaveClass(/opacity-100/);
  await top.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
