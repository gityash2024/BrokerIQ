import request from 'supertest';
import { InventoryClientLinksService } from '../src/modules/inventory/inventory-client-links.service';
import { randomUUID } from 'node:crypto';
import { AuthService } from '../src/modules/auth/auth.service';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { ModulesService } from '../src/core/features/modules.service';
import { SettingsService } from '../src/core/settings/settings.service';
import { WhatsAppService } from '../src/modules/whatsapp/whatsapp.service';
import { istDay, signId } from '../src/common/utils';
import { MailService } from '../src/core/mail/mail.service';
import type { RequestUser } from '../src/common/decorators';

/** Isolated PostgreSQL; mail is intercepted before any provider transport. */
describe('Campaign lifecycle and interruption boundaries', () => {
  let app: INestApplication, db: PrismaService, svc: CampaignsService, actor: RequestUser, org: string;
  let previousRuntimePolicy: unknown;
  let outboundBodies: string[] = [];
  let delivered: string[] = [],
    duringSend: (() => Promise<void>) | undefined;
  const stamp = Date.now().toString(36);
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    svc = app.get(CampaignsService);
    if (process.env.BROKER_FIRST === 'true') {
      const modules = app.get(ModulesService);
      previousRuntimePolicy = (await modules.all()).campaigns;
      await modules.save(
        'campaigns',
        { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] },
        { id: 'isolated-campaign-policy', role: 'SUPER_ADMIN', orgId: null, email: 'isolated@e2e.test' },
      );
    }
    org = (await db.organization.create({ data: { name: 'Campaign isolated lifecycle', slug: 'campaign-life-' + stamp, onboarded: true } })).id;
    const u = await db.user.create({
      data: { role: 'BROKER_ADMIN', organizationId: org, name: 'Campaign reviewer', email: 'campaign-life-' + stamp + '@e2e.test' },
    });
    actor = { id: u.id, role: 'BROKER_ADMIN', orgId: org, email: u.email! };
    jest.spyOn(app.get(MailService), 'configuration').mockResolvedValue({ key: 'smtp', values: { fromEmail: 'campaigns@e2e.test' } });
    jest.spyOn(app.get(MailService), 'send').mockImplementation(async (message) => {
      if (!String(message.html).includes('/public/unsubscribe/')) throw Error('Unexpected non-campaign transport');
      delivered.push(String(message.to));
      outboundBodies.push(String(message.html));
      const callback = duringSend;
      duringSend = undefined;
      if (callback) await callback();
    });
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    if (previousRuntimePolicy)
      await app.get(ModulesService).save('campaigns', previousRuntimePolicy, { id: actor.id, role: 'SUPER_ADMIN', orgId: null, email: 'isolated@e2e.test' });
    await app?.close();
  });
  beforeEach(() => {
    delivered = [];
    outboundBodies = [];
    duringSend = undefined;
  });
  async function draft(count = 2) {
    const tag = stamp + '-' + Math.random().toString(36).slice(2);
    const leads = [];
    for (let n = 0; n < count; n++)
      leads.push(
        await db.lead.create({
          data: {
            organizationId: org,
            name: 'Campaign recipient ' + n,
            phone: '97' + String(Date.now() + n).slice(-8),
            email: tag + n + '@e2e.test',
            tags: [tag],
            score: 100 - n,
          },
        }),
      );
    const campaign = await svc.create(org, actor.id, {
      name: 'Lifecycle review',
      channel: 'EMAIL',
      segment: { tags: [tag] },
      params: [],
      emailSubject: 'Review',
      emailBody: 'Hello {name}',
    });
    return { campaign, leads };
  }
  it('concurrent start reuses one recipient snapshot and start time', async () => {
    const { campaign } = await draft();
    const outcomes = await Promise.all([svc.start(actor, org, campaign.id), svc.start(actor, org, campaign.id)]);
    expect(outcomes.every((c) => c.status === 'RUNNING')).toBe(true);
    expect(await db.campaignRecipient.count({ where: { campaignId: campaign.id } })).toBe(2);
    expect(await db.auditLog.count({ where: { entityId: campaign.id, action: 'campaign.start' } })).toBe(1);
  });
  it('overlapping worker batches deliver each recipient at most once', async () => {
    const { campaign } = await draft();
    await svc.start(actor, org, campaign.id);
    await Promise.all([svc.runBatch(campaign.id), svc.runBatch(campaign.id)]);
    expect(delivered).toHaveLength(2);
    expect(new Set(delivered).size).toBe(2);
    expect((await db.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).sent).toBe(2);
  });
  it('cancellation inside a delivery stops the remaining batch without counter duplication', async () => {
    const { campaign } = await draft();
    await svc.start(actor, org, campaign.id);
    duringSend = async () => {
      await svc.cancel(org, campaign.id, actor);
    };
    await svc.runBatch(campaign.id);
    expect(delivered).toHaveLength(1);
    expect(await db.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).toMatchObject({ status: 'CANCELLED', sent: 1, skipped: 1 });
  });
  it('STOP received after batch selection is honored before the next provider send', async () => {
    const { campaign, leads } = await draft();
    await svc.start(actor, org, campaign.id);
    duringSend = async () => {
      await db.lead.update({ where: { id: leads[1].id }, data: { optedOutAt: new Date() } });
    };
    await svc.runBatch(campaign.id);
    expect(delivered).toEqual([leads[0].email]);
  });

  it('skips a changed recipient address and leaves the rest of the snapshot eligible', async () => {
    const { campaign, leads } = await draft();
    await svc.start(actor, org, campaign.id);
    await db.lead.update({ where: { id: leads[0].id }, data: { email: 'replacement-' + stamp + '@e2e.test' } });
    await svc.runBatch(campaign.id);
    expect(delivered).toEqual([leads[1].email]);
    expect(await db.campaignRecipient.findFirst({ where: { campaignId: campaign.id, leadId: leads[0].id } })).toMatchObject({ status: 'SKIPPED' });
  });
  it('schedules without sending early; repeated pause/resume retains one audience', async () => {
    const { campaign } = await draft();
    await db.campaign.update({ where: { id: campaign.id }, data: { scheduledAt: new Date(Date.now() + 86400000) } });
    expect((await svc.start(actor, org, campaign.id)).status).toBe('SCHEDULED');
    await svc.runBatch(campaign.id);
    expect(delivered).toHaveLength(0);
    await Promise.all([svc.pause(org, campaign.id, actor), svc.pause(org, campaign.id, actor)]);
    await Promise.all([svc.resume(org, campaign.id, actor), svc.resume(org, campaign.id, actor)]);
    expect(await db.campaignRecipient.count({ where: { campaignId: campaign.id } })).toBe(2);
    expect(await db.job.count({ where: { type: 'campaign.batch', status: 'PENDING', payload: { path: ['campaignId'], equals: campaign.id } } })).toBe(1);
    await db.campaign.update({ where: { id: campaign.id }, data: { scheduledAt: new Date(Date.now() - 1000) } });
    await svc.runBatch(campaign.id);
    expect(delivered).toHaveLength(2);
  });
  it('pause during a send leaves later recipients pending and resumes without resending', async () => {
    const { campaign } = await draft();
    await svc.start(actor, org, campaign.id);
    duringSend = async () => {
      await svc.pause(org, campaign.id, actor);
    };
    await svc.runBatch(campaign.id);
    expect(delivered).toHaveLength(1);
    expect(await db.campaignRecipient.count({ where: { campaignId: campaign.id, status: 'PENDING' } })).toBe(1);
    await svc.resume(org, campaign.id, actor);
    await svc.runBatch(campaign.id);
    expect(delivered).toHaveLength(2);
    expect(new Set(delivered).size).toBe(2);
  });
  it('creator permission loss pauses before the next send and preserves pending recipients', async () => {
    const { campaign } = await draft();
    await svc.start(actor, org, campaign.id);
    duringSend = async () => {
      await db.user.update({ where: { id: actor.id }, data: { role: 'BROKER_AGENT' } });
    };
    try {
      await svc.runBatch(campaign.id);
      expect(delivered).toHaveLength(1);
      expect((await db.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).status).toBe('PAUSED');
      expect(await db.campaignRecipient.count({ where: { campaignId: campaign.id, status: 'PENDING' } })).toBe(1);
      await expect(svc.resume(org, campaign.id, actor)).rejects.toThrow();
    } finally {
      await db.user.update({ where: { id: actor.id }, data: { role: 'BROKER_ADMIN' } });
    }
    await svc.resume(org, campaign.id, actor);
    await svc.runBatch(campaign.id);
    expect(delivered).toHaveLength(2);
  });
  it('an interrupted provider claim becomes review-required and is never resent automatically', async () => {
    const { campaign } = await draft(1);
    await svc.start(actor, org, campaign.id);
    await db.campaignRecipient.updateMany({ where: { campaignId: campaign.id }, data: { status: 'SENDING', claimedAt: new Date(Date.now() - 11 * 60000) } });
    await svc.runBatch(campaign.id);
    await svc.runBatch(campaign.id);
    expect(delivered).toHaveLength(0);
    expect((await db.campaignRecipient.findFirstOrThrow({ where: { campaignId: campaign.id } })).status).toBe('REVIEW');
    expect(await db.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).toMatchObject({ status: 'DONE', failed: 1 });
  });
  it('recipient snapshot and RUNNING state roll back if durable enqueue fails', async () => {
    const { campaign } = await draft(1);
    await db.job.create({ data: { type: 'campaign.batch', payload: { campaignId: campaign.id }, key: 'campaign:' + campaign.id } });
    await expect(svc.start(actor, org, campaign.id)).rejects.toThrow();
    expect((await db.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).status).toBe('DRAFT');
    expect(await db.campaignRecipient.count({ where: { campaignId: campaign.id } })).toBe(0);
  });
  it('daily email reservations cannot overshoot the firm limit across campaigns', async () => {
    const period = istDay(),
      where = { organizationId_metric_period: { organizationId: org, metric: 'campaign-email-day', period } };
    await db.usageCounter.upsert({ where, create: { organizationId: org, metric: 'campaign-email-day', period, count: 199 }, update: { count: 199 } });
    const a = await draft(1),
      b = await draft(1);
    await svc.start(actor, org, a.campaign.id);
    await svc.start(actor, org, b.campaign.id);
    await Promise.all([svc.runBatch(a.campaign.id), svc.runBatch(b.campaign.id)]);
    expect(delivered).toHaveLength(1);
    expect((await db.usageCounter.findUniqueOrThrow({ where })).count).toBe(200);
    await db.usageCounter.update({ where, data: { count: 0 } });
  });
  it('concurrent unsubscribe taps create one opt-out activity and block future delivery', async () => {
    const { campaign, leads } = await draft(1),
      token = signId('unsub', leads[0].id);
    await Promise.all([svc.unsubscribe(token), svc.unsubscribe(token), svc.unsubscribe(token)]);
    expect(await db.activity.count({ where: { leadId: leads[0].id, content: '🔕 Lead ने campaign emails unsubscribe किए' } })).toBe(1);
    await expect(svc.start(actor, org, campaign.id)).rejects.toThrow();
    await expect(svc.unsubscribe(token + 'x')).rejects.toThrow();
  });
  it('retains purpose-signed public opt-out when Campaigns is disabled', async () => {
    const { leads } = await draft(1);
    const modules = app.get(ModulesService);
    const previous = (await modules.all()).campaigns;
    const admin = { ...actor, role: 'SUPER_ADMIN' as const };
    await modules.save('campaigns', { state: 'HIDDEN', roles: ['BROKER_ADMIN'] }, admin);
    try {
      const http = request(app.getHttpServer());
      const token = signId('unsub', leads[0].id);
      const response = await http.get('/api/public/unsubscribe/' + token).expect(200);
      expect(response.headers['cache-control']).toContain('no-store');
      expect((await db.lead.findUniqueOrThrow({ where: { id: leads[0].id } })).optedOutAt).not.toBeNull();
      await http.get('/api/public/unsubscribe/' + signId('another-purpose', leads[0].id)).expect(404);
      await http.post('/api/public/unsubscribe/' + token).expect(404);
    } finally {
      await modules.save('campaigns', previous, admin);
    }
  });
  it('requires a currently approved template and the exact body parameters', async () => {
    const { campaign } = await draft(1),
      settings = app.get(SettingsService),
      resolve = settings.resolve.bind(settings);
    const spy = jest
      .spyOn(settings, 'resolve')
      .mockImplementation(async (key, orgId) =>
        key === 'whatsapp' ? { phoneNumberId: 'isolated-no-provider', accessToken: 'isolated-no-provider' } : resolve(key, orgId),
      );
    const tpl = await db.whatsAppTemplate.create({
      data: { organizationId: org, name: 'campaign_body_' + stamp, language: 'en', body: 'Hello {{1}}, {{2}}', status: null },
    });
    try {
      await db.campaign.update({ where: { id: campaign.id }, data: { channel: 'WHATSAPP', templateName: tpl.name, templateLanguage: 'en', params: [] } });
      await expect(svc.start(actor, org, campaign.id)).rejects.toThrow('Approved');
      await db.whatsAppTemplate.update({ where: { id: tpl.id }, data: { status: 'APPROVED' } });
      await expect(svc.start(actor, org, campaign.id)).rejects.toThrow('parameters');
      await db.campaign.update({ where: { id: campaign.id }, data: { params: ['{name}', 'Sector 46'], paidBudgetPaise: 1000, paidUnitPaise: 100 } });
      expect((await svc.start(actor, org, campaign.id, { paidBudgetConfirmed: true })).status).toBe('RUNNING');
      const wa = jest.spyOn(app.get(WhatsAppService), 'send').mockResolvedValue({} as never);
      await db.whatsAppTemplate.update({ where: { id: tpl.id }, data: { status: 'REJECTED' } });
      await svc.runBatch(campaign.id);
      expect(wa).not.toHaveBeenCalled();
      wa.mockRestore();
    } finally {
      spy.mockRestore();
    }
  });
  it('keeps firm isolation, Agent denial, view-only grants and platform oversight intact', async () => {
    const { campaign } = await draft(1),
      http = request(app.getHttpServer());
    const issue = async (id: string) => {
      const u = await db.user.findUniqueOrThrow({ where: { id }, include: { organization: true } });
      return { Authorization: 'Bearer ' + (await app.get(AuthService).issue(u)).accessToken };
    };
    const agent = await db.user.create({
      data: { name: 'Campaign agent', role: 'BROKER_AGENT', organizationId: org, email: 'campaign-agent-' + stamp + '@e2e.test' },
    });
    const viewer = await db.user.create({
      data: {
        name: 'Campaign view-only admin',
        role: 'BROKER_ADMIN',
        organizationId: org,
        email: 'campaign-view-' + stamp + '@e2e.test',
        delegatedPermissions: ['$role-permissions', 'campaigns:view'],
      },
    });
    const otherOrg = await db.organization.create({ data: { name: 'Campaign foreign isolation', slug: 'campaign-foreign-' + stamp, onboarded: true } });
    const foreign = await db.user.create({
      data: { name: 'Campaign foreign', role: 'BROKER_ADMIN', organizationId: otherOrg.id, email: 'campaign-foreign-' + stamp + '@e2e.test' },
    });
    const platform = await db.user.create({ data: { name: 'Campaign oversight', role: 'SUPER_ADMIN', email: 'campaign-platform-' + stamp + '@e2e.test' } });
    const a = await issue(actor.id),
      ag = await issue(agent.id),
      v = await issue(viewer.id),
      f = await issue(foreign.id),
      p = await issue(platform.id);
    await http
      .get('/api/broker/campaigns/' + campaign.id)
      .set(a)
      .expect(200);
    await http
      .get('/api/broker/campaigns/' + campaign.id)
      .set(ag)
      .expect(404);
    await http
      .get('/api/broker/campaigns/' + campaign.id)
      .set(f)
      .expect(404);
    await http
      .post('/api/broker/campaigns/' + campaign.id + '/cancel')
      .set(f)
      .expect(404);
    await http
      .get('/api/broker/campaigns/' + campaign.id)
      .set(v)
      .expect(200);
    await http
      .post('/api/broker/campaigns/' + campaign.id + '/start')
      .set(v)
      .expect(403);
    await http.get('/api/admin/campaigns').set(p).expect(200);
    await http.get('/api/admin/campaigns?status=BAD').set(p).expect(400);
    await http.get('/api/admin/campaigns').set(a).expect(403);
    const link = await http.get(
      '/api/public/unsubscribe/' + signId('unsub', (await db.campaignRecipient.findFirst({ where: { campaignId: campaign.id } }))?.leadId ?? 'not-a-lead'),
    );
    expect(link.headers['cache-control']).toContain('no-store');
  });
  it('caps the approved audience and attaches only the reviewed private property link', async () => {
    const item = await db.inventoryItem.create({
      data: {
        organizationId: org,
        createdById: actor.id,
        sector: 'Sector 46',
        houseNo: 'PRIVATE-CAMPAIGN-UNIT',
        ownerName: 'PRIVATE-CAMPAIGN-OWNER',
        ownerPhone: '+919700007123',
        bhk: 2,
        monthlyRent: 42000,
        purpose: 'RENT',
        availability: 'AVAILABLE',
        status: 'ACTIVE',
        details: { propertyGrade: 'A—Luxury', tenantTypes: ['FAMILY'] },
        photoUrls: [],
        videoUrls: [],
      },
    });
    const link = await app
      .get(InventoryClientLinksService)
      .create({ properties: [{ id: item.id, expectedRevision: item.revision }], mediaMode: 'DETAILS', validityDays: 7, clientMutationId: randomUUID() }, actor);
    const preview = await svc.previewPropertyLink(link.id, actor);
    for (const secret of ['PRIVATE-CAMPAIGN', '9700007123', 'FAMILY', 'Luxury']) expect(JSON.stringify(preview)).not.toContain(secret);
    const { campaign } = await draft(2);
    await svc.update(
      org,
      campaign.id,
      {
        name: 'Reviewed properties',
        channel: 'EMAIL',
        segment: campaign.segment as any,
        params: [],
        emailSubject: 'Selected properties',
        emailBody: 'Hello {name}',
        clientLinkId: link.id,
        recipientLimit: 1,
      },
      actor.id,
    );
    expect((await svc.start(actor, org, campaign.id)).total).toBe(1);
    await svc.runBatch(campaign.id);
    expect(delivered).toHaveLength(1);
    expect(outboundBodies[0]).toContain('/client-properties/' + link.id);
    expect(outboundBodies[0]).not.toContain('FAMILY');
    expect(outboundBodies[0]).not.toContain('Luxury');
    const next = await draft(2);
    await db.campaign.update({ where: { id: next.campaign.id }, data: { clientLinkId: link.id } });
    await svc.start(actor, org, next.campaign.id);
    delivered = [];
    duringSend = async () => {
      await app.get(InventoryClientLinksService).revoke(link.id, actor);
    };
    await svc.runBatch(next.campaign.id);
    expect(delivered).toHaveLength(1);
    expect((await db.campaign.findUniqueOrThrow({ where: { id: next.campaign.id } })).status).toBe('PAUSED');
    expect(await db.campaignRecipient.count({ where: { campaignId: next.campaign.id, status: 'PENDING' } })).toBe(1);
    await expect(svc.resume(org, next.campaign.id, actor)).rejects.toThrow();
  });
  it('fresh draft editing rejects a stale editor without overwriting the newer change', async () => {
    const { campaign } = await draft(1);
    await db.campaign.update({ where: { id: campaign.id }, data: { updatedAt: new Date(Date.now() - 10000) } });
    const before = await svc.get(org, campaign.id);
    const input = {
      name: 'First reviewed edit',
      channel: 'EMAIL' as const,
      segment: campaign.segment as any,
      params: [],
      emailSubject: 'Hello',
      emailBody: 'Body',
      expectedUpdatedAt: before.updatedAt.toISOString(),
    };
    await svc.update(org, campaign.id, input, actor.id);
    await expect(svc.update(org, campaign.id, { ...input, name: 'Stale second editor' }, actor.id)).rejects.toThrow('draft changed');
    expect((await svc.get(org, campaign.id)).name).toBe('First reviewed edit');
  });
  it('uses explicit Sub-Broker Admin campaign grants, retains its audit identity and pauses on revocation', async () => {
    const modules = app.get(ModulesService),
      old = (await modules.all()).campaigns;
    await modules.save('campaigns', { state: 'ACTIVE', roles: ['BROKER_ADMIN'] }, { ...actor, role: 'SUPER_ADMIN' });
    try {
      const sub = await db.user.create({
        data: {
          name: 'Campaign delegated admin',
          role: 'SUB_BROKER_ADMIN',
          organizationId: org,
          email: 'campaign-sub-' + stamp + '@e2e.test',
          delegatedPermissions: ['campaigns:view', 'campaigns:create', 'campaigns:edit', 'campaigns:delete'],
        },
        include: { organization: true },
      });
      const headers = { Authorization: 'Bearer ' + (await app.get(AuthService).issue(sub)).accessToken },
        http = request(app.getHttpServer());
      const { campaign } = await draft(1);
      const created = await http
        .post('/api/broker/campaigns')
        .set(headers)
        .send({ name: 'Delegated campaign', channel: 'EMAIL', segment: campaign.segment, emailSubject: 'Hello', emailBody: 'Review' })
        .expect(201);
      await http
        .get('/api/broker/campaigns/' + created.body.id)
        .set(headers)
        .expect(200);
      await http
        .post('/api/broker/campaigns/' + created.body.id + '/start')
        .set(headers)
        .expect(201);
      expect(await db.auditLog.findFirst({ where: { entityId: created.body.id, action: 'campaign.start' } })).toMatchObject({
        actorId: sub.id,
        actorRole: 'SUB_BROKER_ADMIN',
      });
      await db.user.update({ where: { id: sub.id }, data: { delegatedPermissions: ['campaigns:view'] } });
      await svc.runBatch(created.body.id);
      expect(delivered).toHaveLength(0);
      expect((await svc.get(org, created.body.id)).status).toBe('PAUSED');
      await http
        .post('/api/broker/campaigns')
        .set(headers)
        .send({ name: 'Blocked draft', channel: 'EMAIL', segment: {}, emailSubject: 'Hello', emailBody: 'Body' })
        .expect(403);
    } finally {
      await modules.save('campaigns', old, { ...actor, role: 'SUPER_ADMIN' });
    }
  });
  it('Agent drafts require Admin approval and never expand beyond the Agent assigned-lead audience', async () => {
    const agent = await db.user.create({
      data: { name: 'Campaign author agent', role: 'BROKER_AGENT', organizationId: org, email: 'campaign-author-' + stamp + '@e2e.test' },
      include: { organization: true },
    });
    const token = (await app.get(AuthService).issue(agent)).accessToken,
      http = request(app.getHttpServer()),
      headers = { Authorization: 'Bearer ' + token };
    const { campaign, leads } = await draft(3);
    await db.lead.updateMany({ where: { id: { in: leads.slice(0, 2).map((l) => l.id) } }, data: { assignedToId: agent.id } });
    const preview = await http.post('/api/broker/campaigns/preview').set(headers).send({ segment: campaign.segment }).expect(201);
    expect(preview.body.total).toBe(2);
    const made = await http
      .post('/api/broker/campaigns')
      .set(headers)
      .send({ name: 'Agent draft for review', channel: 'EMAIL', segment: campaign.segment, emailSubject: 'Hello', emailBody: 'Review only' })
      .expect(201);
    expect(made.body).toMatchObject({ status: 'DRAFT', audienceOwnerId: agent.id, approvedById: null });
    const list = await http.get('/api/broker/campaigns').set(headers).expect(200);
    expect(list.body.every((c: any) => c.createdById === agent.id)).toBe(true);
    await http
      .get('/api/broker/campaigns/' + campaign.id)
      .set(headers)
      .expect(404);
    await http
      .patch('/api/broker/campaigns/' + campaign.id)
      .set(headers)
      .send({ name: 'Other admin draft', channel: 'EMAIL', segment: {}, emailSubject: 'Hello', emailBody: 'Body' })
      .expect(404);
    await http
      .post('/api/broker/campaigns/' + made.body.id + '/start')
      .set(headers)
      .expect(403);
    const adminPreview = await svc.preview(org, campaign.segment as any, actor, made.body.id);
    expect(adminPreview.total).toBe(2);
    const approved = await svc.start(actor, org, made.body.id);
    expect(approved).toMatchObject({ approvedById: actor.id, total: 2 });
    await db.lead.update({ where: { id: leads[0].id }, data: { assignedToId: actor.id } });
    await svc.runBatch(made.body.id);
    await svc.runBatch(made.body.id);
    expect(delivered).toEqual([leads[1].email]);
    expect(await db.activity.count({ where: { leadId: leads[1].id, meta: { path: ['campaignId'], equals: made.body.id } } })).toBe(1);
    const own = await http
      .get('/api/broker/campaigns/' + made.body.id)
      .set(headers)
      .expect(200);
    expect(own.body.recipients.total).toBe(1);
    expect(JSON.stringify(own.body.recipients)).not.toContain(leads[0].email);
  });
  it('grants a specific Agent draft, expires on an edit or sender change and allows a broker to revoke scheduled sending', async () => {
    const agent = await db.user.create({
      data: { name: 'Authorized campaign agent', role: 'BROKER_AGENT', organizationId: org, email: 'campaign-authorized-' + stamp + '@e2e.test' },
      include: { organization: true },
    });
    const { campaign, leads } = await draft(2);
    await db.lead.update({ where: { id: leads[0].id }, data: { assignedToId: agent.id } });
    const input = {
      name: 'Scoped Agent permission',
      channel: 'EMAIL' as const,
      segment: campaign.segment as Record<string, string[]>,
      emailSubject: 'Approved subject',
      emailBody: 'Approved content',
      params: [],
      scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
    };
    const c = await svc.create(org, agent.id, input);
    const another = await svc.create(org, agent.id, input);
    const http = request(app.getHttpServer());
    const auth = async (id: string) => {
      const user = await db.user.findUniqueOrThrow({ where: { id }, include: { organization: true } });
      return { Authorization: 'Bearer ' + (await app.get(AuthService).issue(user)).accessToken };
    };
    const agentHeaders = await auth(agent.id);
    const adminHeaders = await auth(actor.id);
    const url = '/api/broker/campaigns/' + c.id;
    const grantPath = url + '/agent-grant';
    await http.post(grantPath).set(agentHeaders).send({ expectedUpdatedAt: c.updatedAt }).expect(403);
    await http.post(grantPath).set(adminHeaders).send({}).expect(409);
    const approved = await http.post(grantPath).set(adminHeaders).send({ expectedUpdatedAt: c.updatedAt }).expect(201);
    expect(approved.body).toMatchObject({ status: 'DRAFT', agentGrantById: actor.id, total: 0 });
    await http
      .post('/api/broker/campaigns/' + another.id + '/start')
      .set(agentHeaders)
      .send({ expectedUpdatedAt: another.updatedAt })
      .expect(403);
    const changed = await svc.update(org, c.id, { ...input, emailBody: 'Revised content' }, agent.id);
    expect(changed.agentGrantById).toBeNull();
    await http
      .post(url + '/start')
      .set(agentHeaders)
      .send({ expectedUpdatedAt: changed.updatedAt })
      .expect(403);
    const second = await http.post(grantPath).set(adminHeaders).send({ expectedUpdatedAt: changed.updatedAt }).expect(201);
    jest.mocked(app.get(MailService).configuration).mockResolvedValueOnce({ key: 'smtp', values: { fromEmail: 'rotated@e2e.test' } });
    await http
      .post(url + '/start')
      .set(agentHeaders)
      .send({ expectedUpdatedAt: second.body.updatedAt })
      .expect(409);
    const started = await http
      .post(url + '/start')
      .set(agentHeaders)
      .send({ expectedUpdatedAt: second.body.updatedAt })
      .expect(201);
    expect(started.body).toMatchObject({ status: 'SCHEDULED', agentDispatched: true, approvedById: actor.id, total: 1 });
    expect(started.body.recipients.items.map((row: { leadId: string }) => row.leadId)).toEqual([leads[0].id]);
    expect(await db.auditLog.findFirst({ where: { entityId: c.id, action: 'campaign.start' } })).toMatchObject({ actorId: agent.id });
    await http.delete(grantPath).set(adminHeaders).expect(200);
    await svc.runBatch(c.id);
    expect(delivered).toEqual([]);
    expect((await db.campaign.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('PAUSED');
    await expect(svc.resume(org, c.id, actor)).rejects.toThrow('Broker Admin permission');
  });

  it('requires explicit paid approval and atomically reserves only the approved WhatsApp attempt allowance', async () => {
    const { campaign } = await draft(2),
      settings = app.get(SettingsService),
      resolve = settings.resolve.bind(settings);
    const spy = jest
      .spyOn(settings, 'resolve')
      .mockImplementation(async (key, orgId) =>
        key === 'whatsapp' ? { phoneNumberId: 'isolated-allowance', accessToken: 'isolated-no-provider' } : resolve(key, orgId),
      );
    const tpl = await db.whatsAppTemplate.create({
      data: { organizationId: org, name: 'paid_allowance_' + stamp, language: 'en', body: 'Hello', status: 'APPROVED' },
    });
    const send = jest.spyOn(app.get(WhatsAppService), 'send').mockResolvedValue({} as never);
    try {
      await db.campaign.update({
        where: { id: campaign.id },
        data: { channel: 'WHATSAPP', templateName: tpl.name, templateLanguage: 'en', params: [], paidBudgetPaise: 100, paidUnitPaise: 100 },
      });
      await expect(svc.start(actor, org, campaign.id)).rejects.toThrow('Approve a WhatsApp budget');
      await expect(svc.start(actor, org, campaign.id, { paidBudgetConfirmed: true })).rejects.toThrow('sufficient');
      expect(await db.campaignRecipient.count({ where: { campaignId: campaign.id } })).toBe(0);
      expect(send).not.toHaveBeenCalled();
      await db.campaign.update({ where: { id: campaign.id }, data: { recipientLimit: 1 } });
      await svc.start(actor, org, campaign.id, { paidBudgetConfirmed: true });
      await Promise.all([svc.runBatch(campaign.id), svc.runBatch(campaign.id)]);
      expect(send).toHaveBeenCalledTimes(1);
      expect((await svc.get(org, campaign.id)).paidReservedPaise).toBe(100);
      expect(await db.auditLog.findFirst({ where: { entityId: campaign.id, action: 'campaign.start' } })).toMatchObject({
        meta: expect.objectContaining({ paidBudgetConfirmed: true, paidBudgetPaise: 100, paidUnitPaise: 100 }),
      });
    } finally {
      spy.mockRestore();
      send.mockRestore();
    }
  });

  it('constrains an approved Agent WhatsApp send to its assigned lead, phone snapshot and reviewed allowance', async () => {
    const { campaign, leads } = await draft(3);
    const author = await db.user.create({
      data: { name: 'WhatsApp campaign agent', role: 'BROKER_AGENT', organizationId: org, email: 'campaign-paid-' + stamp + '@e2e.test' },
    });
    await db.lead.updateMany({ where: { id: { in: [leads[0].id, leads[1].id] } }, data: { assignedToId: author.id } });
    const agent: RequestUser = { id: author.id, role: 'BROKER_AGENT', orgId: org, email: author.email! };
    const tpl = await db.whatsAppTemplate.create({
      data: { organizationId: org, name: 'agent_allowance_' + stamp, language: 'en', body: 'Hello', status: 'APPROVED' },
    });
    const c = await svc.create(org, agent.id, {
      name: 'Paid scoped draft',
      channel: 'WHATSAPP',
      templateName: tpl.name,
      segment: campaign.segment as Record<string, string[]>,
      params: [],
      paidBudgetPaise: 200,
      paidUnitPaise: 100,
    });
    const wa = app.get(WhatsAppService);
    const send = jest.spyOn(wa, 'send').mockResolvedValue({} as never);
    const senderIdentity = jest.spyOn(wa, 'organizationSenderIdentity').mockResolvedValue('isolated-agent-wa-sender');
    const settings = app.get(SettingsService);
    const resolve = settings.resolve.bind(settings);
    const connected = jest
      .spyOn(settings, 'resolve')
      .mockImplementation((key, orgId) =>
        key === 'whatsapp' ? Promise.resolve({ phoneNumberId: 'isolated-agent-wa', accessToken: 'test-only' }) : resolve(key, orgId),
      );
    try {
      await expect(svc.grantAgentSend(org, c.id, actor, { expectedUpdatedAt: c.updatedAt.toISOString(), paidBudgetConfirmed: false })).rejects.toThrow(
        'Approve a WhatsApp budget',
      );
      const approved = await svc.grantAgentSend(org, c.id, actor, { expectedUpdatedAt: c.updatedAt.toISOString(), paidBudgetConfirmed: true });
      await svc.start(agent, org, c.id, { expectedUpdatedAt: approved.updatedAt.toISOString(), paidBudgetConfirmed: true });
      await db.lead.update({ where: { id: leads[1].id }, data: { phone: '+919950000042' } });
      await Promise.all([svc.runBatch(c.id), svc.runBatch(c.id)]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(org, leads[0].phone, expect.anything(), expect.objectContaining({ expectedSender: 'isolated-agent-wa-sender' }));
      expect(await db.campaign.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ total: 2, paidReservedPaise: 100, status: 'DONE' });
    } finally {
      connected.mockRestore();
      senderIdentity.mockRestore();
      send.mockRestore();
    }
  });
});
