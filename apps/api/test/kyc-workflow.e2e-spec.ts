import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import sharp from 'sharp';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { MailService } from '../src/core/mail/mail.service';
import { NotificationsService } from '../src/core/notifications/notifications.service';
import { WhatsAppService } from '../src/modules/whatsapp/whatsapp.service';
import { KycWorkflowService } from '../src/modules/organizations/kyc-workflow.service';

describe('KYC reminders, requests and durable channel outbox (isolated PostgreSQL; providers stubbed)', () => {
  let app: INestApplication, db: PrismaService, workflow: KycWorkflowService, org: string, otherOrg: string;
  let admin: any, agent: any, peer: any, outsider: any, delegated: any, viewer: any;
  const mail = { isConfigured: jest.fn(async () => true), send: jest.fn(async () => undefined), trySendTemplate: jest.fn() };
  const wa = { creds: jest.fn(async () => ({ scope: 'organization', values: {} })), send: jest.fn(async () => ({ id: 'provider-test-id' })) };
  const notifications = { notify: jest.fn(), notifyOrg: jest.fn(), dispatchSaved: jest.fn(async () => undefined) };
  const path = '/api/broker/team/agent-kyc/workflow';
  const auth = (actor: any) => ({ Authorization: 'Bearer ' + actor.token });
  async function actor(role: any, organizationId: string, permissions: string[] = []) {
    const user = await db.user.create({
      data: {
        role,
        organizationId,
        name: 'Isolated KYC workflow fixture',
        email: `workflow.${Date.now()}.${Math.random()}@e2e.test`,
        phone: '+919000000001',
        delegatedPermissions: permissions,
      },
      include: { organization: true },
    });
    return { ...user, token: (await app.get(AuthService).issue(user)).accessToken };
  }
  async function preview(memberId = agent.id, mode = 'REMIND', channels = ['IN_APP', 'PUSH', 'EMAIL', 'WHATSAPP']) {
    return (
      await request(app.getHttpServer())
        .post(path + '/preview')
        .set(auth(admin))
        .send({ memberIds: [memberId], channels, mode, reason: mode === 'REQUEST_DOCUMENTS' ? 'Please provide a clearer updated document.' : '' })
        .expect(201)
    ).body;
  }
  async function uploadBody(owner: any, start: number) {
    const urls = [];
    for (let i = 0; i < 5; i++) {
      const bytes = await sharp({ create: { width: 48, height: 48, channels: 3, background: { r: start + i * 20, g: 50, b: 160 } } })
        .png()
        .toBuffer();
      const signed = await request(app.getHttpServer())
        .post('/api/me/uploads/sign')
        .set(auth(owner))
        .send({ kind: 'kyc', contentType: 'image/png' })
        .expect(201);
      await request(app.getHttpServer()).put(new URL(signed.body.uploadUrl).pathname).set('Content-Type', 'image/png').send(bytes).expect(200);
      urls.push(signed.body.publicUrl);
    }
    return {
      aadhaarNumber: '111122223333',
      panNumber: 'ABCDE1234F',
      aadhaarPhotoUrl: urls[0],
      panPhotoUrl: urls[1],
      livelinessStraightUrl: urls[2],
      livelinessLeftUrl: urls[3],
      livelinessRightUrl: urls[4],
    };
  }
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue(mail)
      .overrideProvider(WhatsAppService)
      .useValue(wa)
      .overrideProvider(NotificationsService)
      .useValue(notifications)
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    workflow = app.get(KycWorkflowService);
    org = (await db.organization.create({ data: { name: 'Isolated workflow firm', slug: `workflow-${Date.now()}` } })).id;
    otherOrg = (await db.organization.create({ data: { name: 'Isolated other workflow firm', slug: `workflow-other-${Date.now()}` } })).id;
    admin = await actor('BROKER_ADMIN', org);
    agent = await actor('BROKER_AGENT', org);
    peer = await actor('BROKER_AGENT', org);
    outsider = await actor('BROKER_ADMIN', otherOrg);
    delegated = await actor('SUB_BROKER_ADMIN', org, ['kyc:view', 'kyc:approve']);
    viewer = await actor('SUB_BROKER_ADMIN', org, ['kyc:view']);
    await db.pushToken.create({ data: { userId: agent.id, platform: 'android', token: `ExpoPushToken[isolated-workflow-${Date.now()}-${Math.random()}]` } });
    await db.conversation.create({
      data: { organizationId: org, channel: 'WHATSAPP', contactKey: '919000000001', contactPhone: '+919000000001', lastInboundAt: new Date() },
    });
  });
  afterAll(async () => {
    await app?.close();
  });

  it('keeps reminders off initially and rejects own, foreign and unauthorised targets', async () => {
    const settings = await request(app.getHttpServer())
      .get(path + '/schedule')
      .set(auth(admin))
      .expect(200);
    expect(settings.body.enabled).toBe(false);
    for (const [sender, target, status] of [
      [agent, peer.id, 403],
      [viewer, agent.id, 403],
      [admin, admin.id, 404],
      [outsider, agent.id, 404],
    ] as any[])
      await request(app.getHttpServer())
        .post(path + '/preview')
        .set(auth(sender))
        .send({ memberIds: [target], channels: ['IN_APP'], mode: 'REMIND' })
        .expect(status);
    await request(app.getHttpServer())
      .post(path + '/schedule')
      .set(auth(delegated))
      .send({ enabled: true, frequency: 'WEEKLY', channels: ['IN_APP'] })
      .expect(403);
  });
  it('previews four channels without contacting providers and atomically confirms once', async () => {
    const value = await preview();
    expect(value.recipients[0].channels.every((channel: any) => channel.ready)).toBe(true);
    expect(mail.send).not.toHaveBeenCalled();
    expect(wa.send).not.toHaveBeenCalled();
    expect(notifications.dispatchSaved).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post(path + '/confirm')
      .set(auth(outsider))
      .send({ previewId: value.id })
      .expect(404);
    const first = await request(app.getHttpServer())
      .post(path + '/confirm')
      .set(auth(admin))
      .send({ previewId: value.id })
      .expect(201);
    expect(first.body.inAppSaved).toBe(1);
    expect(first.body.queued).toBe(3);
    const second = await request(app.getHttpServer())
      .post(path + '/confirm')
      .set(auth(admin))
      .send({ previewId: value.id })
      .expect(201);
    expect(second.body.replayed).toBe(true);
    expect(await db.notification.count({ where: { userId: agent.id, data: { path: ['previewId'], equals: value.id } } })).toBe(1);
    const jobs = await db.job.findMany({ where: { key: { startsWith: 'kyc:' + value.id } } });
    expect(jobs).toHaveLength(3);
    expect(jobs.every((job) => job.maxAttempts === 1)).toBe(true);
    for (const job of jobs) await (workflow as any).deliver(job.payload);
    for (const job of jobs) await (workflow as any).deliver(job.payload);
    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(wa.send).toHaveBeenCalledTimes(1);
    expect(notifications.dispatchSaved).toHaveBeenCalledTimes(1);
  });
  it('shows unavailable channels accurately and preserves an in-app reminder', async () => {
    mail.isConfigured.mockResolvedValueOnce(false);
    wa.creds.mockResolvedValueOnce(null as any);
    const value = await preview(peer.id);
    expect(value.recipients[0].channels.find((channel: any) => channel.channel === 'IN_APP').ready).toBe(true);
    for (const channel of ['PUSH', 'EMAIL', 'WHATSAPP'])
      expect(value.recipients[0].channels.find((item: any) => item.channel === channel)).toMatchObject({ ready: false, reason: expect.any(String) });
    const result = await request(app.getHttpServer())
      .post(path + '/confirm')
      .set(auth(admin))
      .send({ previewId: value.id })
      .expect(201);
    expect(result.body.inAppSaved).toBe(1);
    expect(result.body.queued).toBe(0);
  });
  it('blocks a stale preview after a member submission changes', async () => {
    const value = await preview(peer.id, 'REMIND', ['IN_APP']);
    await db.kycDocument.create({
      data: { userId: peer.id, organizationId: org, docType: 'AADHAAR', status: 'PENDING', fileUrl: 'https://files.e2e.test/isolated' },
    });
    await request(app.getHttpServer())
      .post(path + '/confirm')
      .set(auth(admin))
      .send({ previewId: value.id })
      .expect(409);
  });
  it('requests corrected documents without resetting verified KYC; only the requested new submission starts review', async () => {
    const person = await actor('BROKER_AGENT', org);
    const initial = await uploadBody(person, 10);
    await request(app.getHttpServer()).post('/api/broker/team/agent-kyc').set(auth(person)).send(initial).expect(201);
    const old = await db.kycDocument.findMany({ where: { userId: person.id, supersededAt: null } });
    await request(app.getHttpServer())
      .patch(`/api/broker/team/agents/${person.id}/kyc`)
      .set(auth(admin))
      .send({ status: 'VERIFIED', expectedDocumentIds: old.map((doc) => doc.id) })
      .expect(200);
    const before = await preview(person.id, 'REMIND', ['IN_APP']);
    expect(before.recipients[0].eligible).toBe(false);
    const changed = await uploadBody(person, 120);
    await request(app.getHttpServer())
      .post('/api/broker/team/agent-kyc')
      .set(auth(person))
      .send({ ...changed, replaceVerified: true })
      .expect(409);
    const value = await preview(person.id, 'REQUEST_DOCUMENTS', ['IN_APP']);
    await request(app.getHttpServer())
      .post(path + '/confirm')
      .set(auth(admin))
      .send({ previewId: value.id })
      .expect(201);
    expect(await db.kycDocument.count({ where: { userId: person.id, status: 'VERIFIED', supersededAt: null } })).toBe(5);
    const mine = await request(app.getHttpServer())
      .get(path + '/mine')
      .set(auth(person))
      .expect(200);
    expect(mine.body.request.reason).toContain('clearer');
    await request(app.getHttpServer())
      .post('/api/broker/team/agent-kyc')
      .set(auth(person))
      .send({ ...changed, replaceVerified: true })
      .expect(201);
    expect(await db.kycDocument.count({ where: { userId: person.id, status: 'PENDING', supersededAt: null } })).toBe(5);
    expect(await db.kycDocument.count({ where: { userId: person.id, status: 'VERIFIED', supersededAt: { not: null } } })).toBe(5);
    const consumed = await request(app.getHttpServer())
      .get(path + '/mine')
      .set(auth(person))
      .expect(200);
    expect(consumed.body.request).toBeNull();
    await request(app.getHttpServer())
      .get(path + '/history/' + person.id)
      .set(auth(outsider))
      .expect(404);
    const history = await request(app.getHttpServer())
      .get(path + '/history/' + person.id)
      .set(auth(admin))
      .expect(200);
    expect(history.body.items.some((item: any) => item.action === 'kyc.personal.request')).toBe(true);
  });
  it('persists automatic schedule choices and never sends on schedule save', async () => {
    const calls = mail.send.mock.calls.length + wa.send.mock.calls.length;
    const result = await request(app.getHttpServer())
      .post(path + '/schedule')
      .set(auth(admin))
      .send({ enabled: true, frequency: 'EVERY_3_DAYS', channels: ['IN_APP', 'EMAIL'] })
      .expect(201);
    expect(result.body.frequency).toBe('EVERY_3_DAYS');
    expect(new Date(result.body.nextRunAt).getTime()).toBeGreaterThan(Date.now() + 2 * 86400000);
    expect(mail.send.mock.calls.length + wa.send.mock.calls.length).toBe(calls);
    await request(app.getHttpServer())
      .post(path + '/schedule')
      .set(auth(admin))
      .send({ enabled: false, frequency: 'EVERY_3_DAYS', channels: ['IN_APP', 'EMAIL'] })
      .expect(201);
  });
  it('queues a due automatic cycle atomically and resumes its internal checkpoint without duplicate notifications', async () => {
    await request(app.getHttpServer())
      .post(path + '/schedule')
      .set(auth(admin))
      .send({ enabled: true, frequency: 'DAILY', channels: ['IN_APP'] })
      .expect(201);
    const settings = await db.orgSetting.findUniqueOrThrow({ where: { organizationId_key: { organizationId: org, key: 'kyc.reminders.schedule' } } });
    await db.orgSetting.update({
      where: { id: settings.id },
      data: { value: { ...(settings.value as any), nextRunAt: new Date(Date.now() - 1000).toISOString() } },
    });
    const pendingBefore = await db.notification.count({ where: { userId: peer.id } });
    await (workflow as any).queueDueSchedules();
    await (workflow as any).queueDueSchedules();
    const jobs = await db.job.findMany({ where: { type: 'kyc.reminder.cycle', payload: { path: ['orgId'], equals: org } } });
    expect(jobs).toHaveLength(1);
    await (workflow as any).runCycle(jobs[0].payload, jobs[0].id);
    const count = await db.notification.count({ where: { user: { organizationId: org } } });
    const checkpoint = await db.job.findUniqueOrThrow({ where: { id: jobs[0].id } });
    await (workflow as any).runCycle(checkpoint.payload, checkpoint.id);
    expect(await db.notification.count({ where: { user: { organizationId: org } } })).toBe(count);
    expect(await db.notification.count({ where: { userId: peer.id } })).toBe(pendingBefore);
    await request(app.getHttpServer())
      .post(path + '/schedule')
      .set(auth(admin))
      .send({ enabled: false, frequency: 'DAILY', channels: ['IN_APP'] })
      .expect(201);
  });
  it('retains an unconfirmed delivery in history and never repeats that external attempt', async () => {
    const person = await actor('BROKER_AGENT', org);
    const value = await preview(person.id, 'REMIND', ['IN_APP', 'EMAIL']);
    await request(app.getHttpServer())
      .post(path + '/confirm')
      .set(auth(admin))
      .send({ previewId: value.id })
      .expect(201);
    const job = await db.job.findFirstOrThrow({ where: { key: { startsWith: 'kyc:' + value.id } } });
    mail.send.mockRejectedValueOnce(new Error('Isolated provider timeout'));
    await expect((workflow as any).deliver(job.payload)).rejects.toThrow('unconfirmed');
    const calls = mail.send.mock.calls.length;
    await (workflow as any).deliver(job.payload);
    expect(mail.send.mock.calls.length).toBe(calls);
    const history = await request(app.getHttpServer())
      .get(path + '/history/' + person.id)
      .set(auth(admin))
      .expect(200);
    expect(history.body.items.some((item: any) => item.status === 'UNCONFIRMED')).toBe(true);
  });
});
