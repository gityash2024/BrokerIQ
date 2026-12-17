import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { API, browserAdminSession, createBrokerFixture } from './fixtures';
import { randomUUID } from 'node:crypto';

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

test('firm admin and agent can review scoped send permission at narrow and wide widths', async ({ page, browser, request }) => {
  test.setTimeout(120000);
  const { session } = await createBrokerFixture(request);
  const admin = { Authorization: 'Bearer ' + browserAdminSession().accessToken };
  const firm = { Authorization: 'Bearer ' + session.accessToken };
  const old = (await (await request.get(API + '/public/config')).json()).modules.campaigns;
  const db = new (createRequire(resolve(__dirname, '../../api/package.json'))('@prisma/client').PrismaClient)();
  const headers = { 'X-Forwarded-For': '2001:db8:' + randomUUID().slice(0, 8).match(/.{4}/g)!.join(':') + '::1' };
  const agentContext = await browser.newContext({ baseURL: 'http://127.0.0.1:3311', viewport: { width: 390, height: 900 } });
  let id: string | undefined;
  try {
    expect(
      (await request.patch(API + '/admin/modules/campaigns', { headers: admin, data: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] } })).ok(),
    ).toBe(true);
    const user = { name: 'Campaign agent', email: 'campaign-agent-' + randomUUID() + '@e2e.test' };
    const invite = await request.post(API + '/broker/team/invite', { headers: firm, data: { ...user, role: 'BROKER_AGENT' } });
    expect(invite.status(), await invite.text()).toBe(201);
    const token = (await invite.json()).link.split('/').pop();
    const registered = await request.post(API + '/auth/register', { headers, data: { ...user, password: 'CampaignFixture123!', accountType: 'USER' } });
    expect(registered.status(), await registered.text()).toBe(201);
    const accepted = await request.post(API + '/invites/' + token + '/accept', {
      headers: { Authorization: 'Bearer ' + (await registered.json()).accessToken },
      data: {},
    });
    expect(accepted.status(), await accepted.text()).toBe(201);
    const agent = await accepted.json();
    const made = await request.post(API + '/broker/campaigns', {
      headers: { Authorization: 'Bearer ' + agent.accessToken },
      data: {
        name: 'New listings for assigned clients',
        channel: 'EMAIL',
        emailSubject: 'New properties in Sector 46',
        emailBody: 'Hi {name}, here is this week’s update.',
      },
    });
    expect(made.status(), await made.text()).toBe(201);
    id = (await made.json()).id;
    const detail = '/broker/campaigns/' + id;
    const auth = (account: typeof session) => {
      localStorage.setItem('biq.auth', JSON.stringify(account));
      localStorage.setItem('biq.lang', 'en');
      localStorage.setItem('biq.lang.prompted', '1');
      document.cookie = 'biq_role=' + account.user.role + ';path=/';
      for (const key of ['campaigns', 'workspace', 'broker'])
        localStorage.setItem('biq.tour.v1:' + account.user.id + ':' + account.user.role + ':' + key, 'done');
    };
    await page.addInitScript(auth, session);
    const agentPage = await agentContext.newPage();
    await agentPage.addInitScript(auth, agent);
    await agentPage.goto(detail);
    await expect(agentPage.getByText('Waiting for Broker Admin approval.', { exact: false })).toBeVisible({ timeout: 30000 });
    await expect(agentPage.getByRole('button', { name: 'Send now' })).toHaveCount(0);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(detail);
    await expect(page.getByRole('button', { name: 'Allow agent to send' })).toBeVisible({ timeout: 30000 });
    // The real grant/send and sender changes are exercised with intercepted mail in the API suite.
    await db.campaign.update({ where: { id }, data: { agentGrantById: session.user.id } });
    await page.reload();
    await expect(page.getByText('Agent send approved', { exact: true })).toBeVisible({ timeout: 30000 });
    await agentPage.reload();
    await expect(agentPage.getByText('Approved for this draft.', { exact: false })).toBeVisible({ timeout: 30000 });
    await expect(agentPage.getByRole('button', { name: 'Send now' })).toBeVisible();
    expect(await agentPage.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    if (process.env.BIQ_CAMPAIGN_REVIEW_DIR) {
      await page.screenshot({ path: resolve(process.env.BIQ_CAMPAIGN_REVIEW_DIR, 'campaign-admin-web-1440.png') });
      await agentPage.screenshot({ path: resolve(process.env.BIQ_CAMPAIGN_REVIEW_DIR, 'campaign-agent-web-390.png') });
    }
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Revoke permission' }).click();
    await expect(page.getByRole('button', { name: 'Allow agent to send' })).toBeVisible();
    await agentPage.reload();
    await expect(agentPage.getByText('Waiting for Broker Admin approval.', { exact: false })).toBeVisible({ timeout: 30000 });
  } finally {
    await agentContext.close();
    if (id) await db.campaign.delete({ where: { id } });
    await db.$disconnect();
    await request.patch(API + '/admin/modules/campaigns', { headers: admin, data: old });
  }
});
