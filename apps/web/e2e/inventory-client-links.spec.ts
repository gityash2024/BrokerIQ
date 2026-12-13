import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { inventoryMonth } from '@brokeriq/shared';
import { API, createBrokerFixture } from './fixtures';
for (const width of [320, 390, 1440])
  test(`client property link preview, privacy and revoke at ${width}px`, async ({ page, request }) => {
    const { session } = await createBrokerFixture(request);
    const db = new (createRequire(resolve(__dirname, '../../api/package.json'))('@prisma/client').PrismaClient)();
    const marker = 'CLIENT-LINK-' + randomUUID().slice(0, 6);
    let property: { id: string; propertyCode: string };
    try {
      property = await db.inventoryItem.create({
        data: {
          organizationId: session.user.organization!.id,
          createdById: session.user.id,
          houseNo: marker,
          address: 'PRIVATE EXACT ADDRESS',
          ownerName: 'PRIVATE CONTACT',
          ownerPhone: '+919700001117',
          sector: 'Sector 43',
          status: 'ACTIVE',
          availability: 'AVAILABLE',
          verificationStatus: 'VERIFIED',
          directoryMonth: inventoryMonth(),
          category: 'RESIDENTIAL',
          propertyType: 'BUILDER_FLOOR',
          purpose: 'RENT',
          monthlyRent: 45000,
          roomKind: 'BHK',
          bhk: 2,
          floor: '2nd',
          area: 1400,
          areaUnit: 'SQ_FT',
          furnishing: 'SEMI_FURNISHED',
          details: { propertyGrade: 'A+—Ultra Luxury', tenantTypes: ['FAMILY'] },
        },
      });
    } finally {
      await db.$disconnect();
    }
    await page.setViewportSize({ width, height: 960 });
    await page.addInitScript((s) => {
      localStorage.setItem('biq.auth', JSON.stringify(s));
      localStorage.setItem('biq.lang', 'en');
      localStorage.setItem('biq.lang.prompted', '1');
      document.cookie = 'biq_role=BROKER_ADMIN;path=/';
      for (const key of ['inventory', 'workspace', 'broker']) localStorage.setItem(`biq.tour.v1:${s.user.id}:${s.user.role}:${key}`, 'done');
    }, session);
    await page.goto('/broker/inventory/client-links?ids=' + property.id);
    const tour = page.getByRole('button', { name: 'Not now', exact: true });
    if (await tour.isVisible()) await tour.click();
    await expect(page.getByLabel('Client link validity days')).toHaveValue('7');
    await page.getByLabel('Client link media').selectOption('DETAILS');
    await expect(page.getByRole('button', { name: 'Review client preview', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Review client preview', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Client preview · 1 properties' })).toBeVisible();
    const preview = page.getByLabel('Select client-link properties');
    for (const secret of ['PRIVATE EXACT ADDRESS', 'PRIVATE CONTACT', '9700001117', 'Family', 'Ultra Luxury', marker])
      await expect(preview).not.toContainText(secret);
    const made = page.waitForResponse((r) => r.url() === API + '/inventory/client-links' && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Create client link', exact: true }).click();
    const response = await made;
    expect(response.status()).toBe(201);
    const link = await response.json();
    await expect(page.getByRole('dialog', { name: 'Client link ready', exact: true })).toBeVisible();
    const publicPage = await page.context().newPage();
    await publicPage.setViewportSize({ width, height: 960 });
    await publicPage.goto(link.url);
    await expect(publicPage.getByRole('heading', { name: 'Your selected properties' })).toBeVisible();
    await expect(publicPage.locator('article')).toHaveCount(1);
    for (const secret of ['PRIVATE EXACT ADDRESS', 'PRIVATE CONTACT', '9700001117', 'Family', 'Ultra Luxury', marker])
      await expect(publicPage.locator('main')).not.toContainText(secret);
    expect(await publicPage.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole('button', { name: 'Manage links', exact: true }).last().click();
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Revoke', exact: true }).click();
    await expect(page.getByText('Revoked', { exact: true })).toBeVisible();
    await publicPage.reload();
    await expect(publicPage.getByRole('heading', { name: 'This link has ended' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await publicPage.close();
  });
