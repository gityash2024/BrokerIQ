import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { API, browserAdminSession, createBrokerFixture } from './fixtures';

// Real isolated API and database. No visit is broadcast and no provider is invoked.
for (const width of [320, 390, 1440])
  test(`co-broking network and persisted dispatch policy at ${width}px`, async ({ page, request }) => {
    const { session } = await createBrokerFixture(request);
    const admin = { Authorization: 'Bearer ' + browserAdminSession().accessToken };
    const db = new (createRequire(resolve(__dirname, '../../api/package.json'))('@prisma/client').PrismaClient)();
    const old = (await (await request.get(API + '/public/config')).json()).modules.cobroking;
    const oldFlag = await db.featureFlag.findUnique({ where: { key: 'cobroking' } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      expect(
        (await request.patch(API + '/admin/modules/cobroking', { headers: admin, data: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] } })).ok(),
      ).toBe(true);
      expect((await request.patch(API + '/admin/flags/cobroking', { headers: admin, data: { enabled: true } })).ok()).toBe(true);
      await page.setViewportSize({ width, height: 960 });
      await page.addInitScript((s) => {
        localStorage.setItem('biq.auth', JSON.stringify(s));
        localStorage.setItem('biq.lang', 'en');
        localStorage.setItem('biq.lang.prompted', '1');
        document.cookie = 'biq_role=BROKER_ADMIN;path=/';
        for (const key of ['network', 'workspace', 'broker']) localStorage.setItem(`biq.tour.v1:${s.user.id}:${s.user.role}:${key}`, 'done');
      }, session);
      await page.goto('/broker/network?tab=circles');
      await expect(page.getByRole('heading', { name: 'Approved partner networks', exact: true })).toBeVisible({ timeout: 30000 });
      const tour = page.getByRole('button', { name: 'Not now', exact: true });
      if (await tour.isVisible()) await tour.click();
      await page.getByRole('button', { name: 'New network', exact: true }).click();
      await page.getByRole('textbox', { name: 'Network name', exact: true }).fill('Private network browser review ' + width);
      await page.getByRole('button', { name: 'Create network', exact: true }).click();
      const open = async () => {
        await page.getByRole('button', { name: 'Open network', exact: true }).click();
        await page.getByRole('button', { name: 'Visits & payout', exact: true }).click();
        await page.getByText('Duty, capacity & dispatch settings', { exact: true }).click();
      };
      await open();
      await page.getByRole('spinbutton', { name: 'My active visit cap', exact: true }).fill('3');
      await page.getByRole('spinbutton', { name: 'Network active visit cap', exact: true }).fill('2');
      await page.getByRole('combobox', { name: 'Tie-break', exact: true }).selectOption('STABLE_ID');
      await page.getByRole('combobox', { name: 'Priority order', exact: true }).selectOption('NORMAL,URGENT,EMERGENCY');
      const saved = page.waitForResponse((r) => r.url().endsWith('/policy') && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Save network policy', exact: true }).click();
      const response = await saved;
      expect(response.status()).toBe(201);
      expect(await response.json()).toMatchObject({ maxActive: 2, tieBreak: 'STABLE_ID', priorityOrder: ['NORMAL', 'URGENT', 'EMERGENCY'] });
      await page.reload();
      await open();
      await expect(page.getByRole('spinbutton', { name: 'Network active visit cap', exact: true })).toHaveValue('2');
      await expect(page.getByRole('combobox', { name: 'Tie-break', exact: true })).toHaveValue('STABLE_ID');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(errors).toEqual([]);
    } finally {
      await request.patch(API + '/admin/modules/cobroking', { headers: admin, data: old });
      await request.patch(API + '/admin/flags/cobroking', { headers: admin, data: { enabled: oldFlag?.enabled ?? false } });
      if (!oldFlag) await db.featureFlag.deleteMany({ where: { key: 'cobroking' } });
      await db.$disconnect();
    }
  });
