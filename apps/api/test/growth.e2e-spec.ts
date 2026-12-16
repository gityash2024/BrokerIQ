import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { GROWTH_FEATURES, featureDefault, ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';
import { FeaturesService } from '../src/core/features/features.service';
import { ModulesService } from '../src/core/features/modules.service';
import sharp from 'sharp';
import { json, urlencoded } from 'express';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/modules/auth/auth.service';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/core/settings/settings.service';
import { WaBotService } from '../src/modules/wabot/wabot.service';
import { WhatsAppService } from '../src/modules/whatsapp/whatsapp.service';

/** Growth features: invite-only broker signup, referrals, Housing lead API connector. */
jest.setTimeout(60000);

const uniq = `${process.env.E2E_UNIQ!}g`;
const email = (p: string) => `${p}.${uniq}@e2e.test`;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('Growth features (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let settings: SettingsService;
  let http: ReturnType<typeof request>;
  let admin: string;
  let adminRefresh: string | undefined;
  let broker: { token: string; orgId: string };
  let referred: { token: string; orgId: string };
  let tenant: { token: string; id: string };
  const realFetch = global.fetch;

  const suiteStart = new Date();
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({ bodyParser: false });
    app.use(json({ verify: (req: any, _res, buf) => (req.rawBody = buf) }));
    app.use(urlencoded({ extended: true })); // as in main.ts (Exotel posts form data)
    configureApp(app);
    // Reuse one real loopback listener; do not repeatedly close/rebind Supertest's
    // ephemeral server between dependent marketplace requests in this suite.
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    settings = app.get(SettingsService);
    http = request(app.getHttpServer());
    const adminLogin = await http
      .post('/api/auth/login')
      .send({ email: `admin.${process.env.E2E_UNIQ}@e2e.test`, password: 'Admin@12345' })
      .expect(200);
    admin = adminLogin.body.accessToken;
    adminRefresh = adminLogin.body.refreshToken;
    await settings.updateAppConfig({ auth: { allowBrokerSignup: false } } as any);
    // The e2e database is reused across runs: hide earlier runs' listings so rank-ordered results
    // (matches, search) only see this suite's data. Soft delete; this suite creates its own listings.
    await prisma.listing.updateMany({ where: { deletedAt: null, createdAt: { lt: suiteStart } }, data: { deletedAt: suiteStart } });
    // A run that stopped mid-way may have left a feature switched off.
    for (const f of GROWTH_FEATURES) await prisma.featureFlag.updateMany({ where: { key: f.key }, data: { enabled: featureDefault(f.key) } });
    app.get(FeaturesService).invalidate();
  });

  afterAll(async () => {
    global.fetch = realFetch;
    await settings.updateAppConfig({ auth: { allowBrokerSignup: true } } as any);
    // Release only this suite's device session; preserve the real five-device limit.
    if (adminRefresh) await app.get(AuthService).logout(adminRefresh);
    await app.close();
  });

  const registerBroker = (p: string, inviteCode?: string) =>
    http
      .post('/api/auth/register')
      .send({ name: `Broker ${p}`, email: email(p), password: 'Passw0rd!', accountType: 'BROKER', firmName: `${p} Realty ${uniq}`, inviteCode });

  it('blocks broker signup without an invite while open signup is off', async () => {
    const r = await registerBroker('noinvite').expect(403);
    expect(r.body.message).toContain('invite');
    expect((await http.get('/api/broker-invites/status').expect(200)).body.openSignup).toBe(false);
    // Tenants can still sign up normally.
    const t = await http
      .post('/api/auth/register')
      .send({ name: 'Tenant', email: email('tenant'), password: 'Passw0rd!', phone: '9811100077' })
      .expect(201);
    tenant = { token: t.body.accessToken, id: t.body.user.id };
  });

  it('admin invite lets a broker join with a free plan; single-use codes are exhausted', async () => {
    const inv = await http
      .post('/api/admin/broker-invites')
      .set(auth(admin))
      .send({ note: 'e2e', grantPlanCode: 'BUSINESS', grantMonths: 6, maxUses: 1 })
      .expect(201);
    expect(inv.body.code).toMatch(/^BIQ/);
    expect(inv.body.link).toContain(`invite=${inv.body.code}`);
    const check = await http.get(`/api/broker-invites/check/${inv.body.code.toLowerCase()}`).expect(200);
    expect(check.body).toMatchObject({ valid: true, months: 6, plan: { code: 'BUSINESS' } });

    const r = await registerBroker('invited', inv.body.code).expect(201);
    broker = { token: r.body.accessToken, orgId: r.body.user.organizationId };
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { organizationId: broker.orgId }, include: { plan: true } });
    expect(sub.plan.code).toBe('BUSINESS');
    expect(sub.status).toBe('ACTIVE');
    expect(sub.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 150 * 86400_000);

    const again = await registerBroker('invited2', inv.body.code).expect(400);
    expect(again.body.message).toContain('पूरा इस्तेमाल');
    expect((await http.get(`/api/broker-invites/check/${inv.body.code}`).expect(200)).body.valid).toBe(false);
  });

  it('brokers refer other brokers with a personal code (tracked as referral)', async () => {
    const ref = await http.get('/api/broker/referrals').set(auth(broker.token)).expect(200);
    expect(ref.body.enabled).toBe(true);
    expect(ref.body.code).toBeTruthy();
    const joined = await registerBroker('referred', ref.body.code).expect(201);
    referred = { token: joined.body.accessToken, orgId: joined.body.user.organizationId };
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: joined.body.user.organizationId } });
    expect(org.referredByOrgId).toBe(broker.orgId);
    const after = await http.get('/api/broker/referrals').set(auth(broker.token)).expect(200);
    expect(after.body.joined.map((o: any) => o.id)).toContain(org.id);
    // Only super admin manages invites.
    await http.get('/api/admin/broker-invites').set(auth(broker.token)).expect(403);
  });

  it('pulls Housing leads via the API, skips duplicates, and builds requirements', async () => {
    const leadsFromHousing = [
      {
        lead_name: 'Housing One',
        lead_phone: '9876501111',
        flat_id: 501,
        project_name: 'Sunrise Towers 2 BHK',
        locality: 'Sector 65',
        lead_date: Math.floor(Date.now() / 1000) - 3600,
        service_type: 'rent',
      },
      {
        lead_name: 'Housing Two',
        lead_phone: '9876502222',
        pg_name: 'Green PG',
        locality: 'Sector 65',
        lead_date: Math.floor(Date.now() / 1000) - 1800,
        service_type: 'rent',
      },
    ];
    const calls: string[] = [];
    global.fetch = (async (input: any, init?: any) => {
      const url = String(input);
      if (url.startsWith('https://pahal.housing.com/')) {
        calls.push(url);
        return new Response(JSON.stringify({ data: leadsFromHousing }), { status: 200 });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    await http
      .patch('/api/broker/connectors/housing_api')
      .set(auth(broker.token))
      .send({ enabled: true, fields: { profileId: '424242', encryptionKey: 'e2e-secret', accountType: 'broker' } })
      .expect(200);
    const first = await http.post('/api/broker/connectors/housing_api/sync').set(auth(broker.token)).expect(201);
    expect(first.body).toMatchObject({ imported: 2, fetched: 2 });
    const u = new URL(calls[0]);
    expect(u.pathname).toBe('/api/v0/get-broker-leads');
    expect(u.searchParams.get('id')).toBe('424242');
    expect(u.searchParams.get('hash')).toMatch(/^[a-f0-9]{64}$/);
    expect(calls.join(' ')).not.toContain('e2e-secret');

    const second = await http.post('/api/broker/connectors/housing_api/sync').set(auth(broker.token)).expect(201);
    expect(second.body).toMatchObject({ imported: 0, skipped: 2 });

    const lead = await prisma.lead.findFirstOrThrow({
      where: { organizationId: broker.orgId, phone: { contains: '9876501111' } },
      include: { requirement: true },
    });
    expect(lead.source).toBe('HOUSING');
    expect(lead.sourceDetail).toContain('Sunrise Towers');
    expect(lead.requirement?.bedrooms).toEqual([2]);
    expect(lead.requirement?.localityIds.length).toBe(1);

    const overview = await http.get('/api/broker/connectors').set(auth(broker.token)).expect(200);
    const housing = overview.body.connectors.find((c: any) => c.key === 'housing_api');
    expect(housing.state).toMatchObject({ status: 'ACTIVE', leadsImported: 2 });
    expect(overview.body.portalStats.find((p: any) => p.source === 'HOUSING')).toMatchObject({ week: 2 });
    // The saved key never comes back in plain text.
    expect(JSON.stringify(housing.config)).not.toContain('e2e-secret');
  });

  it('shows a clear error when Housing rejects the key', async () => {
    global.fetch = (async (input: any, init?: any) =>
      String(input).startsWith('https://pahal.housing.com/')
        ? new Response(JSON.stringify({ apiErrors: { hash: 'invalid' } }), { status: 401 })
        : realFetch(input, init)) as typeof fetch;
    const t = await http.post('/api/broker/connectors/housing_api/test').set(auth(broker.token)).expect(201);
    expect(t.body.ok).toBe(false);
    expect(t.body.message).toContain('401');
  });

  it('builds a portal pack for a listing', async () => {
    const localityId = (await prisma.locality.findFirstOrThrow({ where: { name: 'Sector 65' } })).id;
    const l = await http
      .post('/api/listings')
      .set(auth(broker.token))
      .send({
        purpose: 'RENT',
        propertyType: 'APARTMENT',
        localityId,
        price: 55000,
        securityDeposit: 110000,
        bedrooms: 3,
        bathrooms: 3,
        superArea: 1850,
        furnishing: 'FULLY_FURNISHED',
        brokerageType: 'MONTH_1',
        photos: [{ url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg' }],
      });
    expect(l.status).toBe(201);
    const pack = await http.get(`/api/broker/portal-pack/${l.body.id}`).set(auth(broker.token)).expect(200);
    expect(pack.body.text).toContain('Monthly rent');
    expect(pack.body.portals.map((p: any) => p.key)).toEqual(['HOUSING', 'ACRES99', 'MAGICBRICKS']);
    // Other firms can't read it.
    const other = await http
      .post('/api/auth/register')
      .send({ name: 'Other Tenant', email: email('otherfirm'), password: 'Passw0rd!' })
      .expect(201);
    await http.get(`/api/broker/portal-pack/${l.body.id}`).set(auth(other.body.accessToken)).expect(403);
  });

  // ------------------------------------------------------------------ Phase B
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let localityId: string;
  let coListing: { id: string; slug: string };

  const createAndApprove = async (token: string, extra: object = {}) => {
    const l = await http
      .post('/api/listings')
      .set(auth(token))
      .send({
        purpose: 'RENT',
        propertyType: 'APARTMENT',
        localityId,
        price: 58000,
        securityDeposit: 116000,
        bedrooms: 3,
        bathrooms: 3,
        superArea: 1900,
        furnishing: 'FULLY_FURNISHED',
        brokerageType: 'MONTH_1',
        contactName: 'Mr Owner',
        contactPhone: '9898989898',
        photos: [{ url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg' }],
        ...extra,
      })
      .expect(201);
    if (l.body.status === 'PENDING_REVIEW')
      await http.post(`/api/admin/moderation/listings/${l.body.id}`).set(auth(admin)).send({ action: 'approve' }).expect(201);
    else expect(l.body.status).toBe('ACTIVE'); // Verified firm Admins publish directly.
    return { id: l.body.id as string, slug: l.body.slug as string };
  };

  it('tenant requirement returns matches and gets alerted when a matching listing goes live', async () => {
    localityId = (await prisma.locality.findFirstOrThrow({ where: { name: 'Sector 65' } })).id;
    const r = await http
      .post('/api/requirements')
      .set(auth(tenant.token))
      .send({ name: 'Tenant', phone: '9811100077', bedrooms: [3], maxBudget: 60000, localityIds: [localityId] })
      .expect(201);
    expect(r.body.requirement.id).toBeTruthy();
    expect(r.body.requirement).toMatchObject({ shareWithBrokers: false, sharedOrgIds: [] });
    coListing = await createAndApprove(broker.token, { coBroking: true, coBrokingSharePct: 40 });
    await sleep(600);
    const n = await prisma.notification.findFirst({ where: { userId: tenant.id, kind: 'REQUIREMENT_MATCH' } });
    expect(n?.link).toBe(`/property/${coListing.slug}`);
    const m = await http.get(`/api/requirements/${r.body.requirement.id}/matches`).set(auth(tenant.token)).expect(200);
    expect(m.body.find((item: { id: string }) => item.id === coListing.id)).toMatchObject({
      matchReasons: ['Preferred area', 'Within budget', 'Preferred BHK'],
    });
    await http.get(`/api/requirements/${r.body.requirement.id}/matches`).set(auth(referred.token)).expect(404);
    // Too-expensive listings are not matches.
    const pricey = await createAndApprove(broker.token, { price: 95000 });
    const m2 = await http.get(`/api/requirements/${r.body.requirement.id}/matches`).set(auth(tenant.token)).expect(200);
    expect(m2.body.map((x: any) => x.id)).not.toContain(pricey.id);
  });

  it('shares a requirement with top brokers only when the tenant agrees', async () => {
    await prisma.organization.update({ where: { id: referred.orgId }, data: { onboarded: true, rankScore: 99, localities: { connect: { id: localityId } } } });
    await http
      .post('/api/requirements')
      .set(auth(tenant.token))
      .send({ name: 'Tenant', phone: '9811100077', bedrooms: [2], maxBudget: 40000, localityIds: [localityId], shareWithBrokers: true })
      .expect(201);
    const lead = await prisma.lead.findFirst({ where: { organizationId: referred.orgId, phone: { contains: '9811100077' } }, include: { requirement: true } });
    expect(lead?.sourceDetail).toContain('ज़रूरत');
    expect(lead?.requirement?.bedrooms).toEqual([2]);
  });

  it('co-broking: network shows other firms’ open listings; contacts only after accept', async () => {
    const net = await http.get('/api/cobroking/network').set(auth(referred.token)).expect(200);
    expect(net.body.items.map((i: any) => i.id)).toContain(coListing.id);
    const own = await http.get('/api/cobroking/network').set(auth(broker.token)).expect(200);
    expect(own.body.items.map((i: any) => i.id)).not.toContain(coListing.id);
    const req = await http.post('/api/cobroking/requests').set(auth(referred.token)).send({ listingId: coListing.id, message: 'Client ready' }).expect(201);
    expect(req.body.sharePct).toBe(40);
    await http.post('/api/cobroking/requests').set(auth(broker.token)).send({ listingId: coListing.id }).expect(400);
    let out = await http.get('/api/cobroking/requests?box=outgoing').set(auth(referred.token)).expect(200);
    expect(out.body[0].ownerOrg.phone).toBeUndefined();
    await http.patch(`/api/cobroking/requests/${req.body.id}`).set(auth(referred.token)).send({ action: 'accept' }).expect(403);
    await http.patch(`/api/cobroking/requests/${req.body.id}`).set(auth(broker.token)).send({ action: 'accept' }).expect(200);
    out = await http.get('/api/cobroking/requests?box=outgoing').set(auth(referred.token)).expect(200);
    expect(out.body[0].status).toBe('ACCEPTED');
    expect('phone' in out.body[0].ownerOrg).toBe(true);
  });

  it('share kit renders post + story PNGs with a tracked link', async () => {
    const k = await http.post(`/api/broker/share-kit/${coListing.id}`).set(auth(broker.token)).send({}).expect(201);
    expect(k.body.link).toContain(`/s/${k.body.code}`);
    expect(k.body.caption).toContain('/month');
    for (const format of ['post', 'story']) {
      const img = await http
        .get(`/api/public/share-kit/${k.body.code}?format=${format}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(img.headers['content-type']).toBe('image/png');
      expect((img.body as Buffer).subarray(1, 4).toString()).toBe('PNG');
      if (process.env.SHARE_KIT_OUT) require('fs').writeFileSync(`${process.env.SHARE_KIT_OUT}/share-${format}.png`, img.body);
    }
    await http.post(`/api/broker/share-kit/${coListing.id}`).set(auth(referred.token)).send({}).expect(404);
  });

  it('refuses unpublished listing shares and invalidates an already-rendered share when the property is withdrawn', async () => {
    const property = await createAndApprove(broker.token);
    const lead = (await http.post('/api/leads').set(auth(broker.token)).send({ name: 'Share scope check', phone: '9876543298' }).expect(201)).body;
    const share = (listingId?: string) => http.post(`/api/leads/${lead.id}/share`).set(auth(broker.token)).send({ listingId });
    await share().expect(400);
    const kit = await http.post(`/api/broker/share-kit/${property.id}`).set(auth(broker.token)).send({}).expect(201);
    const code = kit.body.code;
    const image = await http.get(`/api/public/share-kit/${code}`).expect(200);
    expect(image.headers['cache-control']).toBe('no-store');
    await http.get(`/api/public/share/${code}`).expect(200);
    await share(property.id).expect(201);
    await prisma.listing.update({ where: { id: property.id }, data: { status: 'ARCHIVED' } });
    await share(property.id).expect(404);
    await http.post(`/api/broker/share-kit/${property.id}`).set(auth(broker.token)).send({}).expect(404);
    await http.get(`/api/public/share-kit/${code}`).expect(404);
    await http.get(`/api/public/share/${code}`).expect(404);
  });

  it('owner CRM syncs from listings; closed rent deals become leases with renewal follow-ups', async () => {
    const owners = await http.get('/api/broker/owners').set(auth(broker.token)).expect(200);
    const owner = owners.body.find((o: any) => o.phone.includes('9898989898'));
    expect(owner?.name).toBe('Mr Owner');
    const lead = await http.post('/api/leads').set(auth(broker.token)).send({ name: 'Lease Tenant', phone: '9876543299', source: 'MANUAL' }).expect(201);
    const leaseListing = await createAndApprove(broker.token);
    const deal = await http
      .post('/api/deals')
      .set(auth(broker.token))
      .send({ leadId: lead.body.id, listingId: leaseListing.id, title: 'Lease', dealValue: 58000, commissionAmount: 58000, closedAt: new Date().toISOString() })
      .expect(201);
    await sleep(500);
    const t = await prisma.tenancy.findFirstOrThrow({ where: { dealId: deal.body.id } });
    expect(t.ownerId).toBe(owner.id);
    expect(Math.round((t.endDate.getTime() - t.startDate.getTime()) / 86400_000)).toBeGreaterThan(330);
    const svc = app.get(require('../src/modules/owners/owners.service').OwnersService);
    await svc.runRenewalReminders(new Date(t.endDate.getTime() - 29 * 86400_000));
    const fu = await prisma.followUp.findFirst({ where: { leadId: lead.body.id, note: { contains: 'Lease' } } });
    expect(fu).toBeTruthy();
    const again = await svc.runRenewalReminders(new Date(t.endDate.getTime() - 29 * 86400_000));
    expect(again).toBe(0);
    const renewed = await http.patch(`/api/broker/tenancies/${t.id}`).set(auth(broker.token)).send({ renewMonths: 11 }).expect(200);
    expect(new Date(renewed.body.startDate).getTime()).toBe(t.endDate.getTime());
  });

  it('invoices: UPI link + PDF for the client, then marked paid', async () => {
    await http.patch('/api/broker/payment-settings').set(auth(broker.token)).send({ upiId: 'bad upi' }).expect(400);
    await http.patch('/api/broker/payment-settings').set(auth(broker.token)).send({ upiId: 'arjun@okicici', invoicePrefix: 'ar' }).expect(200);
    const inv = await http
      .post('/api/broker/invoices')
      .set(auth(broker.token))
      .send({ clientName: 'Client A', clientPhone: '9876543288', items: [{ description: 'Brokerage — 1 month rent', amount: 58000 }], gstPct: 18 })
      .expect(201);
    expect(inv.body.number).toBe('AR-0001');
    expect(inv.body.total).toBe(68440);
    const token = inv.body.link.split('/pay/')[1];
    const pub = await http.get(`/api/public/invoices/${token}`).expect(200);
    expect(pub.body.upi).toContain('pa=arjun%40okicici');
    expect(pub.body.upi).toContain('am=68440.00');
    expect(pub.body.publicToken).toBeUndefined();
    const pdf = await http.get(`/api/public/invoices/${token}/pdf`).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    await http.patch(`/api/broker/invoices/${inv.body.id}`).set(auth(broker.token)).send({ status: 'PAID', paidMode: 'UPI', paidRef: 'UTR123' }).expect(200);
    expect((await http.get(`/api/public/invoices/${token}`).expect(200)).body.upi).toBeNull();
    await http.get(`/api/broker/invoices/${inv.body.id}`).set(auth(referred.token)).expect(404);
  });

  it('scopes invoice actions to authorized leads and commits payment and commission exactly once', async () => {
    const makeAgent = async (name: string) => {
      const user = await prisma.user.create({
        data: { name, role: 'BROKER_AGENT', organizationId: broker.orgId, email: email(name) },
        include: { organization: true },
      });
      return { id: user.id, headers: auth((await app.get(AuthService).issue(user)).accessToken) };
    };
    const agent = await makeAgent('invoice-agent');
    const peer = await makeAgent('invoice-peer');
    const createLead = (organizationId: string, phone: string, assignedToId?: string) =>
      prisma.lead.create({ data: { organizationId, phone, assignedToId, name: 'Invoice client', scoreReasons: [], tags: [] } });
    const lead = await createLead(broker.orgId, '+919700001101', agent.id);
    const peerLead = await createLead(broker.orgId, '+919700001102', peer.id);
    const foreignLead = await createLead(referred.orgId, '+919700001103');
    const deal = await prisma.deal.create({
      data: { organizationId: broker.orgId, leadId: lead.id, agentId: agent.id, title: 'Invoice deal', dealValue: 10000, commissionAmount: 5000 },
    });
    const items = [{ description: 'Brokerage', amount: 1000 }];
    const create = (headers: { Authorization: string }, body: Record<string, unknown>) =>
      http
        .post('/api/broker/invoices')
        .set(headers)
        .send({ items, ...body });
    const invalidSequence = (await prisma.organization.findUniqueOrThrow({ where: { id: broker.orgId } })).invoiceSeq;
    await create(auth(broker.token), { leadId: foreignLead.id }).expect(400);
    await create(agent.headers, { leadId: peerLead.id }).expect(400);
    await create(peer.headers, { dealId: deal.id }).expect(400);
    await create(auth(broker.token), { dealId: deal.id, leadId: peerLead.id }).expect(400);
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: broker.orgId } })).invoiceSeq).toBe(invalidSequence);

    const [invoice, separate] = await Promise.all([
      create(agent.headers, { dealId: deal.id }).expect(201),
      create(auth(broker.token), { clientName: 'Another client' }).expect(201),
    ]);
    expect(invoice.body.leadId).toBe(lead.id);
    expect(invoice.body.clientName).toBe(lead.name);
    expect(invoice.body.number).not.toBe(separate.body.number);
    const path = '/api/broker/invoices/' + invoice.body.id;
    const list = await http.get('/api/broker/invoices?status=SENT').set(agent.headers).expect(200);
    expect(list.body.map((row: { id: string }) => row.id)).toEqual([invoice.body.id]);
    await http.get('/api/broker/invoices?status=unknown').set(agent.headers).expect(400);
    await http.get(path).set(peer.headers).expect(404);
    await http.patch(path).set(peer.headers).send({ status: 'PAID' }).expect(404);
    await http
      .post(path + '/send')
      .set(peer.headers)
      .expect(404);
    await http.get(path).set(auth(referred.token)).expect(404);
    await http.get(path).set(auth(broker.token)).expect(200);

    const payment = () => http.patch(path).set(agent.headers).send({ status: 'PAID' }).expect(200);
    const results = await Promise.all([payment(), payment()]);
    expect(results[0].body.paidAt).toBe(results[1].body.paidAt);
    expect((await prisma.deal.findUniqueOrThrow({ where: { id: deal.id } })).commissionReceived).toBe(1000);
    await http.patch(path).set(auth(broker.token)).send({ status: 'SENT' }).expect(409);
    await prisma.lead.update({ where: { id: lead.id }, data: { assignedToId: peer.id } });
    await http.get(path).set(agent.headers).expect(404);
    await http.get(path).set(peer.headers).expect(404);
    await http.get(path).set(auth(broker.token)).expect(200);
  });

  it('pages the full scoped invoice dataset and totals beyond the legacy 300-record window', async () => {
    const organization = await prisma.organization.create({ data: { name: 'Invoice pagination fixture', slug: 'invoice-pages-' + uniq } });
    const actor = await prisma.user.create({
      data: { organizationId: organization.id, role: 'BROKER_AGENT', email: email('invoice-pages-agent'), name: 'Invoice pagination Agent' },
      include: { organization: true },
    });
    const headers = auth((await app.get(AuthService).issue(actor)).accessToken);
    await prisma.clientInvoice.createMany({
      data: Array.from({ length: 305 }, (_, index) => ({
        organizationId: organization.id,
        createdById: index < 301 ? actor.id : null,
        number: 'P-' + index,
        clientName: 'Pagination client',
        publicToken: 'invoice-pages-' + uniq + '-' + index,
        items: [{ description: 'Brokerage', amount: 100 }],
        subtotal: 100,
        total: 100,
      })),
    });
    const ids: string[] = [];
    for (let page = 1; page <= 4; page++) {
      const result = await http.get(`/api/broker/invoices?paginated=true&pageSize=100&page=${page}&status=SENT`).set(headers).expect(200);
      expect(result.body.total).toBe(301);
      expect(result.body.pendingTotal).toBe(30100);
      expect(result.body.totalPages).toBe(4);
      ids.push(...result.body.items.map((row: { id: string }) => row.id));
    }
    expect(ids.length).toBe(301);
    expect(new Set(ids).size).toBe(301);
    expect((await http.get('/api/broker/invoices').set(headers).expect(200)).body.length).toBe(300);
    for (const suffix of ['page=0', 'pageSize=101', 'paginated=unknown'])
      await http
        .get('/api/broker/invoices?' + suffix)
        .set(headers)
        .expect(400);
    const empty = await http.get('/api/broker/invoices?paginated=true&status=PAID').set(headers).expect(200);
    expect(empty.body).toMatchObject({ total: 0, pendingTotal: 0, items: [] });
    const adminList = await http.get('/api/broker/invoices?paginated=true').set(auth(broker.token)).expect(200);
    expect(adminList.body.items.every((row: { organizationId: string }) => row.organizationId === broker.orgId)).toBe(true);
  });

  it('separates delegated invoice edit and cancel grants while retaining the invoice history', async () => {
    await http
      .patch('/api/admin/modules/deals')
      .set(auth(admin))
      .send({ state: 'ACTIVE', roles: ['BROKER_ADMIN', 'SUPER_ADMIN'] })
      .expect(200);
    const user = await prisma.user.create({
      data: {
        name: 'Invoice delegate',
        role: 'SUB_BROKER_ADMIN',
        organizationId: broker.orgId,
        email: email('invoice-delegate'),
        delegatedPermissions: ['deals:view', 'deals:edit'],
      },
      include: { organization: true },
    });
    const delegate = auth((await app.get(AuthService).issue(user)).accessToken);
    const invoice = await http
      .post('/api/broker/invoices')
      .set(auth(broker.token))
      .send({
        clientName: 'Invoice cancellation fixture',
        items: [{ description: 'Brokerage', amount: 1000 }],
      })
      .expect(201);
    const path = '/api/broker/invoices/' + invoice.body.id;
    const cancel = (headers: { Authorization: string }) => http.patch(path).set(headers).send({ status: 'CANCELLED' });
    await http.patch(path).set(delegate).send({ notes: 'Review due date', dueDate: '2026-12-02' }).expect(200);
    await cancel(delegate).expect(403);
    await cancel(auth(referred.token)).expect(404);
    await prisma.user.update({ where: { id: user.id }, data: { delegatedPermissions: ['deals:view', 'deals:delete'] } });
    await http.patch(path).set(delegate).send({ notes: 'Unauthorized edit' }).expect(403);
    await http.patch(path).set(delegate).send({ status: 'CANCELLED', notes: 'Unauthorized edit' }).expect(403);
    await Promise.all([cancel(delegate).expect(200), cancel(delegate).expect(200)]);
    const saved = (await http.get(path).set(delegate).expect(200)).body;
    expect(saved).toMatchObject({ status: 'CANCELLED', notes: 'Review due date', dueDate: '2026-12-02T00:00:00.000Z' });
    expect(await prisma.auditLog.count({ where: { entityId: saved.id, actorRole: 'SUB_BROKER_ADMIN', action: 'invoice.cancelled' } })).toBe(1);
    await http.patch(path).set(auth(broker.token)).send({ status: 'PAID' }).expect(409);
    await http
      .post(path + '/send')
      .set(auth(broker.token))
      .expect(409);
    const token = invoice.body.link.split('/pay/')[1];
    expect((await http.get(`/api/public/invoices/${token}`).expect(200)).body).toMatchObject({ status: 'CANCELLED', upi: null });
  });

  it('Exotel click-to-call, status callback and incoming-call leads', async () => {
    const lead = await prisma.lead.findFirstOrThrow({ where: { organizationId: broker.orgId, phone: { contains: '9876543299' } } });
    const r0 = await http
      .post(`/api/leads/${lead.id}/call`)
      .set(auth(broker.token))
      .expect((res) => expect([400, 424]).toContain(res.status));
    expect(r0.body.code === 'INTEGRATION_NOT_CONFIGURED' || String(r0.body.message).includes('mobile')).toBe(true);
    const brokerUser = await prisma.user.findFirstOrThrow({ where: { organizationId: broker.orgId, role: 'BROKER_ADMIN' } });
    await prisma.user.update({ where: { id: brokerUser.id }, data: { phone: '+919811155555' } });
    await http
      .patch('/api/broker/connectors/exotel')
      .set(auth(broker.token))
      .send({ enabled: true, fields: { accountSid: 'acme', apiKey: 'k', apiToken: 't', exoPhone: '08047112345', sourceMap: '08047112345=HOUSING' } })
      .expect(200);
    const sent: { url: string; body: string }[] = [];
    global.fetch = (async (input: any, init?: any) => {
      const url = String(input);
      if (url.includes('exotel.com')) {
        sent.push({ url, body: String(init?.body ?? '') });
        return new Response(JSON.stringify({ Call: { Sid: `CA${uniq}`, Status: 'in-progress' } }), { status: 200 });
      }
      return realFetch(input, init);
    }) as typeof fetch;
    const c = await http.post(`/api/leads/${lead.id}/call`).set(auth(broker.token)).expect(201);
    expect(sent[0].url).toBe('https://api.exotel.com/v1/Accounts/acme/Calls/connect.json');
    expect(sent[0].body).toContain('CallerId=08047112345');
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: broker.orgId } });
    await http
      .post(`/api/webhooks/exotel/${org.webhookKey}/status`)
      .type('form')
      .send({ CallSid: `CA${uniq}`, Status: 'completed', ConversationDuration: '95', CustomField: c.body.id })
      .expect(200);
    const act = await prisma.activity.findFirst({ where: { leadId: lead.id, type: 'CALL', callOutcome: 'CONNECTED' } });
    expect(act?.durationSec).toBe(95);
    const inc = await http.get(`/api/webhooks/exotel/${org.webhookKey}/connect?CallSid=CI${uniq}&CallFrom=09876500123&CallTo=08047112345`).expect(200);
    expect(inc.text).toMatch(/^0?\d{10}$/);
    const newLead = await prisma.lead.findFirstOrThrow({ where: { organizationId: broker.orgId, phone: { contains: '9876500123' } } });
    expect(newLead.source).toBe('HOUSING');
    global.fetch = realFetch;
  });

  it('ranking: response speed + rating → rankScore, copied to listings for search order', async () => {
    await prisma.organization.update({ where: { id: broker.orgId }, data: { verification: 'VERIFIED', rating: 4.8, reviewCount: 10 } });
    await http.post('/api/admin/ranking/recompute').set(auth(admin)).expect(201);
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: broker.orgId } });
    expect(org.rankScore).toBeGreaterThanOrEqual(60);
    const l = await prisma.listing.findUniqueOrThrow({ where: { id: coListing.id } });
    expect(l.rankBoost).toBe(org.rankScore);
    const wr = await http.get('/api/broker/weekly-report').set(auth(broker.token)).expect(200);
    expect(wr.body.summary.leads).toBeGreaterThan(0);
  });

  // ------------------------------------------------------------------ Phase C
  it('commute search: listings near an office hub with estimated minutes', async () => {
    const query = { officeHub: 'golf-course-extension', maxCommute: 60, sort: 'commute', commuteMode: 'car' };
    const local = await http.get('/api/listings').query(query).expect(200);
    const fallback = local.body.items.find((i: any) => i.id === coListing.id);
    expect(fallback?.commute).toMatchObject({ hub: 'Golf Course Extension', mode: 'car', basis: 'locality' });
    const centroidMap = await http.get('/api/listings/map').query(query).expect(200);
    expect(centroidMap.body.find((i: any) => i.id === coListing.id)?.commute.basis).toBe('locality');
    const locality = await prisma.locality.findUniqueOrThrow({ where: { id: localityId } });
    await prisma.listing.update({ where: { id: coListing.id }, data: { latitude: locality.latitude + 0.001, longitude: locality.longitude } });
    try {
      const results = await http.get('/api/listings').query(query).expect(200);
      const map = await http.get('/api/listings/map').query(query).expect(200);
      const commute = results.body.items.find((i: any) => i.id === coListing.id)?.commute;
      expect(commute).toMatchObject({ mode: 'car', basis: 'property' });
      expect(commute.minutes).toBeLessThanOrEqual(60);
      expect(map.body.find((i: any) => i.id === coListing.id)?.commute).toEqual(commute);

      const excluded = [
        { ...query, officeHub: 'manesar', maxCommute: 15 },
        { ...query, officeHub: 'aerocity', commuteMode: 'metro' },
        { ...query, maxPrice: 10000 },
        { ...query, bbox: '77.12,28.49,77.17,28.52' },
      ];
      for (const filters of excluded) {
        const list = await http.get('/api/listings').query(filters).expect(200);
        const points = await http.get('/api/listings/map').query(filters).expect(200);
        expect(list.body.items.map((i: any) => i.id)).not.toContain(coListing.id);
        expect(points.body.map((i: any) => i.id)).not.toContain(coListing.id);
      }
      await http
        .get('/api/listings')
        .query({ ...query, commuteMode: 'invalid' })
        .expect(400);
    } finally {
      await prisma.listing.update({ where: { id: coListing.id }, data: { latitude: null, longitude: null } });
    }
  });

  it('SEO landing pages resolve to filters and appear in combos', async () => {
    const ok = await http.get('/api/public/seo/3-bhk-furnished-flats-for-rent-in-sector-65-gurgaon').expect(200);
    expect(ok.body.title).toBe('3 BHK Furnished Flats for Rent in Sector 65, Gurgaon');
    expect(ok.body.count).toBeGreaterThan(0);
    expect(ok.body.filters).toMatchObject({ localities: 'sector-65-gurgaon', bedrooms: '3', furnishing: 'FULLY_FURNISHED' });
    await http.get('/api/public/seo/2-bhk-pg-for-rent-in-sector-65-gurgaon').expect(404);
    await http.get('/api/public/seo/flats-for-rent-in-no-such-place').expect(404);
    const combos = await http.get('/api/public/seo-combos?locality=sector-65-gurgaon').expect(200);
    expect(combos.body.map((c: any) => c.slug)).toContain('3-bhk-flats-for-rent-in-sector-65-gurgaon');
  });

  it('visit slot booking creates lead + visit; full slots are refused; tenant gets reminders', async () => {
    await http
      .patch('/api/broker/visit-slots')
      .set(auth(broker.token))
      .send({ days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '21:00', slotMinutes: 60, maxPerSlot: 1 })
      .expect(200);
    const s1 = await http.get(`/api/listings/${coListing.id}/slots?days=3`).expect(200);
    expect(s1.body.bookable).toBe(true);
    const slot = s1.body.days.flatMap((d: any) => d.slots).find((x: any) => x.available > 0);
    const enquiryCount = () => prisma.enquiry.count({ where: { listingId: coListing.id, source: 'VISIT_BOOKING' } });
    const before = await enquiryCount();
    const book = () => http.post(`/api/listings/${coListing.id}/book-visit`).set(auth(tenant.token)).send({ at: slot.at, note: 'Evening better' });
    const results = await Promise.all([book(), book()]);
    expect(results.map((response) => response.status).sort()).toEqual([201, 400]);
    const booked = results.find((response) => response.status === 201)!;
    expect(booked.body.visit.bookedByTenant).toBe(true);
    expect(results.find((response) => response.status === 400)?.body.message).toContain('दूसरा समय चुनें');
    expect(await enquiryCount()).toBe(before + 1);
    await book().expect(400);
    const s2 = await http.get(`/api/listings/${coListing.id}/slots?days=3`).expect(200);
    expect(s2.body.days.flatMap((d: any) => d.slots).find((x: any) => x.at === slot.at).available).toBe(0);
    const mine = await http.get('/api/me/visits').set(auth(tenant.token)).expect(200);
    expect(mine.body[0].id).toBe(booked.body.visit.id);
    const svc = app.get(require('../src/modules/trust/visit-booking.service').VisitBookingService);
    const sent = await svc.sendTenantReminders(new Date(new Date(slot.at).getTime() - 60 * 60_000));
    expect(sent).toBeGreaterThanOrEqual(1);
    expect(await prisma.notification.findFirst({ where: { userId: tenant.id, kind: 'VISIT_REMINDER' } })).toBeTruthy();
  });

  it('visit verification needs a geo-tagged photo near the property', async () => {
    const loc = await prisma.locality.findFirstOrThrow({ where: { name: 'Sector 65' } });
    const far = { url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg', lat: loc.latitude + 0.05, lng: loc.longitude };
    await http
      .post(`/api/admin/listings/${coListing.id}/visit-verify`)
      .set(auth(admin))
      .send({ photos: [far] })
      .expect(400);
    await http
      .post(`/api/admin/listings/${coListing.id}/visit-verify`)
      .set(auth(broker.token))
      .send({ photos: [far] })
      .expect(403);
    const ok = await http
      .post(`/api/admin/listings/${coListing.id}/visit-verify`)
      .set(auth(admin))
      .send({ photos: [{ ...far, lat: loc.latitude + 0.002 }] })
      .expect(201);
    expect(ok.body.visitVerifiedAt).toBeTruthy();
    const filtered = await http.get('/api/listings?visitVerified=true').expect(200);
    expect(filtered.body.items.map((i: any) => i.id)).toContain(coListing.id);
  });

  it('verified tenant via office email (free domains refused)', async () => {
    await http.post('/api/me/work-email').set(auth(tenant.token)).send({ email: 'me@gmail.com' }).expect(400);
    await prisma.user.update({ where: { id: tenant.id }, data: { workEmail: `t.${uniq}@acme-corp.in` } });
    await prisma.otpCode.create({
      data: {
        email: `t.${uniq}@acme-corp.in`,
        purpose: 'WORK_EMAIL',
        codeHash: require('crypto').createHash('sha256').update('424242').digest('hex'),
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    await http.post('/api/me/work-email/verify').set(auth(tenant.token)).send({ code: '111111' }).expect(400);
    const v = await http.post('/api/me/work-email/verify').set(auth(tenant.token)).send({ code: '424242' }).expect(201);
    expect(v.body.tenantVerifiedAt).toBeTruthy();
    const e = await http
      .post('/api/enquiries')
      .set(auth(tenant.token))
      .send({ listingId: coListing.id, name: 'Tenant', phone: '9811100077', message: 'Interested' })
      .expect(201);
    void e;
    const lead = await prisma.lead.findFirstOrThrow({ where: { organizationId: broker.orgId, phone: { contains: '9811100077' } } });
    expect(lead.tags).toContain('verified-tenant');
  });

  it('locality reviews are public only after moderation', async () => {
    const society = `Test Towers ${uniq}`;
    const body = { societyName: society, water: 4, power: 5, safety: 4, parking: 3, connectivity: 4, maintenance: 4, pros: 'Quiet' };
    const r = await http.post('/api/localities/sector-65-gurgaon/reviews').set(auth(tenant.token)).send(body).expect(201);
    let pub = await http.get(`/api/public/localities/sector-65-gurgaon/reviews?society=${encodeURIComponent(society)}`).expect(200);
    expect(pub.body.count).toBe(0);
    await http.patch(`/api/admin/locality-reviews/${r.body.id}`).set(auth(admin)).send({ status: 'APPROVED' }).expect(200);
    pub = await http.get(`/api/public/localities/sector-65-gurgaon/reviews?society=${encodeURIComponent(society)}`).expect(200);
    expect(pub.body.count).toBe(1);
    expect(pub.body.avg.power).toBe(5);
    expect(pub.body.items[0].userId).toBeUndefined();
  });

  it('keeps owner reports scoped to the owner and ends access on expiry, rotation, or revocation', async () => {
    const owner = await prisma.owner.create({
      data: { organizationId: broker.orgId, name: 'Report owner', phone: '9811100084', email: email('report-owner') },
    });
    const anotherOwner = await prisma.owner.create({ data: { organizationId: broker.orgId, name: 'Another owner', phone: '9811100085' } });
    const listing = await createAndApprove(broker.token, { price: 27500 });
    await prisma.listing.update({ where: { id: listing.id }, data: { ownerId: owner.id } });
    const inventory = await prisma.inventoryItem.create({
      data: { organizationId: broker.orgId, ownerRecordId: owner.id, purpose: 'RENT', availability: 'AVAILABLE', rent: 35000 },
    });
    const unrelated = await prisma.inventoryItem.create({ data: { organizationId: broker.orgId, ownerRecordId: anotherOwner.id, purpose: 'RENT' } });
    await prisma.enquiry.create({
      data: { listingId: listing.id, organizationId: broker.orgId, name: 'Test Renter', phone: '9811100086', email: email('private-enquiry') },
    });
    await prisma.enquiry.create({ data: { listingId: listing.id, organizationId: referred.orgId, name: 'Other Firm', phone: '9811100087' } });
    await prisma.tenancy.create({
      data: {
        organizationId: broker.orgId,
        inventoryId: inventory.id,
        ownerId: owner.id,
        tenantName: 'Private Renter',
        tenantPhone: '9811100088',
        rent: 35000,
        startDate: suiteStart,
        endDate: new Date(suiteStart.getTime() + 86_400_000),
      },
    });

    const route = `/api/broker/owners/${owner.id}/report-link`;
    const reportPath = (url: string) => `/api/public/owner-report/${new URL(url).pathname.split('/').at(-1)}`;
    await http.get(route).set(auth(referred.token)).expect(404);
    const weekly = `/api/broker/owners/${owner.id}/weekly-report`;
    const enabled = await http.put(weekly).set(auth(broker.token)).send({ on: true }).expect(200);
    expect(enabled.body.weeklyReport).toBe(true);
    const first = reportPath(enabled.body.url);
    const report = await http.get(first).expect(200);
    expect(report.headers['cache-control']).toBe('private, no-store');
    expect(report.headers['referrer-policy']).toBe('no-referrer');
    expect(report.body.listings.map((item: { id: string }) => item.id)).toEqual([listing.id, inventory.id]);
    expect(report.body.listings[0]).toMatchObject({ price: 27500, enquiries30d: 1 });
    expect(report.body.listings[1]).toMatchObject({ price: 35000, slug: null, tenancy: { rent: 35000 } });
    expect(report.body.recentEnquiries).toEqual([expect.objectContaining({ name: 'Test R.', listingId: listing.id })]);
    [unrelated.id, 'Private Renter', '9811100086', '9811100088', 'private-enquiry'].forEach((value) => expect(report.text).not.toContain(value));

    const next = await http.post(route).set(auth(broker.token)).send({ expiresInDays: 4 }).expect(201);
    const replaced = reportPath(next.body.url);
    await http.get(first).expect(404);
    await http.get(replaced).expect(200);
    await prisma.owner.update({ where: { id: owner.id }, data: { reportExpiresAt: new Date(Date.now() - 1000) } });
    await http.get(replaced).expect(404);
    expect((await http.get(route).set(auth(broker.token)).expect(200)).body.url).toBeNull();

    const ready = await http.post(route).set(auth(broker.token)).send({}).expect(201);
    await http.delete(route).set(auth(broker.token)).expect(200);
    await http.get(reportPath(ready.body.url)).expect(404);
    expect((await http.get(route).set(auth(broker.token)).expect(200)).body).toEqual({ url: null, expiresAt: null, weeklyReport: false });
  });

  it('locality reviews keep edits private, protect moderation revisions, and accept one report per reviewer', async () => {
    const slug = 'sector-65-gurgaon';
    const societyName = `Edited Towers ${uniq}`;
    const url = `/api/localities/${slug}/reviews`;
    const publicUrl = `/api/public/localities/${slug}/reviews?society=${encodeURIComponent(societyName)}`;
    const ratings = { water: 4, power: 4, safety: 4, parking: 4, connectivity: 4, maintenance: 4 };
    const initial = await http
      .post(url)
      .set(auth(tenant.token))
      .send({ societyName, ...ratings, pros: 'Quiet' })
      .expect(201);
    const id = initial.body.id as string;
    const adminUrl = `/api/admin/locality-reviews/${id}`;
    const approved = await http.patch(adminUrl).set(auth(admin)).send({ status: 'APPROVED', revision: initial.body.revision }).expect(200);
    await http
      .post(url + '/' + id + '/report')
      .set(auth(tenant.token))
      .send({ reason: 'SPAM' })
      .expect(400);
    const reporter = await prisma.user.create({
      data: { name: 'Review reporter', email: email('locality-reporter'), role: 'USER' },
      include: { organization: true },
    });
    const other = (await app.get(AuthService).issue(reporter)).accessToken;
    const report = () =>
      http
        .post(url + '/' + id + '/report')
        .set(auth(other))
        .send({ reason: 'ABUSE', details: 'Report for staff' })
        .expect(201);
    await Promise.all([report(), report()]);
    await http
      .get(adminUrl + '/reports')
      .set(auth(other))
      .expect(403);
    const reports = await http
      .get(adminUrl + '/reports')
      .set(auth(admin))
      .expect(200);
    expect(reports.body).toHaveLength(1);
    expect(reports.body[0].reporterId).toBeUndefined();
    const own = await http
      .get(url + '/mine')
      .query({ society: societyName })
      .set(auth(tenant.token))
      .expect(200);
    expect(own.body).toMatchObject({ id, status: 'APPROVED', pros: 'Quiet' });
    expect(
      (
        await http
          .get(url + '/mine')
          .query({ society: societyName })
          .set(auth(other))
          .expect(200)
      ).text,
    ).toBe('');
    const edited = await http
      .post(url)
      .set(auth(tenant.token))
      .send({ societyName, ...ratings, power: 2, pros: 'Edited' })
      .expect(201);
    expect(edited.body).toMatchObject({ id, status: 'PENDING', pros: 'Edited' });
    expect((await http.get(publicUrl).expect(200)).body.count).toBe(0);
    await http.patch(adminUrl).set(auth(admin)).send({ status: 'APPROVED', revision: approved.body.revision }).expect(409);
    const approvedEdit = await http.patch(adminUrl).set(auth(admin)).send({ status: 'APPROVED', revision: edited.body.revision }).expect(200);
    await report();
    await http
      .post(adminUrl + '/reports/dismiss')
      .set(auth(admin))
      .send({ revision: approvedEdit.body.revision })
      .expect(201);
    const published = await http.get(publicUrl).expect(200);
    expect(published.body.count).toBe(1);
    expect(published.body.avg.power).toBe(2);
    expect(published.body.items[0]).toMatchObject({ pros: 'Edited' });
  });

  it('token record: tenant claims, broker confirms → listing on hold + lead in negotiation', async () => {
    const info = await http.get(`/api/listings/${coListing.id}/token-info`).set(auth(tenant.token)).expect(200);
    expect(info.body.org.upiId).toBe('arjun@okicici');
    const t = await http.post(`/api/listings/${coListing.id}/token`).set(auth(tenant.token)).send({ amount: 10000, mode: 'UPI', ref: 'UTR999' }).expect(201);
    const list = await http.get('/api/broker/tokens').set(auth(broker.token)).expect(200);
    expect(list.body.map((x: any) => x.id)).toContain(t.body.id);
    await http.patch(`/api/broker/tokens/${t.body.id}`).set(auth(referred.token)).send({ status: 'RECEIVED' }).expect(404);
    await http.patch(`/api/broker/tokens/${t.body.id}`).set(auth(broker.token)).send({ status: 'RECEIVED' }).expect(200);
    const l = await prisma.listing.findUniqueOrThrow({ where: { id: coListing.id } });
    expect(l.tokenReceivedAt).toBeTruthy();
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: t.body.leadId } });
    expect(lead.stage).toBe('NEGOTIATION');
    await http.patch(`/api/broker/tokens/${t.body.id}`).set(auth(broker.token)).send({ status: 'REFUNDED' }).expect(200);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: coListing.id } })).tokenReceivedAt).toBeNull();
  });

  it('token record: concurrent confirmation is idempotent and the hold lasts until the last verified claim closes', async () => {
    const claim = async (ref: string) => {
      const response = await http.post(`/api/listings/${coListing.id}/token`).set(auth(tenant.token)).send({ amount: 5000, mode: 'UPI', ref }).expect(201);
      return response.body.id as string;
    };
    const first = await claim('TOKEN-FIRST');
    const second = await claim('TOKEN-SECOND');
    const pending = await claim('TOKEN-PENDING');
    const update = (id: string, status: string) => http.patch(`/api/broker/tokens/${id}`).set(auth(broker.token)).send({ status });
    const hold = async () => (await prisma.listing.findUniqueOrThrow({ where: { id: coListing.id } })).tokenReceivedAt;
    expect(await hold()).toBeNull();
    await update(pending, 'REFUNDED').expect(400);
    await Promise.all([update(first, 'RECEIVED').expect(200), update(first, 'RECEIVED').expect(200), update(second, 'RECEIVED').expect(200)]);
    expect(await prisma.auditLog.count({ where: { entity: 'TokenPayment', entityId: first, action: 'token.received' } })).toBe(1);
    const originalHold = await hold();
    expect(originalHold).toBeTruthy();
    await update(first, 'REFUNDED').expect(200);
    await update(pending, 'CANCELLED').expect(200);
    expect(await hold()).toEqual(originalHold);
    await update(second, 'REFUNDED').expect(200);
    expect(await hold()).toBeNull();
    await update(second, 'RECEIVED').expect(403);
  });

  it('keeps payer evidence private and requires explicit token verification permission for Agents and Sub-Broker Admins', async () => {
    const policy = await app.get(ModulesService).all();
    const operatorEmail = `admin.${process.env.E2E_UNIQ}@e2e.test`;
    const operator = await prisma.user.findFirstOrThrow({ where: { email: operatorEmail, role: 'SUPER_ADMIN' } });
    const actor = { id: operator.id, role: operator.role, orgId: null, email: operatorEmail };
    await app.get(ModulesService).save('visit_tokens', { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] }, actor);
    try {
      const claim = await http
        .post(`/api/listings/${coListing.id}/token`)
        .set(auth(tenant.token))
        .send({ amount: 4000, mode: 'UPI', ref: 'PRIVATE-TOKEN' })
        .expect(201);
      const id = claim.body.id as string;
      const mine = `/api/me/tokens/${id}/proof`;
      const brokerProof = `/api/broker/tokens/${id}/proof`;
      const proof = await http
        .post(mine + '/upload')
        .set(auth(tenant.token))
        .send({ contentType: 'image/png' })
        .expect(201);
      expect(proof.body.publicUrl).toBeUndefined();
      const uploadPath = new URL(proof.body.uploadUrl).pathname;
      const bytes = await sharp({ create: { width: 20, height: 18, channels: 3, background: '#3264a8' } })
        .png()
        .toBuffer();
      await http.put(uploadPath).set('Content-Type', 'image/png').send(bytes).expect(200);
      await http.patch(mine).set(auth(referred.token)).send({ proofMediaId: proof.body.proofMediaId }).expect(404);
      const attached = await http.patch(mine).set(auth(tenant.token)).send({ proofMediaId: proof.body.proofMediaId }).expect(200);
      expect(attached.body).toMatchObject({ hasProof: true, status: 'CLAIMED' });
      expect(attached.body.proofMediaId).toBeUndefined();
      expect((await prisma.listing.findUniqueOrThrow({ where: { id: coListing.id } })).tokenReceivedAt).toBeNull();
      await http.get('/api/media/f/' + proof.body.proofMediaId).expect(404);
      await http.get(brokerProof).set(auth(referred.token)).expect(404);
      await http.get(brokerProof).set(auth(broker.token)).expect('Cache-Control', 'private, no-store').expect(200);
      await http
        .get(mine + '?render=page')
        .set(auth(tenant.token))
        .expect(200);

      const staff = async (name: string, role: 'BROKER_AGENT' | 'SUB_BROKER_ADMIN', grants: string[]) => {
        const user = await prisma.user.create({
          data: { name, email: email(name), organizationId: broker.orgId, role, delegatedPermissions: grants },
          include: { organization: true },
        });
        return (await app.get(AuthService).issue(user)).accessToken;
      };
      const agent = await staff('token-viewer', 'BROKER_AGENT', [ROLE_PERMISSIONS_MARKER, 'visit_tokens:view']);
      const granted = await staff('token-verifier', 'BROKER_AGENT', [ROLE_PERMISSIONS_MARKER, 'visit_tokens:view', 'visit_tokens:verify_token_payment']);
      const ungranted = await staff('token-ungranted', 'BROKER_AGENT', []);
      const delegated = await staff('token-manager', 'SUB_BROKER_ADMIN', ['visit_tokens:view', 'visit_tokens:verify_token_payment']);
      const ungrantedManager = await staff('token-manager-viewer', 'SUB_BROKER_ADMIN', ['visit_tokens:view']);
      await http.get(brokerProof).set(auth(agent)).expect(200);
      await http.get(brokerProof).set(auth(ungranted)).expect(403);
      for (const token of [agent, ungranted, ungrantedManager]) {
        await http.patch(`/api/broker/tokens/${id}`).set(auth(token)).send({ status: 'RECEIVED' }).expect(403);
      }
      await http.patch(`/api/broker/tokens/${id}`).set(auth(granted)).send({ status: 'RECEIVED' }).expect(200);
      await http.patch(mine).set(auth(tenant.token)).send({ proofMediaId: proof.body.proofMediaId }).expect(200);
      await http
        .post(mine + '/upload')
        .set(auth(tenant.token))
        .send({ contentType: 'image/png' })
        .expect(409);
      const refund = await http.patch(`/api/broker/tokens/${id}`).set(auth(delegated)).send({ status: 'REFUNDED' }).expect(200);
      expect(refund.body.verifiedAt).toBeTruthy();
      expect((await prisma.listing.findUniqueOrThrow({ where: { id: coListing.id } })).tokenReceivedAt).toBeNull();
    } finally {
      await app.get(ModulesService).save('visit_tokens', policy.visit_tokens, actor);
    }
  });

  it('contact reveal shows the tracked ExoPhone for firms using Exotel', async () => {
    const r = await http.post(`/api/listings/${coListing.id}/contact`).set(auth(tenant.token)).expect(201);
    expect(r.body).toMatchObject({ phone: '08047112345', tracked: true });
  });

  it('three distinct reports send a live listing back to review', async () => {
    const victim = await createAndApprove(broker.token, { price: 45000 });
    const reporters = await Promise.all(
      [1, 2, 3].map(
        async (n) =>
          (
            await http
              .post('/api/auth/register')
              .send({ name: `Reporter ${n}`, email: email(`rep${n}`), password: 'Passw0rd!' })
              .expect(201)
          ).body.accessToken,
      ),
    );
    for (const [i, tok] of reporters.entries()) {
      await http
        .post(`/api/listings/${victim.id}/report`)
        .set(auth(tok))
        .send({ reason: 'FAKE', details: `r${i}` })
        .expect(201);
      const l = await prisma.listing.findUniqueOrThrow({ where: { id: victim.id } });
      expect(l.status).toBe(i < 2 ? 'ACTIVE' : 'PENDING_REVIEW');
    }
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: victim.id } })).moderationFlags).toContain('REPORTED');
  });

  // ------------------------------------------------------------------ Phase D
  it('flatmates: compatible matches, phone only after mutual accept', async () => {
    const other = (
      await http
        .post('/api/auth/register')
        .send({ name: 'Flat Mate', email: email('fm2'), password: 'Passw0rd!', phone: '9811100088' })
        .expect(201)
    ).body;
    const base = {
      lookingFor: 'FLATMATE',
      gender: 'FEMALE',
      prefGender: 'FEMALE',
      budgetMax: 20000,
      localityIds: [localityId],
      officeHub: 'cyber-city',
      food: 'VEG',
    };
    await http
      .post('/api/flatmates/me')
      .set(auth(tenant.token))
      .send({ ...base, budgetMin: 30000 })
      .expect(400);
    await http
      .post('/api/flatmates/me')
      .set(auth(tenant.token))
      .send({ ...base, moveInBy: '2027-01-15' })
      .expect(201);
    await http
      .post('/api/flatmates/me')
      .set(auth(other.accessToken))
      .send({ ...base, lookingFor: 'ROOM', budgetMax: 18000, moveInBy: '2027-01-22', about: 'Room available. Call +91 98111 00088 or mail me@example.test.' })
      .expect(201);
    const m = await http.get('/api/flatmates/matches').set(auth(tenant.token)).expect(200);
    const hit = m.body.find((x: any) => x.userId === other.user.id);
    expect(hit.score).toBeGreaterThan(80);
    expect(hit.reasons).toEqual(expect.arrayContaining(['room', 'locality', 'office', 'budget', 'moveIn']));
    expect(hit.phone).toBeUndefined();
    expect(hit.about).not.toContain('98111');
    expect(hit.about).not.toContain('me@example.test');

    const from = auth(tenant.token);
    const to = auth(other.accessToken);
    const request = await http.post(`/api/flatmates/connect/${other.user.id}`).set(from).send({ message: 'Hi! See https://example.test/contact' }).expect(201);
    const repeated = await http.post(`/api/flatmates/connect/${other.user.id}`).set(from).send({ message: 'Retry' }).expect(201);
    expect(repeated.body.id).toBe(request.body.id);
    expect(await prisma.notification.count({ where: { userId: other.user.id, kind: 'FLATMATE_REQUEST' } })).toBe(1);
    const sent = await http.get('/api/flatmates/connections').set(from).expect(200);
    expect(sent.body[0].other.phone).toBeNull();
    expect(sent.body[0].message).not.toContain('https://');
    await http.patch(`/api/flatmates/connections/${request.body.id}`).set(from).send({ status: 'ACCEPTED' }).expect(403);
    await http.patch(`/api/flatmates/connections/${request.body.id}`).set(to).send({ status: 'DECLINED' }).expect(200);
    await http.patch(`/api/flatmates/connections/${request.body.id}`).set(to).send({ status: 'ACCEPTED' }).expect(409);
    await http.post(`/api/flatmates/connect/${tenant.id}`).set(to).send({}).expect(409);
    expect((await http.get('/api/flatmates/connections').set(from).expect(200)).body[0]).toMatchObject({ status: 'DECLINED', other: { phone: null } });

    await http.post(`/api/flatmates/blocked/${other.user.id}`).set(from).send({}).expect(201);
    expect((await http.get('/api/flatmates/blocked').set(from).expect(200)).body).toEqual([{ id: other.user.id, name: 'Flat' }]);
    expect((await http.get('/api/flatmates/blocked').set(to).expect(200)).body).toEqual([]);
    expect((await http.get('/api/flatmates/connections').set(from).expect(200)).body).toEqual([]);
    expect((await http.get('/api/flatmates/matches').set(to).expect(200)).body.map((row: any) => row.userId)).not.toContain(tenant.id);
    await http.post(`/api/flatmates/connect/${tenant.id}`).set(to).send({}).expect(400);
    await http.delete(`/api/flatmates/blocked/${other.user.id}`).set(from).expect(200);
    expect((await http.get('/api/flatmates/connections').set(from).expect(200)).body).toEqual([]);

    const [left, right] = await Promise.all([
      http.post(`/api/flatmates/connect/${other.user.id}`).set(from).send({}).expect(201),
      http.post(`/api/flatmates/connect/${tenant.id}`).set(to).send({}).expect(201),
    ]);
    expect(left.body.id).toBe(right.body.id);
    expect(left.body.id).not.toBe(request.body.id);
    const mine = await http.get('/api/flatmates/connections').set(from).expect(200);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].other.phone).toContain('9811100088');

    const reportPath = `/api/flatmates/profiles/${other.user.id}/report`;
    const reports = await Promise.all([
      http.post(reportPath).set(from).send({ reason: 'SPAM' }).expect(201),
      http.post(reportPath).set(from).send({ reason: 'SPAM' }).expect(201),
    ]);
    expect(reports[0].body.id).toBe(reports[1].body.id);
    const reportId = reports[0].body.id;
    await http.get('/api/admin/flatmates/reports').set(from).expect(403);
    const queue = await http.get('/api/admin/flatmates/reports').set(auth(admin)).expect(200);
    expect(queue.body.find((row: any) => row.id === reportId)).not.toHaveProperty('reporterId');
    await http.patch(`/api/admin/flatmates/reports/${reportId}`).set(auth(admin)).send({ action: 'HIDE' }).expect(200);
    await http.patch(`/api/admin/flatmates/reports/${reportId}`).set(auth(admin)).send({ action: 'DISMISS' }).expect(409);
    await http.post('/api/flatmates/me').set(to).send(base).expect(201);
    expect((await http.get('/api/flatmates/connections').set(from).expect(200)).body).toEqual([]);
    expect((await http.get('/api/flatmates/matches').set(from).expect(200)).body.map((row: any) => row.userId)).not.toContain(other.user.id);
    await http
      .post('/api/flatmates/me')
      .set(from)
      .send({ ...base, isActive: false })
      .expect(201);
    expect((await http.get('/api/flatmates/matches').set(from).expect(200)).body).toEqual([]);
    await http.post('/api/flatmates/me').set(from).send(base).expect(201);
  });

  it('rent agreement draft PDF', async () => {
    const a = await http
      .post('/api/agreements')
      .set(auth(tenant.token))
      .send({
        landlordName: 'Mr Owner',
        tenantName: 'Tenant',
        propertyAddress: 'Flat 101, Sector 65, Gurugram',
        rent: 45000,
        deposit: 90000,
        startDate: '2026-11-01',
        lockInMonths: 6,
        escalationPct: 5,
      })
      .expect(201);
    const pdf = await http.get(`/api/agreements/${a.body.id}/pdf`).set(auth(tenant.token)).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    await http.get(`/api/agreements/${a.body.id}/pdf`).set(auth(broker.token)).expect(404);
  });

  it('move-in services: admin partners, public list, user request', async () => {
    const p = await http
      .post('/api/admin/services')
      .set(auth(admin))
      .send({ category: 'PACKERS', name: `Gurgaon Movers ${uniq}`, offer: '10% off' })
      .expect(201);
    const list = await http.get('/api/public/services?category=PACKERS').expect(200);
    expect(list.body.map((x: any) => x.id)).toContain(p.body.id);
    expect(list.body[0].phone).toBeUndefined();
    const customer = auth(tenant.token);
    const staff = auth(admin);
    const stranger = auth(broker.token);
    const privatePartner = await http
      .post('/api/admin/services')
      .set(staff)
      .send({ category: 'PACKERS', name: `Managed Movers ${uniq}`, visibility: 'PRIVATE' })
      .expect(201);
    expect((await http.get('/api/public/services?category=PACKERS').expect(200)).body.map((vendor: { id: string }) => vendor.id)).not.toContain(
      privatePartner.body.id,
    );
    await http.get('/api/admin/service-requests/vendors').set(stranger).expect(403);
    expect((await http.get('/api/admin/service-requests/vendors').set(staff).expect(200)).body).toContainEqual(
      expect.objectContaining({ id: privatePartner.body.id, visibility: 'PRIVATE' }),
    );
    const requestInput = { partnerId: p.body.id, name: 'Tenant', phone: '9811100077', clientKey: require('node:crypto').randomUUID() };
    await http
      .post('/api/services/requests')
      .set(customer)
      .send({ ...requestInput, partnerId: privatePartner.body.id })
      .expect(404);
    const [created, repeated] = await Promise.all([
      http.post('/api/services/requests').set(customer).send(requestInput).expect(201),
      http.post('/api/services/requests').set(customer).send(requestInput).expect(201),
    ]);
    const id = created.body.id;
    expect(repeated.body.id).toBe(id);
    const customerAction = `/api/services/requests/${id}/actions`;
    const staffAction = `/api/admin/service-requests/${id}/actions`;
    const adminRows = await http.get('/api/admin/service-requests').set(staff).expect(200);
    expect(adminRows.body.some((row: any) => row.id === id)).toBe(true);
    await http.get('/api/admin/services').set(customer).expect(403);
    await http.post(staffAction).set(customer).send({ action: 'quote', amountPaise: 120000, details: 'Packing and travel' }).expect(403);
    await http.post(customerAction).set(stranger).send({ action: 'accept', version: 1 }).expect(404);

    const slot = new Date(Date.now() + 86_400_000).toISOString();
    await http.post(staffAction).set(staff).send({ action: 'schedule', slot }).expect(409);
    const first = await http.post(staffAction).set(staff).send({ action: 'quote', amountPaise: 120000, details: 'Packing and travel' }).expect(201);
    expect(first.body).toMatchObject({ status: 'QUOTED', quote: { version: 1, amountPaise: 120000, acceptedAt: null } });
    await http.post(customerAction).set(customer).send({ action: 'accept', version: 1 }).expect(201);
    const scheduled = await http.post(staffAction).set(staff).send({ action: 'schedule', slot }).expect(201);
    expect(scheduled.body).toMatchObject({ status: 'SCHEDULED', slot });
    const changed = await http
      .post(staffAction)
      .set(staff)
      .send({ action: 'quote', partnerId: privatePartner.body.id, amountPaise: 143050, details: 'Packing, travel and stairs' })
      .expect(201);
    expect(changed.body).toMatchObject({
      status: 'QUOTED',
      slot: null,
      quote: { version: 2, acceptedAt: null, amountPaise: 143050, partnerId: privatePartner.body.id },
    });
    await http.post(customerAction).set(customer).send({ action: 'accept', version: 1 }).expect(409);
    await http.patch(`/api/admin/service-requests/${id}`).set(staff).send({ status: 'DONE' }).expect(409);
    await http.delete(`/api/admin/service-requests/${id}`).set(staff).expect(409);

    await http.post(customerAction).set(customer).send({ action: 'message', note: 'Please confirm the stairs service.' }).expect(201);
    await http.post(staffAction).set(staff).send({ action: 'message', note: 'Stairs service is included.' }).expect(201);
    await http.post(customerAction).set(customer).send({ action: 'accept', version: 2 }).expect(201);
    await http.post(staffAction).set(staff).send({ action: 'schedule', slot }).expect(201);
    await http.post(staffAction).set(staff).send({ action: 'begin' }).expect(201);
    await http.post(customerAction).set(customer).send({ action: 'cancel' }).expect(409);
    await http.post(staffAction).set(staff).send({ action: 'complete' }).expect(201);
    const own = await http.get('/api/services/requests').set(customer).expect(200);
    const record = own.body.find((row: any) => row.id === id);
    expect(record.status).toBe('DONE');
    expect(record.quote.partnerName).toBe(privatePartner.body.name);
    expect(record.timeline.filter((event: any) => event.action === 'message').map((event: any) => event.author)).toEqual(['STAFF', 'CUSTOMER']);
    expect(record.timeline.every((event: any) => !('actorId' in event))).toBe(true);
    expect((await http.get('/api/services/requests').set(stranger).expect(200)).body.map((row: any) => row.id)).not.toContain(id);
    expect(await prisma.serviceRequestQuote.count({ where: { requestId: id, acceptedAt: { not: null } } })).toBe(2);
  });

  it('answers the firm bot only from separately enabled publications and revokes disabled property links', async () => {
    const permitted = await createAndApprove(broker.token, { bedrooms: 5, price: 64211 });
    const omitted = await createAndApprove(broker.token, { bedrooms: 5, price: 65311 });
    const differentFirm = await createAndApprove(referred.token, { bedrooms: 5, price: 66411 });
    const path = '/api/broker/whatsapp-search/listings';
    await http.get(path).set(auth(tenant.token)).expect(403);
    await http.put(`${path}/${differentFirm.id}`).set(auth(broker.token)).send({ enabled: true }).expect(404);
    await http.put(`${path}/${differentFirm.id}`).set(auth(referred.token)).send({ enabled: true }).expect(200);
    await http.put(`${path}/${permitted.id}`).set(auth(broker.token)).send({ enabled: true }).expect(200);
    await prisma.listing.update({ where: { id: permitted.id }, data: { address: 'Hidden unit', contactName: 'Hidden owner', contactPhone: '9876543210' } });
    const bot = app.get(WaBotService);
    const transport = jest.spyOn(app.get(WhatsAppService), 'send').mockResolvedValue({} as never);
    try {
      const phone = '+919811899981';
      const conv = await prisma.conversation.create({
        data: { channel: 'WHATSAPP', organizationId: broker.orgId, contactPhone: phone, contactKey: phone, lastInboundAt: new Date() },
      });
      const inbound = async (body: string, id = conv.id, firm = broker.orgId) => {
        const message = await prisma.message.create({ data: { conversationId: id, direction: 'INBOUND', body } });
        return bot.onFirmMessage(firm, id, message.id);
      };
      const reply = await inbound('5 BHK Sector 65 under 80k');
      expect(reply).toContain('64,211');
      expect(reply).not.toContain('65,311');
      expect(reply).not.toContain('66,411');
      expect(transport).toHaveBeenCalledWith(broker.orgId, phone, expect.anything(), expect.objectContaining({ ownNumberOnly: true }));
      expect(await inbound('5 BHK Sector 65 under 80k', conv.id, referred.orgId)).toBeNull();
      const client = await inbound('visit 1');
      const token = client!.split('/').at(-1);
      const detail = await http.get(`/api/public/wabot/properties/${token}`).expect(200);
      expect(detail.body).toMatchObject({ price: 64211, bedrooms: 5 });
      for (const value of ['Hidden unit', 'Hidden owner', '9876543210', permitted.slug]) expect(detail.text).not.toContain(value);
      await inbound('save 1');
      expect(await inbound('shortlist')).toContain('64,211');
      await inbound('alert');
      expect((await prisma.firmWhatsAppSearch.findUnique({ where: { conversationId: conv.id } }))?.alerts).toBe(true);
      await prisma.firmWhatsAppSearch.update({ where: { conversationId: conv.id }, data: { lastAlertAt: new Date(Date.now() - 60_000) } });
      const beforeAlert = transport.mock.calls.length;
      await bot.sendFirmAlerts(new Date());
      expect(transport.mock.calls.slice(beforeAlert)).toEqual([
        [broker.orgId, phone, expect.objectContaining({ text: expect.stringContaining('64,211') }), expect.objectContaining({ ownNumberOnly: true })],
      ]);
      await inbound('STOP');
      expect((await prisma.firmWhatsAppSearch.findUnique({ where: { conversationId: conv.id } }))?.alerts).toBe(false);
      expect(await inbound('5 BHK Sector 65 under 80k')).toBeNull();

      await http.put(`${path}/${permitted.id}`).set(auth(broker.token)).send({ enabled: false }).expect(200);
      await http.get(`/api/public/wabot/properties/${token}`).expect(404);
      await http.put(`${path}/${permitted.id}`).set(auth(broker.token)).send({ enabled: true }).expect(200);
      await http.get(`/api/public/wabot/properties/${token}`).expect(404);
      await prisma.listing.update({ where: { id: omitted.id }, data: { status: 'ARCHIVED' } });
      await http.put(`${path}/${omitted.id}`).set(auth(broker.token)).send({ enabled: true }).expect(404);
    } finally {
      transport.mockRestore();
    }
  });

  it('makes a firm-owned batch of image copies without publishing selected photos', async () => {
    const image = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#659da3' } })
      .jpeg()
      .toBuffer();
    const files = [{ name: 'room.jpg', base64: image.toString('base64') }];
    const input = { files, branding: { watermark: true, position: 'tr' }, options: { rotation: 0, crop: 'square', quality: 80 } };
    const result = await http.post('/api/broker/branding/variants').set(auth(broker.token)).send(input).expect(201);
    expect(result.body.files).toHaveLength(1);
    expect(result.body.files[0]).toMatchObject({ name: 'room-edited.jpg' });
    const output = Buffer.from(result.body.files[0].base64, 'base64');
    expect(output.length).toBe(result.body.files[0].bytes);
    const dimensions = await sharp(output).metadata();
    expect(dimensions.width).toBe(dimensions.height);
    expect(dimensions.exif).toBeUndefined();
    await http.post('/api/broker/branding/variants').set(auth(tenant.token)).send(input).expect(403);
    await http
      .post('/api/broker/branding/variants')
      .set(auth(broker.token))
      .send({ ...input, files: [{ name: 'text.jpg', base64: 'aGVsbG8h' }] })
      .expect(400);
  });

  it('keeps exact source bytes private when an uploaded listing photo is enhanced', async () => {
    const source = await sharp({ create: { width: 560, height: 320, channels: 3, background: '#506b7b' } })
      .jpeg()
      .toBuffer();
    const store = app.get(require('../src/core/media/local-storage.service').LocalStorageService);
    await http
      .put('/api/broker/branding')
      .set(auth(broker.token))
      .send({ photoBranding: { enhance: true } })
      .expect(200);
    try {
      const sign = store.presign('listing', 'image/jpeg', broker.orgId);
      const token = sign.uploadUrl.split('/').at(-1);
      await http
        .put('/api/media/upload/' + token)
        .set('Content-Type', 'image/jpeg')
        .send(source)
        .expect(200);
      const sourceId = require('node:crypto').createHash('sha256').update(sign.key).update(source).digest('hex').slice(0, 20);
      const originalKey = sign.key.replace(/^listing\//, 'rawphoto/').replace(/[^/]+$/, sourceId);
      expect((await store.read(originalKey)).body).toEqual(source);
      expect((await store.read(sign.key)).body).not.toEqual(source);
      await http
        .get('/api/media/f/' + originalKey)
        .set(auth(broker.token))
        .expect(404);
      await http.get('/api/media/f/' + originalKey).expect(404);
    } finally {
      await http
        .put('/api/broker/branding')
        .set(auth(broker.token))
        .send({ photoBranding: { enhance: false } })
        .expect(200);
    }
  });

  it('publishes approved visiting card contacts and disables QR, JSON and VCF together', async () => {
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: broker.orgId } });
    const adminUser = await prisma.user.findFirstOrThrow({ where: { organizationId: org.id, role: 'BROKER_ADMIN' } });
    const from = auth(broker.token);
    const settingsPath = '/api/broker/visiting-card/me';
    const publicPath = '/api/public/card/' + org.slug;
    const query = { a: adminUser.id };
    const initial = await http.get(publicPath).query(query).expect(200);
    expect(initial.body.agent.email).toBeNull();
    expect(initial.body.agent.phone).toBeNull();
    await http.get(publicPath).query({ a: tenant.id }).expect(404);
    await http.put(settingsPath).set(auth(tenant.token)).send({ enabled: false }).expect(403);
    const settings = {
      enabled: true,
      displayName: 'Published consultant',
      title: 'Rentals consultant',
      about: 'Works in Gurugram',
      specialties: ['Rental homes'],
      localityIds: [localityId],
      contactPhone: '9811112345',
      contactEmail: 'public-card@example.test',
    };
    await http.put(settingsPath).set(from).send(settings).expect(200);
    const live = await http.get(publicPath).query(query).expect(200);
    expect(live.headers['cache-control']).toContain('no-store');
    expect(live.body.agent).toMatchObject({
      name: 'Published consultant',
      title: 'Rentals consultant',
      phone: '+919811112345',
      email: 'public-card@example.test',
    });
    expect(live.body).toMatchObject({ specialties: ['Rental homes'], org: { localities: [{ name: 'Sector 65' }] } });
    expect(live.body.listings.every((listing: any) => !('contactPhone' in listing))).toBe(true);
    const vcf = await http
      .get(publicPath + '/vcf')
      .query(query)
      .expect(200);
    expect(vcf.text).toContain('EMAIL:public-card@example.test');
    expect(vcf.text).not.toContain(adminUser.email);
    await http
      .get(publicPath + '/qr')
      .query(query)
      .expect(200);
    await http
      .put(settingsPath)
      .set(from)
      .send({ ...settings, enabled: false })
      .expect(200);
    for (const path of [publicPath, publicPath + '/qr', publicPath + '/vcf']) await http.get(path).query(query).expect(404);
    await http.get(publicPath).expect(200);
  });

  it('limits comparison history to scoped leads and closes revoked, expired and withdrawn PDFs', async () => {
    const second = await createAndApprove(broker.token, { price: 35500 });
    const from = auth(broker.token);
    const lead = await prisma.lead.findFirstOrThrow({ where: { organizationId: broker.orgId, deletedAt: null, assignedToId: null } });
    const agent = await prisma.user.create({
      data: { name: 'Comparison Agent', email: email('comparison-agent'), role: 'BROKER_AGENT', organizationId: broker.orgId },
      include: { organization: true },
    });
    const agentAuth = auth((await app.get(AuthService).issue(agent)).accessToken);
    const options = { leadId: lead.id, listingIds: [second.id, coListing.id], expiresInDays: 7 };
    await http.post('/api/broker/comparisons').set(agentAuth).send(options).expect(404);
    const link = await http.post('/api/broker/comparisons').set(from).send(options).expect(201);
    const key = link.body.id;
    expect(new Date(link.body.expiresAt).getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    const detail = await prisma.comparison.findUniqueOrThrow({ where: { id: key } });
    expect(detail.listingIds).toEqual([second.id, coListing.id]);
    expect((await http.get('/api/broker/comparisons').set(agentAuth).query({ leadId: lead.id }).expect(200)).body).toEqual([]);
    const pdf = `/api/public/comparisons/${link.body.token}/pdf`;
    expect((await http.get(pdf).expect(200)).headers['cache-control']).toContain('no-store');
    await http
      .delete('/api/broker/comparisons/' + key)
      .set(agentAuth)
      .expect(404);
    await http
      .delete('/api/broker/comparisons/' + key)
      .set(auth(referred.token))
      .expect(404);
    await http
      .delete('/api/broker/comparisons/' + key)
      .set(from)
      .expect(200);
    await http.get(pdf).expect(404);

    const expiring = await http.post('/api/broker/comparisons').set(from).send(options).expect(201);
    await prisma.comparison.update({ where: { id: expiring.body.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await http.get(`/api/public/comparisons/${expiring.body.token}/pdf`).expect(404);

    const withdrawn = await http.post('/api/broker/comparisons').set(from).send(options).expect(201);
    await prisma.listing.update({ where: { id: second.id }, data: { status: 'ARCHIVED' } });
    await http.post('/api/broker/comparisons').set(from).send(options).expect(400);
    await http.get(`/api/public/comparisons/${withdrawn.body.token}/pdf`).expect(404);
    const timeline = await prisma.activity.findMany({ where: { leadId: lead.id, type: 'PROPERTY_SHARED', content: { contains: 'comparison PDF' } } });
    expect(timeline.length).toBeGreaterThanOrEqual(3);
  });

  it('WhatsApp bot: rental search, successive pages, shortlist, visit, handoff and stop', async () => {
    const bot = app.get(require('../src/modules/wabot/wabot.service').WaBotService);
    const phone = `+9198${String(Date.now()).slice(-8)}`;
    expect(await bot.handle(phone, 'kuch bhi random', null)).toBeNull();
    expect(await bot.handle(phone, 'hi', 'Ravi')).toContain('नमस्ते Ravi');
    expect(await bot.handle(phone, 'alert', null)).toContain('पहले बताइए');
    for (let index = 0; index < 12; index++) await createAndApprove(broker.token, { price: 36000 + index });
    const r = await bot.handle(phone, '3 BHK furnished sector 65 under 70k', null);
    expect(r).toContain('Sector 65');
    expect(r).toContain('/property/');
    const first = await prisma.whatsAppSubscriber.findUniqueOrThrow({ where: { phone } });
    expect(first.shownIds).toHaveLength(5);
    const second = await bot.handle(phone, 'more', null);
    const third = await bot.handle(phone, 'more', null);
    expect(second).not.toBe(r);
    expect(third).not.toBe(second);
    expect((await prisma.whatsAppSubscriber.findUniqueOrThrow({ where: { phone } })).page).toBe(3);
    expect(await bot.handle(phone, 'save 1', null)).toContain('shortlist');
    expect(await bot.handle(phone, 'shortlist', null)).toContain('/property/');
    expect(await bot.handle(phone, 'visit 1', null)).toContain('/property/');
    expect(await bot.handle(phone, 'alert', null)).toContain('Alert चालू');
    expect((await prisma.whatsAppSubscriber.findUniqueOrThrow({ where: { phone } })).active).toBe(true);
    await bot.handle(phone, 'stop all!', null);
    expect((await prisma.whatsAppSubscriber.findUniqueOrThrow({ where: { phone } })).active).toBe(false);
    await Promise.all([bot.handle(phone, 'support', null), bot.handle(phone, 'support', null)]);
    expect(await prisma.contactMessage.count({ where: { phone, subject: 'WhatsApp property search' } })).toBe(1);
    expect(await bot.handle(phone, 'more', null)).toBeNull();
    expect(await bot.handle(phone, 'resume', null)).toContain('BrokerIQ');
    expect(await bot.handle(phone, '3 BHK sector 199 under 40k', null)).toContain('नहीं मिला');
  });

  it('PG listings carry sharing/food/gender and filter by them', async () => {
    const pg = await createAndApprove(broker.token, {
      propertyType: 'PG',
      price: 14000,
      bedrooms: undefined,
      pgSharing: ['DOUBLE'],
      pgGender: 'FEMALE',
      pgFood: 'VEG',
      pgRules: ['No smoking'],
    });
    const f = await http.get('/api/listings?types=PG&pgGender=FEMALE&pgFood=VEG').expect(200);
    expect(f.body.items.map((i: any) => i.id)).toContain(pg.id);
    const m = await http.get('/api/listings?types=PG&pgGender=MALE').expect(200);
    expect(m.body.items.map((i: any) => i.id)).not.toContain(pg.id);
  });

  it('Super Admin can switch a feature off (403 FEATURE_DISABLED) and back on', async () => {
    await http.patch('/api/admin/flags/flatmates').set(auth(admin)).send({ enabled: false }).expect(200);
    const off = await http.get('/api/flatmates/matches').set(auth(tenant.token)).expect(403);
    expect(off.body.code).toBe('FEATURE_DISABLED');
    expect(off.body.message).toContain('Flatmates');
    await http.get('/api/public/services').expect(200); // other features unaffected
    const cfg = await http.get('/api/public/config').expect(200);
    expect(cfg.body.flags.flatmates).toBe(false);
    await http.patch('/api/admin/flags/flatmates').set(auth(admin)).send({ enabled: true }).expect(200);
    await http.get('/api/flatmates/matches').set(auth(tenant.token)).expect(200);

    // Off-switch also stops the background part: no requirement alerts, and commute params are ignored.
    await http.patch('/api/admin/flags/commute').set(auth(admin)).send({ enabled: false }).expect(200);
    const plain = await http.get('/api/listings?officeHub=golf-course-extension&maxCommute=60&sort=newest&pageSize=50').expect(200);
    expect(plain.body.items.every((i: any) => i.commute === undefined)).toBe(true);
    expect(plain.body.items.map((i: any) => i.id)).toContain(coListing.id);
    await http.patch('/api/admin/flags/commute').set(auth(admin)).send({ enabled: true }).expect(200);
  });
});
