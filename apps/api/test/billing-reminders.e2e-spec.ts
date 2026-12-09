import { randomUUID } from 'node:crypto';
import type { Job, Plan } from '@prisma/client';
import { ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { SubscriptionAccessService } from '../src/core/usage/subscription-access.service';
import { BillingRemindersService } from '../src/modules/billing/billing-reminders.service';
import { NotificationsService } from '../src/core/notifications/notifications.service';

/** Actual PostgreSQL locks/outbox; isolated fixtures and no provider traffic. */
describe('Billing reminder outbox, current scope and provider uncertainty (PostgreSQL)', () => {
  const db = new PrismaService();
  const access = new SubscriptionAccessService(db);
  const notifications = { dispatchSaved: jest.fn().mockResolvedValue(undefined) };
  const mail = { isConfigured: jest.fn().mockResolvedValue(true), sendTemplateOutcome: jest.fn().mockResolvedValue('ACCEPTED') };
  const service = new BillingRemindersService(
    db,
    access,
    { enabled: async () => true } as any,
    { register: () => undefined } as any,
    notifications as any,
    mail as any,
  );
  const scopedNotices = new NotificationsService(db, {} as any, {} as any, {} as any);
  const day = 86400_000;
  let business: Plan, starter: Plan;
  let orgs: string[] = [];
  beforeAll(async () => {
    await db.$connect();
    business = await db.plan.findUniqueOrThrow({ where: { code: 'BUSINESS' } });
    starter = await db.plan.findUniqueOrThrow({ where: { code: 'STARTER' } });
  });
  beforeEach(() => {
    orgs = [];
    jest.clearAllMocks();
    mail.isConfigured.mockResolvedValue(true);
    mail.sendTemplateOutcome.mockResolvedValue('ACCEPTED');
    notifications.dispatchSaved.mockResolvedValue(undefined);
  });
  afterEach(async () => {
    if (orgs.length) {
      await db.job.deleteMany({ where: { OR: orgs.map((orgId) => ({ payload: { path: ['orgId'], equals: orgId } })) } });
      await db.user.deleteMany({ where: { organizationId: { in: orgs } } });
      await db.organization.deleteMany({ where: { id: { in: orgs } } });
    }
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  const fixture = async (endsAt = new Date(Date.now() + 6 * day)) => {
    const uid = randomUUID();
    const org = await db.organization.create({ data: { name: 'Isolated billing notice firm', slug: 'billing-notice-' + uid } });
    orgs.push(org.id);
    const admin = await db.user.create({
      data: {
        name: 'Billing notice admin',
        email: uid + '@billing-notice.e2e.test',
        role: 'BROKER_ADMIN',
        organizationId: org.id,
        emailVerified: true,
        locale: 'hi',
      },
    });
    const subscription = await db.subscription.create({
      data: { organizationId: org.id, planId: business.id, status: 'ACTIVE', currentPeriodStart: new Date(Date.now() - 10 * day), currentPeriodEnd: endsAt },
    });
    return { org, admin, subscription };
  };
  const outbox = (orgId: string) => db.job.findMany({ where: { payload: { path: ['orgId'], equals: orgId } }, orderBy: { key: 'asc' } });
  const claim = (job: Job, attempts = 1) => db.job.update({ where: { id: job.id }, data: { status: 'RUNNING', attempts, lockedAt: new Date() } });
  const channelJob = async (orgId: string, channel: 'push' | 'email') => {
    const job = (await outbox(orgId)).find((row) => row.type === 'billing.subscription-notice-' + channel);
    if (!job) throw new Error('Expected isolated reminder job');
    return job;
  };

  it('commits one notification and each channel once under simultaneous scans, scoped to permitted admins', async () => {
    const f = await fixture();
    const foreign = await fixture();
    await db.user.create({
      data: { name: 'Agent', email: randomUUID() + '@billing-notice.e2e.test', organizationId: f.org.id, role: 'BROKER_AGENT', emailVerified: true },
    });
    await db.user.create({
      data: {
        name: 'Limited admin',
        email: randomUUID() + '@billing-notice.e2e.test',
        organizationId: f.org.id,
        role: 'BROKER_ADMIN',
        emailVerified: true,
        delegatedPermissions: [ROLE_PERMISSIONS_MARKER, 'inventory:view'],
      },
    });
    const results = await Promise.all(Array.from({ length: 12 }, () => service.planForOrganization(f.org.id)));
    expect(results.reduce((a, b) => a + b, 0)).toBe(1);
    expect(await db.notification.count({ where: { userId: f.admin.id } })).toBe(1);
    expect(await db.notification.count({ where: { userId: foreign.admin.id } })).toBe(0);
    expect(await outbox(f.org.id)).toHaveLength(3);
    expect(await outbox(foreign.org.id)).toHaveLength(0);
    expect(notifications.dispatchSaved).not.toHaveBeenCalled();
    expect(mail.sendTemplateOutcome).not.toHaveBeenCalled();
    expect((await db.subscription.findUniqueOrThrow({ where: { id: f.subscription.id } })).planId).toBe(business.id);
  });

  it('emits 7, 3, 1 and expiry exactly once without rewriting the subscription', async () => {
    const start = new Date();
    const f = await fixture(new Date(start.valueOf() + 6 * day));
    for (const offset of [0, 3, 5, 6]) {
      const now = new Date(start.valueOf() + offset * day);
      expect(await service.planForOrganization(f.org.id, now)).toBe(1);
      expect(await service.planForOrganization(f.org.id, now)).toBe(0);
    }
    const notes = await db.notification.findMany({ where: { userId: f.admin.id }, orderBy: { createdAt: 'asc' } });
    expect(notes.map((note) => (note.data as any).milestone)).toEqual([7, 3, 1, 0]);
    expect(await outbox(f.org.id)).toHaveLength(12);
    const after = await db.subscription.findUniqueOrThrow({ where: { id: f.subscription.id } });
    expect(after).toEqual(f.subscription);
  });

  it('recovers a missed tick using the current threshold without sending old thresholds together', async () => {
    const f = await fixture(new Date(Date.now() + 2 * day));
    expect(await service.planForOrganization(f.org.id)).toBe(1);
    const notes = await db.notification.findMany({ where: { userId: f.admin.id } });
    expect(notes.map((note) => (note.data as any).milestone)).toEqual([3]);
  });

  it('suppresses underlying-plan reminders during a manual override and names the real fallback on expiry', async () => {
    const f = await fixture();
    const now = new Date();
    const manual = await db.planGrant.create({
      data: {
        organizationId: f.org.id,
        planId: starter.id,
        startsAt: new Date(now.valueOf() - day),
        endsAt: new Date(now.valueOf() + 20 * day),
        source: 'MANUAL',
        reason: 'Isolated override policy check',
      },
    });
    expect(await service.planForOrganization(f.org.id, now)).toBe(0);
    await db.planGrant.update({ where: { id: manual.id }, data: { endsAt: new Date(now.valueOf() - 1000) } });
    expect(await service.planForOrganization(f.org.id, now)).toBe(2);
    const notes = await db.notification.findMany({ where: { userId: f.admin.id } });
    const expired = notes.find((note) => (note.data as any).milestone === 0);
    expect(expired?.body).toContain(starter.name);
    expect(expired?.body).toContain(business.name);
    expect(notes.filter((note) => (note.data as any).milestone === 7)).toHaveLength(1);
  });

  it('skips a queued notice after renewal changes its exact deadline', async () => {
    const f = await fixture();
    await service.planForOrganization(f.org.id);
    const job = await channelJob(f.org.id, 'push');
    await db.subscription.update({ where: { id: f.subscription.id }, data: { currentPeriodEnd: new Date(Date.now() + 40 * day) } });
    await service.deliver(job.payload as any, await claim(job), 'push');
    expect(notifications.dispatchSaved).not.toHaveBeenCalled();
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).payload).toMatchObject({ delivery: 'SKIPPED' });
  });

  it('retains history but hides it and suppresses delivery after a member moves to another firm', async () => {
    const f = await fixture();
    const foreign = await fixture();
    await service.planForOrganization(f.org.id);
    const job = await channelJob(f.org.id, 'push');
    const noteId = (job.payload as any).notificationId;
    expect(await scopedNotices.hiddenLeadNotifications(f.admin.id)).not.toContain(noteId);
    await db.user.update({ where: { id: f.admin.id }, data: { organizationId: foreign.org.id } });
    await service.deliver(job.payload as any, await claim(job), 'push');
    expect(notifications.dispatchSaved).not.toHaveBeenCalled();
    expect(await scopedNotices.hiddenLeadNotifications(f.admin.id)).toContain(noteId);
    expect(await db.notification.findUnique({ where: { id: noteId } })).not.toBeNull();
    expect(await scopedNotices.hiddenLeadNotifications(foreign.admin.id)).not.toContain(noteId);
  });

  it('suppresses queued messages and hides history if billing permission is removed', async () => {
    const f = await fixture();
    await service.planForOrganization(f.org.id);
    const job = await channelJob(f.org.id, 'email');
    await db.user.update({ where: { id: f.admin.id }, data: { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, 'inventory:view'] } });
    await service.deliver(job.payload as any, await claim(job), 'email');
    expect(mail.sendTemplateOutcome).not.toHaveBeenCalled();
    expect(await scopedNotices.hiddenLeadNotifications(f.admin.id)).toContain((job.payload as any).notificationId);
  });

  it('never repeats an accepted email when the same delivery is replayed', async () => {
    const f = await fixture();
    await service.planForOrganization(f.org.id);
    const job = await channelJob(f.org.id, 'email');
    const claimed = await claim(job);
    await service.deliver(job.payload as any, claimed, 'email');
    await service.deliver(job.payload as any, claimed, 'email');
    expect(mail.sendTemplateOutcome).toHaveBeenCalledTimes(1);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).payload).toMatchObject({ delivery: 'ACCEPTED' });
  });

  it('marks an interrupted send uncertain and refuses even an explicit unreviewed replay', async () => {
    const f = await fixture();
    await service.planForOrganization(f.org.id);
    const job = await channelJob(f.org.id, 'email');
    await db.job.update({ where: { id: job.id }, data: { payload: { ...(job.payload as object), delivery: 'SENDING' } } });
    await service.deliver(job.payload as any, await claim(job), 'email');
    expect(await db.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({
      status: 'FAILED',
      payload: expect.objectContaining({ delivery: 'UNCERTAIN' }),
    });
    await service.deliver(job.payload as any, await claim(job, 2), 'email');
    expect(mail.sendTemplateOutcome).not.toHaveBeenCalled();
  });

  it('rolls back the in-app receipt when any transactional outbox insert fails', async () => {
    const f = await fixture();
    const fn = 'billing_notice_failure_' + randomUUID().replace(/-/g, '');
    await db.$executeRawUnsafe(
      `CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.payload->>'orgId' = '${f.org.id}' AND NEW.type = 'billing.subscription-notice-email' THEN RAISE EXCEPTION 'Isolated billing queue failure'; END IF; RETURN NEW; END $$`,
    );
    await db.$executeRawUnsafe(`CREATE TRIGGER ${fn} BEFORE INSERT ON "Job" FOR EACH ROW EXECUTE FUNCTION ${fn}()`);
    try {
      await expect(service.planForOrganization(f.org.id)).rejects.toThrow('Isolated billing queue failure');
      expect(await db.notification.count({ where: { userId: f.admin.id } })).toBe(0);
      expect(await outbox(f.org.id)).toHaveLength(0);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER ${fn} ON "Job"`);
      await db.$executeRawUnsafe(`DROP FUNCTION ${fn}()`);
    }
    expect(await service.planForOrganization(f.org.id)).toBe(1);
  });
});
