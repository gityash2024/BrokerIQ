import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { JobsService } from '../src/core/jobs/jobs.service';
import { SettingsService } from '../src/core/settings/settings.service';
import { MailService } from '../src/core/mail/mail.service';
import { defaultModulePolicies, SCREEN_CAPTURE_PROTECTION } from '@brokeriq/shared';

/** Run separately with BROKER_FIRST=true and an isolated, migrated test database. */
(process.env.BROKER_FIRST === 'true' ? describe : describe.skip)('Broker-first authorization and module control', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: string;
  let broker: string;
  let orgId: string;
  const uid = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const headers = (token: string) => ({ Authorization: `Bearer ${token}` });
  beforeAll(async () => {
    expect(process.env.BROKER_FIRST).toBe('true');
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    await prisma.systemSetting.deleteMany({ where: { key: 'platform.modules' } });
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: process.env.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD })
      .expect(200);
    admin = login.body.accessToken;
    const created = await request(app.getHttpServer())
      .post('/api/admin/organizations')
      .set(headers(admin))
      .send({ name: 'Authorization fixture', firmName: `Access test ${uid}`, email: `broker.${uid}@e2e.test`, password: 'Fixture@12345' })
      .expect(201);
    orgId = created.body.id;
    const bl = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: `broker.${uid}@e2e.test`, password: 'Fixture@12345' })
      .expect(200);
    broker = bl.body.accessToken;
  });
  afterAll(async () => {
    await prisma.systemSetting.deleteMany({ where: { key: 'platform.modules' } });
    await app.close();
  });
  it('keeps discovery and customer signup public while broker signup remains invited', async () => {
    await request(app.getHttpServer()).get('/api/health').expect(200);
    const cfg = await request(app.getHttpServer()).get('/api/public/config').expect(200);
    expect(cfg.body.modules.inventory.state).toBe('ACTIVE');
    expect(cfg.body.modules[SCREEN_CAPTURE_PROTECTION]).toBeUndefined();
    expect(cfg.body.flags[SCREEN_CAPTURE_PROTECTION]).toBe(true);
    await request(app.getHttpServer()).get('/api/public/screen-capture-protection').expect(200, { enabled: true });
    await request(app.getHttpServer()).get('/api/public/homepage').expect(200);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: `consumer.${uid}@e2e.test`, name: 'Consumer fixture', password: 'Fixture@12345', accountType: 'USER' })
      .expect(201);
    expect(await prisma.user.count({ where: { email: `consumer.${uid}@e2e.test` } })).toBe(1);
  });
  it('enforces modules on direct URLs, roles and queued execution', async () => {
    await request(app.getHttpServer()).get('/api/inventory').set(headers(broker)).expect(200);
    await request(app.getHttpServer()).patch('/api/admin/modules/inventory').set(headers(broker)).send(defaultModulePolicies().inventory).expect(403);
    await request(app.getHttpServer())
      .patch('/api/admin/modules/inventory')
      .set(headers(admin))
      .send({ state: 'HIDDEN', roles: ['BROKER_ADMIN'] })
      .expect(200);
    const denied = await request(app.getHttpServer()).get('/api/inventory').set(headers(broker)).expect(403);
    expect(denied.body.code).toBe('FEATURE_DISABLED');
    const jobs = app.get(JobsService);
    const handler = jest.fn();
    jobs.register('import.pdf', handler);
    const job = await prisma.job.create({ data: { type: 'import.pdf', payload: {}, status: 'RUNNING' } });
    await (jobs as any).execute(job);
    expect(handler).not.toHaveBeenCalled();
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe('FAILED');
    await request(app.getHttpServer()).patch('/api/admin/modules/inventory').set(headers(admin)).send(defaultModulePolicies().inventory).expect(200);
  });
  it('keeps public signup closed and consumes expiring invitations exactly once', async () => {
    const settings = app.get(SettingsService);
    await settings.updateAppConfig({ auth: { ...(await settings.getAppConfig()).auth, allowBrokerSignup: false } });
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ name: 'Signup fixture', email: `open.${uid}@e2e.test`, password: 'Fixture@12345', accountType: 'BROKER', firmName: 'Not created' })
      .expect(403);
    const invitation = await request(app.getHttpServer())
      .post('/api/admin/broker-invites')
      .set(headers(admin))
      .send({ email: `invite.${uid}@e2e.test`, maxUses: 1 })
      .expect(201);
    expect(new Date(invitation.body.expiresAt).getTime()).toBeGreaterThan(Date.now());
    const input = {
      name: 'Invited fixture',
      firmName: `Invited ${uid}`,
      email: `invite.${uid}@e2e.test`,
      password: 'Fixture@12345',
      accountType: 'BROKER',
      inviteCode: invitation.body.code,
    };
    const joined = await request(app.getHttpServer()).post('/api/auth/register').send(input).expect(428);
    expect(joined.body.code).toBe('LOGIN_OTP_REQUIRED');
    const firmUser = await prisma.user.findFirstOrThrow({ where: { email: input.email } });
    expect(firmUser.role).toBe('BROKER_ADMIN');
    expect(firmUser.inviteEmailVerificationRequired).toBe(true);
    expect(await prisma.refreshToken.count({ where: { userId: firmUser.id } })).toBe(0);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ ...input, email: `other.${uid}@e2e.test` })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/admin/broker-invites')
      .set(headers(admin))
      .send({ expiresAt: new Date(Date.now() - 60000).toISOString() })
      .expect(400);
    const expired = await prisma.brokerInvite.create({ data: { code: `EXPIRED-${uid}`.toUpperCase(), expiresAt: new Date(Date.now() - 60000) } });
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ ...input, email: `expired.${uid}@e2e.test`, inviteCode: expired.code })
      .expect(400);
  });
  it('opens a move-out checklist and records both parties’ responses through the shared link in Broker-first mode', async () => {
    const http = request(app.getHttpServer());
    const owner = await prisma.owner.create({
      data: { organizationId: orgId, name: 'Checklist owner', phone: '9000000001', email: `checklist-owner.${uid}@e2e.test` },
    });
    const tenancy = await prisma.tenancy.create({
      data: {
        organizationId: orgId,
        ownerId: owner.id,
        tenantName: 'Checklist tenant',
        tenantEmail: 'checklist-tenant.' + uid + '@e2e.test',
        rent: 25000,
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 86_400_000),
        remindersSent: [],
        rentReminders: [],
      },
    });
    const moveOut = await prisma.tenancyInspection.create({
      data: {
        tenancyId: tenancy.id,
        organizationId: orgId,
        kind: 'MOVE_OUT',
        rooms: [{ name: 'Living room', items: [{ name: 'Door', condition: 'GOOD' }] }],
        photos: [],
        token: 'inspection-' + uid,
      },
    });
    const path = '/api/public/inspections/' + moveOut.token;
    const mail = jest.spyOn(app.get(MailService), 'send').mockResolvedValue(undefined);
    const lastOtp = () => /\b\d{6}\b/.exec(mail.mock.lastCall?.[0].subject ?? '')?.[0];
    const policy = (state: 'ACTIVE' | 'COMING_SOON') =>
      http
        .patch('/api/admin/modules/inspections')
        .set(headers(admin))
        .send({ state, roles: ['BROKER_ADMIN'] })
        .expect(200);
    try {
      await http.get(path).expect(403);
      await policy('ACTIVE');
      await http.get('/api/public/inspections/unknown-' + uid).expect(404);
      const opened = await http.get(path).expect(200);
      expect(opened.body).toMatchObject({ version: 1, kind: 'MOVE_OUT' });
      expect(opened.headers['cache-control']).toBe('private, no-store');
      await http
        .get(path + '/pdf')
        .expect(200)
        .expect('Content-Type', /application\/pdf/);
      await http
        .post(path + '/otp')
        .send({ party: 'LANDLORD', version: 1 })
        .expect(201);
      await http
        .post(path + '/confirm')
        .send({ party: 'LANDLORD', version: 1, otp: lastOtp() })
        .expect(201);
      await http
        .post(path + '/otp')
        .send({ party: 'TENANT', version: 1 })
        .expect(201);
      const disputed = await http
        .post(path + '/dispute')
        .send({ party: 'TENANT', version: 1, otp: lastOtp(), reason: 'The key count needs review.' })
        .expect(201);
      expect(disputed.body.landlordConfirmedAt).toEqual(expect.any(String));
      expect(disputed.body.disputes.TENANT.reason).toBe('The key count needs review.');
      await policy('COMING_SOON');
      await http.get(path + '/pdf').expect(403);
      await http
        .post(path + '/otp')
        .send({ party: 'TENANT', version: 1 })
        .expect(403);
      expect(mail).toHaveBeenCalledTimes(2);
    } finally {
      mail.mockRestore();
      await policy('COMING_SOON');
    }
  });
  it('renders published listing share cards and resolves their tracked links in Broker-first mode', async () => {
    const http = request(app.getHttpServer());
    const locality = await prisma.locality.findFirstOrThrow({ where: { isActive: true } });
    const brokerUser = await prisma.user.findFirstOrThrow({ where: { organizationId: orgId, role: 'BROKER_ADMIN' } });
    const listing = await prisma.listing.create({
      data: {
        slug: `share-fixture-${uid}`,
        title: 'Shareable apartment',
        price: 25000,
        purpose: 'RENT',
        category: 'RESIDENTIAL',
        propertyType: 'APARTMENT',
        status: 'ACTIVE',
        localityId: locality.id,
        organizationId: orgId,
        postedById: brokerUser.id,
        postedByType: 'BROKER',
      },
    });
    const create = () => http.post(`/api/broker/share-kit/${listing.id}`).set(headers(broker)).send({});
    const share = (await create().expect(201)).body;
    const image = `/api/public/share-kit/${share.code}`;
    const link = `/api/public/share/${share.code}`;
    await http
      .get(image)
      .expect(200)
      .expect('Content-Type', /image\/png/)
      .expect('Cache-Control', 'no-store');
    await http.get(link).expect(200, { slug: listing.slug });
    expect((await prisma.shareLink.findUniqueOrThrow({ where: { code: share.code } })).opens).toBe(1);

    const policy = defaultModulePolicies().consumer;
    try {
      await http
        .patch('/api/admin/modules/consumer')
        .set(headers(admin))
        .send({ ...policy, state: 'HIDDEN' })
        .expect(200);
      await http.get(image).expect(403);
      await http.get(link).expect(403);
    } finally {
      await http.patch('/api/admin/modules/consumer').set(headers(admin)).send(policy).expect(200);
    }

    await prisma.listing.update({ where: { id: listing.id }, data: { status: 'ARCHIVED' } });
    await create().expect(404);
    await http.get(image).expect(404);
    await http.get(link).expect(404);
  });
  it('lets a Broker Admin reply to client reviews when Marketplace is active', async () => {
    const http = request(app.getHttpServer());
    const email = `marketplace-reviewer.${uid}@e2e.test`;
    await http.post('/api/auth/register').send({ email, name: 'Review fixture', password: 'Fixture@12345', accountType: 'USER' }).expect(201);
    const reviewer = await prisma.user.findUniqueOrThrow({ where: { email_role: { email, role: 'USER' } } });
    const review = await prisma.review.create({ data: { organizationId: orgId, userId: reviewer.id, rating: 5, comment: 'Clear listing details.' } });
    const path = '/api/broker/reviews';
    const policy = defaultModulePolicies().marketplace;
    const setMarketplace = (state: 'ACTIVE' | 'COMING_SOON') =>
      http
        .patch('/api/admin/modules/marketplace')
        .set(headers(admin))
        .send({ ...policy, state })
        .expect(200);
    await http.get(path).set(headers(broker)).expect(403);
    try {
      await setMarketplace('ACTIVE');
      const listed = await http.get(path).set(headers(broker)).expect(200);
      expect(listed.body).toEqual([expect.objectContaining({ id: review.id, comment: review.comment })]);
      await http.get(path).expect(401);
      const reply = 'Thanks for your feedback.';
      await http
        .patch(`${path}/${review.id}`)
        .set(headers(broker))
        .send({ reply })
        .expect(200)
        .expect(({ body }) => expect(body.reply).toBe(reply));
    } finally {
      await setMarketplace('COMING_SOON');
    }
  });
  it('uses current membership rather than stale JWT claims', async () => {
    await prisma.user.updateMany({ where: { organizationId: orgId }, data: { organizationId: null } });
    await request(app.getHttpServer()).get('/api/inventory').set(headers(broker)).expect(403);
    await prisma.user.updateMany({ where: { email: `broker.${uid}@e2e.test` }, data: { organizationId: orgId, status: 'SUSPENDED' } });
    await request(app.getHttpServer()).get('/api/inventory').set(headers(broker)).expect(401);
  });
});
