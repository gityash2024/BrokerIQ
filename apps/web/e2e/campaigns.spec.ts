import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { API, browserAdminSession, createBrokerFixture } from './fixtures';

/** Real isolated API/Next; no message transport is configured or invoked. */
for (const width of [320, 390, 1440])
  test(`campaign draft review, schedule pause/resume and bounded layout at${width}px`, async ({ page, request }) => {
    const { session } = await createBrokerFixture(request),
      headers = { Authorization: 'Bearer ' + session.accessToken },
      admin = { Authorization: 'Bearer ' + browserAdminSession().accessToken };
    const config = await (await request.get(API + '/public/config')).json(),
      old = config.modules.campaigns;
    const db = new (createRequire(resolve(__dirname, '../../api/package.json'))('@prisma/client').PrismaClient)();
    let id: string | undefined;
    try {
      expect((await request.patch(API + '/admin/modules/campaigns', { headers: admin, data: { state: 'ACTIVE', roles: ['BROKER_ADMIN'] } })).ok()).toBe(true);
      const made = await request.post(API + '/broker/campaigns', {
        headers,
        data: {
          name: 'Campaign browser review',
          channel: 'EMAIL',
          segment: { tags: ['campaign-browser'] },
          emailSubject: 'Hello {name}',
          emailBody: 'Property requirement update',
        },
      });
      expect(made.status(), await made.text()).toBe(201);
      id = (await made.json()).id;
      await page.setViewportSize({ width, height: 960 });
      await page.addInitScript((s) => {
        localStorage.setItem('biq.auth', JSON.stringify(s));
        localStorage.setItem('biq.lang', 'en');
        localStorage.setItem('biq.lang.prompted', '1');
        document.cookie = 'biq_role=BROKER_ADMIN;path=/';
        for (const key of ['campaigns', 'workspace', 'broker']) localStorage.setItem(`biq.tour.v1:${s.user.id}:${s.user.role}:${key}`, 'done');
      }, session);
      await page.goto(`/broker/campaigns/${id}/edit`);
      const tour = page.getByRole('button', { name: 'Not now', exact: true });
      if (await tour.isVisible()) await tour.click();
      // The existing config provider refreshes runtime policies every15seconds.
      await expect(page.getByRole('navigation', { name: 'Campaign steps' })).toBeVisible({ timeout: 30000 });
      await page.getByRole('button', { name: '2. Message', exact: true }).click();
      await expect(page.getByRole('textbox').first()).toBeVisible();
      await page.getByRole('button', { name: '3. Review', exact: true }).click();
      await expect(page.locator('body')).toContainText('eligible leads');
      const saved = page.waitForResponse((r) => r.url() === API + '/broker/campaigns/' + id && r.request().method() === 'PATCH');
      await page.getByRole('button', { name: 'Save draft', exact: true }).click();
      expect((await saved).status()).toBe(200);
      // Review now has its own Message preview heading. Wait for the saved detail
      // route before changing the fixture to scheduled and reloading it.
      await page.waitForURL(`**/broker/campaigns/${id}`);
      await expect(page.getByRole('heading', { name: 'Message preview' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      // Future-only test record: workers cannot reach a provider before cleanup.
      await db.campaign.update({ where: { id }, data: { status: 'SCHEDULED', scheduledAt: new Date(Date.now() + 86400000) } });
      await page.reload();
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
      page.once('dialog', (d) => void d.accept());
      await page.getByRole('button', { name: 'Resume', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    } finally {
      if (id) {
        await db.job.deleteMany({ where: { type: 'campaign.batch', payload: { path: ['campaignId'], equals: id } } });
        await db.campaign.delete({ where: { id } });
      }
      await db.$disconnect();
      await request.patch(API + '/admin/modules/campaigns', { headers: admin, data: old });
    }
  });
