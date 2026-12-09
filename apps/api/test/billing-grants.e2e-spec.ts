import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { SubscriptionAccessService } from '../src/core/usage/subscription-access.service';
import { SettingsService } from '../src/core/settings/settings.service';
import { LeadsService } from '../src/modules/leads/leads.service';
import { UsageService } from '../src/core/usage/usage.service';

describe('scheduled plan grants: real PostgreSQL, authorization and fallback', () => {
  let app: INestApplication, db: PrismaService, access: SubscriptionAccessService, usage: UsageService, org: string, other: string;
  let superToken: string, adminToken: string, agentToken: string, actor: any;
  const stamp = randomUUID();
  const input = (extra: any = {}) => ({
    planCode: 'BUSINESS',
    startsAt: new Date(Date.now() - 10000).toISOString(),
    endsAt: new Date(Date.now() + 86400000).toISOString(),
    reason: 'Isolated grant verification',
    idempotencyKey: randomUUID(),
    ...extra,
  });
  const http = () => request(app.getHttpServer());
  const headers = (token: string) => ({ Authorization: `Bearer ${token}`, 'X-Forwarded-For': `198.51.100.${Math.floor(Math.random() * 200) + 1}` });
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    access = app.get(SubscriptionAccessService);
    usage = app.get(UsageService);
    const auth = app.get(AuthService);
    org = (await db.organization.create({ data: { name: 'Isolated billing grant test', slug: `grant-${stamp}` } })).id;
    other = (await db.organization.create({ data: { name: 'Isolated other billing grant test', slug: `grant-other-${stamp}` } })).id;
    const paid = await db.plan.findUniqueOrThrow({ where: { code: 'PRO' } });
    await db.subscription.create({ data: { organizationId: org, planId: paid.id, status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 30 * 86400000) } });
    for (const role of ['SUPER_ADMIN', 'BROKER_ADMIN', 'BROKER_AGENT'] as const) {
      const user = await db.user.create({
        data: { name: role, email: `${role}-${stamp}@billing.e2e.test`, role, organizationId: org, emailVerified: true },
        include: { organization: true },
      });
      const token = (await auth.issue(user)).accessToken;
      if (role === 'SUPER_ADMIN') {
        superToken = token;
        actor = { id: user.id, role, orgId: org, email: user.email };
      } else if (role === 'BROKER_ADMIN') adminToken = token;
      else agentToken = token;
    }
  });
  afterAll(async () => {
    if (db) {
      await db.auditLog.deleteMany({ where: { organizationId: { in: [org, other] } } });
      await db.user.deleteMany({ where: { organizationId: { in: [org, other] } } });
      await db.organization.deleteMany({ where: { id: { in: [org, other] } } });
    }
    await app?.close();
  });
  beforeEach(async () => {
    await db.planGrant.deleteMany({ where: { organizationId: org } });
  });
  it('denies grant mutation to Admin/Agent and anonymous callers', async () => {
    for (const token of [adminToken, agentToken])
      await http().post(`/api/admin/billing/organizations/${org}/grants`).set(headers(token)).send(input()).expect(403);
    await http().post(`/api/admin/billing/organizations/${org}/grants`).send(input()).expect(401);
  });
  it('creates and audits an approved manual grant without changing the paid subscription', async () => {
    const before = await db.subscription.findUnique({ where: { organizationId: org } });
    const result = await http().post(`/api/admin/billing/organizations/${org}/grants`).set(headers(superToken)).send(input()).expect(201);
    expect(result.body.source).toBe('MANUAL');
    expect((await access.resolve(org)).plan.code).toBe('BUSINESS');
    expect(await db.subscription.findUnique({ where: { organizationId: org } })).toEqual(before);
    expect(await db.auditLog.count({ where: { entityId: result.body.id, action: 'billing.grant.create' } })).toBe(1);
  });
  it('serializes repeated grant requests and rejects changed request payloads', async () => {
    const body = input();
    const rows = await Promise.all(Array.from({ length: 6 }, () => access.grant(actor, org, body)));
    expect(new Set(rows.map((x) => x.id)).size).toBe(1);
    await expect(access.grant(actor, org, { ...body, reason: 'Changed request' })).rejects.toThrow('different grant');
  });
  it('uses newest-start downgrade and restores older valid grant when revoked', async () => {
    await access.grant(actor, org, input({ startsAt: new Date(Date.now() - 3600000).toISOString() }));
    const row = await access.grant(actor, org, input({ planCode: 'STARTER', startsAt: new Date(Date.now() - 1000).toISOString() }));
    expect((await usage.limits(org)).plan).toBe('STARTER');
    await access.revoke(actor, org, row.id, 'Review completed', row.revision);
    expect((await usage.limits(org)).plan).toBe('BUSINESS');
  });
  it('rejects cross-firm revocation, stale revision and invalid dates', async () => {
    const row = await access.grant(actor, org, input());
    await expect(access.revoke(actor, other, row.id, 'Wrong firm', row.revision)).rejects.toThrow('not found');
    await expect(access.revoke(actor, org, row.id, 'Stale change', row.revision + 1)).rejects.toThrow('changed');
    await http()
      .post(`/api/admin/billing/organizations/${org}/grants`)
      .set(headers(superToken))
      .send(input({ endsAt: '2000-01-01T00:00:00Z' }))
      .expect(400);
  });
  it('future grants wait for server time and expired grants do not resurrect', async () => {
    const start = new Date(Date.now() + 3600000),
      end = new Date(start.valueOf() + 3600000);
    await access.grant(actor, org, input({ startsAt: start.toISOString(), endsAt: end.toISOString() }));
    expect((await access.resolve(org)).plan.code).toBe('PRO');
    expect((await access.resolve(org, db, start)).plan.code).toBe('BUSINESS');
    expect((await access.resolve(org, db, end)).plan.code).toBe('PRO');
  });
  it('serializes the last manual monthly lead slot and retains inbound enquiries plus existing-record updates', async () => {
    const settings = app.get(SettingsService),
      original = await settings.getAppConfig();
    const prior = await db.subscription.findUniqueOrThrow({ where: { organizationId: org } });
    const cap = await db.plan.create({
      data: { code: `CAP-${stamp}`, name: 'Isolated one-lead limit', priceMonthly: 1, priceYearly: 10, limits: { leadsPerMonth: 1 }, features: [] },
    });
    const admin = await db.user.findFirstOrThrow({ where: { organizationId: org, role: 'BROKER_ADMIN' } });
    const current = { id: admin.id, role: admin.role, email: admin.email, orgId: org };
    try {
      await db.subscription.update({ where: { id: prior.id }, data: { planId: cap.id } });
      await settings.updateAppConfig({ monetization: { ...original.monetization, freeMode: false } });
      const leads = app.get(LeadsService);
      const inputs = [
        { name: 'First limit request', phone: '919800000001', source: 'MANUAL' },
        { name: 'Second limit request', phone: '919800000002', source: 'MANUAL' },
      ];
      const results = await Promise.allSettled(inputs.map((i) => leads.create(i as never, current)));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(failed.reason.getStatus()).toBe(402);
      const inbound = await leads.ingest({ orgId: org, phone: '919800000003', name: 'Preserved inbound enquiry', source: 'WHATSAPP' });
      expect(inbound.isNew).toBe(true);
      const saved = await db.lead.findFirstOrThrow({
        where: { organizationId: org, id: (results.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<any>).value.id },
      });
      await expect(leads.create({ name: saved.name, phone: saved.phone, source: 'MANUAL' } as never, current)).resolves.toBeDefined();
      expect(await db.lead.count({ where: { organizationId: org } })).toBe(2);
    } finally {
      await settings.updateAppConfig({ monetization: original.monetization });
      await db.subscription.update({ where: { id: prior.id }, data: { planId: prior.planId } });
      await db.plan.delete({ where: { id: cap.id } });
    }
  });

  it('shows only plan locks to an Agent and deduplicates a real in-app request for the firm Admin', async () => {
    const settings = app.get(SettingsService),
      original = await settings.getAppConfig();
    const oldPolicies = await db.systemSetting.findUnique({ where: { key: 'platform.modules' } });
    const before = await db.subscription.findUniqueOrThrow({ where: { organizationId: org } }),
      free = await db.plan.findUniqueOrThrow({ where: { code: 'FREE' } });
    try {
      await settings.updateAppConfig({ monetization: { ...original.monetization, freeMode: false } });
      await db.systemSetting.upsert({
        where: { key: 'platform.modules' },
        create: {
          key: 'platform.modules',
          value: {
            billing: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'SUPER_ADMIN'] },
            deals: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] },
          },
        },
        update: {
          value: {
            billing: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'SUPER_ADMIN'] },
            deals: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] },
          },
        },
      });
      await db.subscription.update({ where: { id: before.id }, data: { planId: free.id } });
      const response = await http().get('/api/broker/billing/access').set(headers(agentToken)).expect(200);
      expect(response.body.planCode).toBe('FREE');
      expect(response.body.lockedModules).toContainEqual({ key: 'deals', minimumPlan: 'STARTER' });
      expect(response.body.payments).toBeUndefined();
      await http().get('/api/broker/billing').set(headers(agentToken)).expect(403);
      const first = await http().post('/api/broker/billing/access-requests').set(headers(agentToken)).send({ moduleKey: 'deals' }).expect(201);
      expect(first.body.requested).toBe(true);
      const again = await http().post('/api/broker/billing/access-requests').set(headers(agentToken)).send({ moduleKey: 'deals' }).expect(201);
      expect(again.body.duplicate).toBe(true);
      expect(
        await db.notification.count({ where: { user: { organizationId: org, role: 'BROKER_ADMIN' }, data: { path: ['moduleKey'], equals: 'deals' } } }),
      ).toBe(1);
      await http().post('/api/broker/billing/access-requests').set(headers(agentToken)).send({ moduleKey: 'unknown-private-module' }).expect(404);
    } finally {
      await settings.updateAppConfig({ monetization: original.monetization });
      await db.subscription.update({ where: { id: before.id }, data: { planId: before.planId } });
      if (oldPolicies) await db.systemSetting.update({ where: { id: oldPolicies.id }, data: { value: oldPolicies.value as never } });
      else await db.systemSetting.deleteMany({ where: { key: 'platform.modules' } });
    }
  });
});
