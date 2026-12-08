import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { MailService } from '../src/core/mail/mail.service';
import { IntegrationNotConfiguredException } from '../src/common/exceptions';
import { ROLE_PERMISSIONS_MARKER, defaultModulePolicies } from '@brokeriq/shared';

describe('Firm invitation API authorization, delivery and preservation', () => {
  let app: INestApplication,
    db: PrismaService,
    auth: AuthService,
    org: string,
    admin: string,
    other: string,
    agent: string,
    subAdmin: string,
    superAdmin: string,
    readOnly: string,
    noSend: string;
  const stamp = randomUUID(),
    sends: { to: string; vars: Record<string, unknown> }[] = [];
  let outcome: 'ACCEPTED' | 'REJECTED' | 'UNCERTAIN' = 'ACCEPTED',
    configured = true;
  const mail = {
    configuration: jest.fn(async () => {
      if (!configured) throw new IntegrationNotConfiguredException('smtp');
      return { key: 'smtp', values: {} };
    }),
    sendTemplateOutcome: jest.fn(async (_key: string, to: string, vars: Record<string, unknown>) => {
      sends.push({ to, vars });
      return outcome;
    }),
    isConfigured: async () => false,
    trySendTemplate: async () => false,
  };
  const http = () => request(app.getHttpServer());
  let ip = 1;
  const headers = (token: string) => ({ Authorization: 'Bearer ' + token, 'X-Forwarded-For': `192.0.2.${(ip++ % 250) + 1}` });
  const create = async (extra: Record<string, unknown> = {}) => {
    const r = await http()
      .post('/api/broker/invites')
      .set(headers(admin))
      .send({ email: `${stamp}@invite.e2e.test`, idempotencyKey: randomUUID(), ...extra })
      .expect(201);
    return r.body;
  };
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue(mail)
      .compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    auth = app.get(AuthService);
    org = (await db.organization.create({ data: { name: 'Isolated invitation manager', slug: `firm-invites-${stamp}` } })).id;
    const actor = async (role: 'BROKER_ADMIN' | 'SUB_BROKER_ADMIN' | 'BROKER_AGENT' | 'SUPER_ADMIN', firm = org, grants?: string[]) => {
      const user = await db.user.create({
        data: {
          name: role,
          email: `${randomUUID()}@invite.e2e.test`,
          role,
          organizationId: firm,
          emailVerified: true,
          ...(grants ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...grants] } : {}),
        },
        include: { organization: true },
      });
      return (await auth.issue(user)).accessToken;
    };
    admin = await actor('BROKER_ADMIN');
    agent = await actor('BROKER_AGENT');
    subAdmin = await actor('SUB_BROKER_ADMIN', org, ['broker_referrals:view', 'broker_referrals:create']);
    superAdmin = await actor('SUPER_ADMIN');
    other = await actor('BROKER_ADMIN', (await db.organization.create({ data: { name: 'Other isolated firm', slug: `other-invites-${stamp}` } })).id);
    readOnly = await actor('BROKER_ADMIN', org, ['broker_referrals:view']);
    noSend = await actor('BROKER_ADMIN', org, ['broker_referrals:view', 'broker_referrals:create', 'broker_referrals:edit', 'broker_referrals:delete']);
    await db.systemSetting.upsert({
      where: { key: 'platform.modules' },
      create: {
        key: 'platform.modules',
        value: { ...defaultModulePolicies(), broker_referrals: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] } },
      },
      update: { value: { ...defaultModulePolicies(), broker_referrals: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] } } },
    });
  });
  afterAll(async () => {
    await db.systemSetting.deleteMany({ where: { key: 'platform.modules' } });
    await app.close();
  });

  it('creates one reviewed 30-day trial invitation without sending or changing firm membership', async () => {
    const before = sends.length,
      row = await create({ maxUses: 2 });
    expect(row.grant).toEqual({ planCode: 'BUSINESS', days: 30, months: 1 });
    expect(row.status).toBe('ACTIVE');
    expect(row.delivery.status).toBe('NOT_SENT');
    expect(sends).toHaveLength(before);
    expect(row.joined).toEqual([]);
    expect(row.link).toContain(encodeURIComponent(row.code));
    expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).createdByOrgId).toBe(org);
    await http().post('/api/broker/invites').set(headers(admin)).send({ grantMonths: 60 }).expect(400);
  });
  it('keeps all manager operations firm-scoped and out of Agent access', async () => {
    const row = await create();
    for (const token of [other, agent]) {
      await http()
        .patch(`/api/broker/invites/${row.id}`)
        .set(headers(token))
        .send({ note: 'Unauthorized' })
        .expect(token === agent ? 403 : 404);
      await http()
        .delete(`/api/broker/invites/${row.id}`)
        .set(headers(token))
        .expect(token === agent ? 403 : 404);
    }
    await http().get('/api/broker/invites').set(headers(agent)).expect(403);
    await http().get('/api/broker/invites').set(headers(subAdmin)).expect(403);
    await http().post('/api/broker/invites').set(headers(subAdmin)).send({}).expect(403);
    await http().get('/api/broker/referrals').set(headers(agent)).expect(200);
    const list = await http().get('/api/broker/invites').set(headers(other)).expect(200);
    expect(list.body.items.some((item: { id: string }) => item.id === row.id)).toBe(false);
    await http().post('/api/broker/invites').set(headers(readOnly)).send({}).expect(403);
    await http().post(`/api/broker/invites/${row.id}/send`).set(headers(noSend)).send({ idempotencyKey: randomUUID() }).expect(403);
  });
  it('deduplicates concurrent create retries and rejects reuse for changed content', async () => {
    const key = randomUUID(),
      body = { idempotencyKey: key, note: 'Same request' };
    const results = await Promise.all([
      http().post('/api/broker/invites').set(headers(admin)).send(body).expect(201),
      http().post('/api/broker/invites').set(headers(admin)).send(body).expect(201),
    ]);
    expect(results[0].body.id).toBe(results[1].body.id);
    await http()
      .post('/api/broker/invites')
      .set(headers(admin))
      .send({ ...body, note: 'Changed' })
      .expect(409);
  });
  it('rejects stale saves, invalid limits and expired extensions without losing old fields', async () => {
    const row = await create({ note: 'Keep this', maxUses: 3 });
    const changed = await http()
      .patch(`/api/broker/invites/${row.id}`)
      .set(headers(admin))
      .send({ expectedUpdatedAt: row.updatedAt, note: 'First save' })
      .expect(200);
    expect(changed.body.maxUses).toBe(3);
    await http().patch(`/api/broker/invites/${row.id}`).set(headers(admin)).send({ expectedUpdatedAt: row.updatedAt, note: 'Stale save' }).expect(409);
    await http()
      .patch(`/api/broker/invites/${row.id}`)
      .set(headers(admin))
      .send({ expiresAt: new Date(Date.now() - 1000).toISOString() })
      .expect(400);
    await db.brokerInvite.update({ where: { id: row.id }, data: { uses: 2 } });
    await http().patch(`/api/broker/invites/${row.id}`).set(headers(admin)).send({ maxUses: 1 }).expect(400);
    expect((await db.brokerInvite.findUniqueOrThrow({ where: { id: row.id } })).note).toBe('First save');
  });
  it('preserves explicit legacy grants, supports SA creation and keeps public preview private', async () => {
    const legacy = await db.brokerInvite.create({
      data: {
        code: `LEGACY-${stamp}`.toUpperCase(),
        createdById: null,
        grantPlanCode: 'BUSINESS',
        grantMonths: 0,
        note: 'Private admin note',
        email: 'private-recipient@e2e.test',
      },
    });
    await http().patch(`/api/admin/broker-invites/${legacy.id}`).set(headers(superAdmin)).send({ note: 'Edited only' }).expect(200);
    const kept = await db.brokerInvite.findUniqueOrThrow({ where: { id: legacy.id } });
    expect(kept.grantMonths).toBe(0);
    expect(kept.grantDays).toBeNull();
    const check = await http().get(`/api/broker-invites/check/${legacy.code}`).expect(200);
    expect(check.body.valid).toBe(true);
    expect(check.body.days).toBeNull();
    expect(JSON.stringify(check.body)).not.toContain('private-recipient');
    expect(JSON.stringify(check.body)).not.toContain('Edited only');
    const row = await http()
      .post('/api/admin/broker-invites')
      .set(headers(superAdmin))
      .send({ grantPlanCode: 'BUSINESS', grantMonths: 12, maxUses: 1 })
      .expect(201);
    expect(row.body.grant.days).toBeNull();
    expect(row.body.grant.months).toBe(12);
  });
  it('records revoke and preserves previously joined firm attribution', async () => {
    const row = await create({ maxUses: 2 });
    const firm = await db.organization.create({
      data: { name: 'Joined isolated firm', slug: `joined-${stamp}`, brokerInviteId: row.id, referredByOrgId: org },
    });
    await http().delete(`/api/broker/invites/${row.id}`).set(headers(admin)).expect(200);
    const list = await http().get('/api/broker/invites').set(headers(admin)).expect(200),
      item = list.body.items.find((i: { id: string }) => i.id === row.id);
    expect(item.status).toBe('REVOKED');
    expect(item.joined[0].id).toBe(firm.id);
    expect(list.body.summary.joined).toBeGreaterThan(0);
    expect((await db.organization.findUniqueOrThrow({ where: { id: firm.id } })).referredByOrgId).toBe(org);
  });
  it('keeps integration-setup errors separate and makes no delivery attempt', async () => {
    const row = await create();
    configured = false;
    try {
      const res = await http().post(`/api/broker/invites/${row.id}/send`).set(headers(admin)).send({ idempotencyKey: randomUUID() }).expect(424);
      expect(res.body.code).toBe('INTEGRATION_NOT_CONFIGURED');
    } finally {
      configured = true;
    }
    expect(await db.brokerInviteDelivery.count({ where: { inviteId: row.id } })).toBe(0);
  });
  it('sends once for concurrent retries and escapes untrusted mail fields', async () => {
    const row = await create();
    await db.brokerInvite.update({ where: { id: row.id }, data: { grantPlanCode: null, code: `<script>${randomUUID()}</script>` } });
    const key = randomUUID(),
      count = sends.length;
    const results = await Promise.all(
      [1, 2].map(() => http().post(`/api/broker/invites/${row.id}/send`).set(headers(admin)).send({ idempotencyKey: key }).expect(201)),
    );
    expect(sends).toHaveLength(count + 1);
    expect(results.some((r) => r.body.delivery.status === 'ACCEPTED')).toBe(true);
    expect(sends.at(-1)!.vars.code).not.toContain('<script>');
    expect(await db.brokerInviteDelivery.count({ where: { inviteId: row.id } })).toBe(1);
    await http().post(`/api/broker/invites/${row.id}/send`).set(headers(admin)).send({ idempotencyKey: key }).expect(201);
    expect(sends).toHaveLength(count + 1);
    await http().post(`/api/broker/invites/${row.id}/send`).set(headers(admin)).send({ idempotencyKey: randomUUID() }).expect(409);
  });
  it('holds uncertain outcomes until audited review, then allows an explicit retry', async () => {
    const row = await create();
    outcome = 'UNCERTAIN';
    const uncertain = await http().post(`/api/broker/invites/${row.id}/send`).set(headers(admin)).send({ idempotencyKey: randomUUID() }).expect(201);
    expect(uncertain.body.delivery.status).toBe('UNCERTAIN');
    await http().post(`/api/broker/invites/${row.id}/send`).set(headers(admin)).send({ idempotencyKey: randomUUID() }).expect(409);
    await http()
      .post(`/api/broker/invites/${row.id}/delivery-review`)
      .set(headers(admin))
      .send({ deliveryId: uncertain.body.delivery.id, outcome: 'FAILED', reason: 'Provider history confirmed no send' })
      .expect(201);
    outcome = 'ACCEPTED';
    const sent = await http().post(`/api/broker/invites/${row.id}/send`).set(headers(admin)).send({ idempotencyKey: randomUUID() }).expect(201);
    expect(sent.body.delivery.status).toBe('ACCEPTED');
    expect(await db.auditLog.count({ where: { entityId: row.id, action: 'broker_invite.email.review' } })).toBe(1);
  });
  it('records definite rejection as retryable and blocks inactive invite sending', async () => {
    const row = await create();
    outcome = 'REJECTED';
    const failed = await http().post(`/api/broker/invites/${row.id}/send`).set(headers(admin)).send({ idempotencyKey: randomUUID() }).expect(201);
    expect(failed.body.delivery.status).toBe('FAILED');
    outcome = 'ACCEPTED';
    await http().post(`/api/broker/invites/${row.id}/send`).set(headers(admin)).send({ idempotencyKey: randomUUID() }).expect(201);
    await http().delete(`/api/broker/invites/${row.id}`).set(headers(admin)).expect(200);
    await http().post(`/api/broker/invites/${row.id}/send`).set(headers(admin)).send({ idempotencyKey: randomUUID() }).expect(409);
  });
});
