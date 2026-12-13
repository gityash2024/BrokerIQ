import { expect, test } from '@playwright/test';
import { API, createBrokerFixture } from './fixtures';
import { defaultRoleModuleGrants } from '@brokeriq/shared';
import { resolve } from 'node:path';

test('Team & Agents compact hierarchy review renders long roles without overflow', async ({ page, request }) => {
  const broker = await createBrokerFixture(request);
  const admin = broker.session;
  const password = 'TeamReview123!';
  const memberIds: string[] = [];
  const members = [
    { name: 'Long Name Sub Broker Administrator', email: `sub-admin.${Date.now()}@e2e.test`, role: 'SUB_BROKER_ADMIN' },
    { name: 'Team Reviewer With A Longer Display Name', email: `long-agent.${Date.now()}@e2e.test`, role: 'BROKER_AGENT' },
  ];
  for (const identity of members) {
    const invite = await request.post(API + '/broker/team/invite', {
      headers: { Authorization: `Bearer ${admin.accessToken}` },
      data: {
        ...identity,
        ...(identity.role === 'SUB_BROKER_ADMIN'
          ? { delegatedPermissions: defaultRoleModuleGrants(undefined, identity.role) }
          : { rolePermissions: defaultRoleModuleGrants(undefined, identity.role) }),
      },
    });
    expect(invite.status(), await invite.text()).toBe(201);
    const token = (await invite.json()).link.split('/').pop();
    const registered = await request.post(API + '/auth/register', { data: { ...identity, password, accountType: 'USER' } });
    expect(registered.status(), await registered.text()).toBe(201);
    const account = await registered.json();
    const accepted = await request.post(API + '/invites/' + token + '/accept', {
      headers: { Authorization: `Bearer ${account.accessToken}` },
      data: {},
    });
    expect(accepted.status(), await accepted.text()).toBe(201);
    memberIds.push((await accepted.json()).user.id);
  }

  await page.addInitScript((session) => {
    localStorage.setItem('biq.auth', JSON.stringify(session));
    localStorage.setItem('biq.lang', 'en');
    localStorage.setItem('biq.lang.prompted', '1');
    document.cookie = `biq_role=${session.user.role};path=/`;
    for (const key of ['team', 'workspace', 'broker']) localStorage.setItem(`biq.tour.v1:${session.user.id}:${session.user.role}:${key}`, 'done');
  }, admin);

  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/broker/team');
    await expect(page.getByRole('heading', { name: 'Team & Agents', exact: true })).toBeVisible();
    await expect(page.locator('.team-roster-table').getByText('Long Name Sub Broker Administrator', { exact: true }).first()).toBeVisible();
    await expect(page.locator('.team-role-cell').filter({ hasText: 'Sub-Broker Admin' }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    const cards = page.locator('.team-roster-table tbody tr');
    for (const card of await cards.all()) {
      const bounds = await card.boundingBox();
      for (const badge of await card.locator('.team-role-cell > .inline-flex').all()) {
        const badgeBounds = await badge.boundingBox();
        expect(badgeBounds!.x).toBeGreaterThanOrEqual(bounds!.x);
        expect(badgeBounds!.x + badgeBounds!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
      }
    }
    await page.evaluate(() => document.fonts.ready);
    const evidence = (name: string) => resolve('../../docs/launch-completion/20261207/evidence/team-agents', name);
    await page.screenshot({ path: evidence(`team-web-${viewport.width}.png`), fullPage: true, animations: 'disabled' });
    await page.goto('/broker/team/' + memberIds[0]);
    await expect(page.getByText('Long Name Sub Broker Administrator', { exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: evidence(`team-detail-web-${viewport.width}.png`), animations: 'disabled' });
    await page.goto('/broker/team/' + memberIds[0] + '/permissions');
    await expect(page.getByRole('button', { name: 'Save permissions', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: evidence(`team-permissions-web-${viewport.width}.png`), animations: 'disabled' });
  }
});
