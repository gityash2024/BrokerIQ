import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { FeaturesService } from '../src/core/features/features.service';
import { ModulesService } from '../src/core/features/modules.service';
import { SettingsService } from '../src/core/settings/settings.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createHmac } from 'node:crypto';

jest.setTimeout(60000);

type SignedIn = { accessToken: string; user: { id: string; organizationId: string } };
const authorization = (session: SignedIn) => ({ Authorization: 'Bearer ' + session.accessToken });

describe('Firm sale projects (e2e)', () => {
  let app: INestApplication;
  let db: PrismaService;
  let http: ReturnType<typeof request>;
  let localityId: string;
  let firm: SignedIn;
  let otherFirm: SignedIn;
  let buyerA: SignedIn;
  let buyerB: SignedIn;
  let adminSession: SignedIn;
  let cleanup: () => Promise<void>;
  const suffix = process.env.E2E_UNIQ + '.projects';

  async function register(name: string, accountType: 'BROKER' | 'USER') {
    const response = await http
      .post('/api/auth/register')
      .send({
        name,
        email: name.toLowerCase() + '.' + suffix + '@e2e.test',
        password: 'Passw0rd!',
        accountType,
        firmName: name + ' Realty',
      })
      .expect(201);
    const session: SignedIn = response.body;
    await db.user.update({ where: { id: session.user.id }, data: { emailVerified: true } });
    return session;
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    http = request(app.getHttpServer());
    db = app.get(PrismaService);
    const settings = app.get(SettingsService);
    const flags = app.get(FeaturesService);
    const modules = app.get(ModulesService);
    const policies = await modules.all();
    const saved = await db.featureFlag.findUnique({ where: { key: 'sale_listings' } });
    const admin = await db.user.findFirstOrThrow({ where: { role: 'SUPER_ADMIN', email: `admin.${process.env.E2E_UNIQ}@e2e.test` } });
    const actor = { id: admin.id, email: admin.email, orgId: null, role: admin.role };
    cleanup = async () => {
      await modules.save('sale_listings', policies.sale_listings, actor);
      await modules.save('deals', policies.deals, actor);
      if (saved) await db.featureFlag.update({ where: { key: 'sale_listings' }, data: { enabled: saved.enabled } });
      else await db.featureFlag.deleteMany({ where: { key: 'sale_listings' } });
      flags.invalidate();
    };
    await settings.updateAppConfig({ auth: { allowBrokerSignup: true } } as never);
    await modules.save('sale_listings', { state: 'ACTIVE', roles: ['SUPER_ADMIN', 'BROKER_ADMIN', 'USER'] }, actor);
    await modules.save('deals', { state: 'ACTIVE', roles: ['SUPER_ADMIN', 'BROKER_ADMIN'] }, actor);
    await db.featureFlag.upsert({ where: { key: 'sale_listings' }, create: { key: 'sale_listings', enabled: true }, update: { enabled: true } });
    flags.invalidate();
    adminSession = (await http.post('/api/auth/login').send({ email: admin.email, password: 'Admin@12345' }).expect(200)).body;
    localityId = (await db.locality.findFirstOrThrow({ where: { name: 'Sector 65' } })).id;
    firm = await register('Oak', 'BROKER');
    otherFirm = await register('Maple', 'BROKER');
    buyerA = await register('Riya', 'USER');
    buyerB = await register('Dev', 'USER');
  });

  afterAll(async () => {
    try {
      await cleanup?.();
    } finally {
      await app?.close();
    }
  });

  it('keeps unpublished and cross-firm units private, routes enquiries and expires a contested hold atomically', async () => {
    const project = (
      await http
        .post('/api/broker/projects')
        .set(authorization(firm))
        .send({
          name: 'Oak Apartments',
          builderName: 'Oak Builders ' + suffix,
          localityId,
          possession: 'UNDER_CONSTRUCTION',
          possessionDate: '2028-06-30',
          reraNumber: 'E2E-' + suffix,
          brochureUrl: 'https://example.com/brochure.pdf',
        })
        .expect(201)
    ).body;
    expect(project).toMatchObject({ isActive: false, organizationId: firm.user.organizationId });
    const hidden = await http.get('/api/public/projects/' + project.slug);
    expect(hidden.body).toMatchObject({ statusCode: 404 });
    await http
      .get('/api/broker/projects/' + project.id)
      .set(authorization(otherFirm))
      .expect(404);
    await http
      .post('/api/broker/projects/' + project.id + '/publication')
      .set(authorization(otherFirm))
      .send({ published: true })
      .expect(404);
    await http.post('/api/broker/projects').set(authorization(buyerA)).send({}).expect(403);
    const tower = (
      await http
        .post('/api/broker/projects/' + project.id + '/towers')
        .set(authorization(firm))
        .send({ name: 'A' })
        .expect(201)
    ).body;
    const unit = (
      await http
        .post('/api/broker/projects/' + project.id + '/towers/' + tower.id + '/units')
        .set(authorization(firm))
        .send({
          label: 'A-501',
          configuration: '3 BHK',
          floor: '5',
          areaSqFt: 1520,
          pricePaise: 18_000_000 * 100,
          bookingPaise: 60_000 * 100,
          isListed: true,
        })
        .expect(201)
    ).body;
    const requestA = { unitId: unit.id, requestKey: '1a331000-19af-4765-8821-ae101c0a0001', phone: '9811128001' };
    const requestB = { unitId: unit.id, requestKey: '1a331000-19af-4765-8821-ae101c0a0002', phone: '9811128002' };
    const reserve = (session: SignedIn, payload: typeof requestA) => http.post('/api/me/project-reservations').set(authorization(session)).send(payload);
    await reserve(buyerA, requestA).expect(404);
    await http
      .post('/api/broker/projects/' + project.id + '/publication')
      .set(authorization(firm))
      .send({ published: true })
      .expect(201);
    expect((await http.get('/api/public/projects/' + project.slug + '/units').expect(200)).body[0]).toMatchObject({
      label: 'A-501',
      bookingPaise: 6_000_000,
      availability: 'AVAILABLE',
    });

    const enquiry = (
      await http
        .post('/api/enquiries')
        .set(authorization(buyerA))
        .send({
          projectId: project.id,
          organizationId: otherFirm.user.organizationId,
          name: 'Riya',
          phone: requestA.phone,
          wantsVisit: true,
        })
        .expect(201)
    ).body;
    const saved = await db.enquiry.findUniqueOrThrow({ where: { id: enquiry.id } });
    expect(saved).toMatchObject({ organizationId: firm.user.organizationId, wantsVisit: true });
    expect(saved.leadId).toBeTruthy();
    const [a, b] = await Promise.all([reserve(buyerA, requestA).expect(201), reserve(buyerB, requestB).expect(201)]);
    expect(a.body.leadId).toBeUndefined();
    expect((await reserve(buyerA, requestA).expect(201)).body.id).toBe(a.body.id);
    const approve = (id: string, session = firm, hours?: number) =>
      http
        .post('/api/broker/projects/reservations/' + id + '/hold')
        .set(authorization(session))
        .send(hours ? { hours } : {});
    await approve(a.body.id, otherFirm).expect(404);
    const approvals = await Promise.all([approve(a.body.id), approve(b.body.id)]);
    expect(approvals.map((response) => response.status).sort()).toEqual([201, 409]);
    const winner = approvals.find((response) => response.status === 201)!.body;
    const loserId = winner.id === a.body.id ? b.body.id : a.body.id;
    expect(new Date(winner.holdUntil).valueOf() - Date.now()).toBeGreaterThan(47.99 * 3600000);
    await db.projectReservation.update({ where: { id: winner.id }, data: { holdUntil: new Date(Date.now() - 1000) } });
    expect((await http.get('/api/public/projects/' + project.slug + '/units').expect(200)).body[0].availability).toBe('AVAILABLE');
    const second = (await approve(loserId, firm, 24).expect(201)).body;
    expect(new Date(second.holdUntil).valueOf() - Date.now()).toBeLessThanOrEqual(24 * 3600000);
    expect(await db.projectReservation.count({ where: { unitId: unit.id, status: 'HELD' } })).toBe(1);
    const buyerAHistory = (await http.get('/api/me/project-reservations').set(authorization(buyerA)).expect(200)).body;
    expect(buyerAHistory.map((row: { id: string }) => row.id)).toEqual([a.body.id]);
    expect(buyerAHistory[0].leadId).toBeUndefined();

    const buyer = loserId === a.body.id ? buyerA : buyerB;
    const buyerEmail = (await db.user.findUniqueOrThrow({ where: { id: buyer.user.id } })).email;
    const seller = 'acct_OakBookingSandbox123';
    const hookSecret = 'whsec_booking_project_contract';
    const settings = app.get(SettingsService);
    const resolver = settings.resolve.bind(settings);
    const credentials = jest
      .spyOn(settings, 'resolve')
      .mockImplementation((key, org) =>
        key === 'stripe_project_bookings'
          ? Promise.resolve({ mode: 'sandbox', secretKey: 'sk_test_project_checkout_contract', webhookSecret: hookSecret, sandboxBuyerEmail: buyerEmail })
          : resolver(key, org),
      );
    const paymentKey = suffix.replace(/[^A-Za-z0-9]/g, '');
    const providerCheckoutId = 'cs_test_ProjectBooking' + paymentKey;
    const providerIntentId = 'pi_ProjectBooking' + paymentKey;
    const publicCheckout = 'https://checkout.stripe.com/c/pay/' + providerCheckoutId;
    let session: Record<string, unknown> | undefined;
    let paid = false;
    let refunded = false;
    const provider = jest.spyOn(global, 'fetch').mockImplementation(async (target, init) => {
      const url = new URL(String(target));
      expect(url.origin).toBe('https://api.stripe.com');
      if (url.pathname === '/v1/accounts/' + seller)
        return Response.json({
          id: seller,
          object: 'account',
          country: 'IN',
          charges_enabled: true,
          payouts_enabled: true,
          details_submitted: true,
          capabilities: { card_payments: 'active' },
        });
      expect(new Headers(init?.headers).get('Stripe-Account')).toBe(seller);
      if (url.pathname === '/v1/checkout/sessions') {
        const form = new URLSearchParams(String(init?.body));
        expect(form.has('payment_intent_data[transfer_data][destination]')).toBe(false);
        expect(form.get('line_items[0][price_data][currency]')).toBe('inr');
        expect(form.get('line_items[0][price_data][unit_amount]')).toBe('6000000');
        expect(new Headers(init?.headers).get('Idempotency-Key')).toBe('project-booking-' + form.get('client_reference_id'));
        session = {
          id: providerCheckoutId,
          object: 'checkout.session',
          mode: 'payment',
          livemode: false,
          currency: 'inr',
          client_reference_id: form.get('client_reference_id'),
          amount_total: 6_000_000,
          status: 'open',
          payment_status: 'unpaid',
          url: publicCheckout,
          payment_intent: null,
          metadata: { reservation: form.get('metadata[reservation]'), purpose: 'project_booking' },
        };
        return Response.json(session);
      }
      if (url.pathname.startsWith('/v1/checkout/sessions/') && session)
        return Response.json(
          paid
            ? {
                ...session,
                status: 'complete',
                payment_status: 'paid',
                url: null,
                payment_intent: {
                  id: providerIntentId,
                  status: 'succeeded',
                  amount_received: 6_000_000,
                  currency: 'inr',
                  latest_charge: { refunded, amount_refunded: refunded ? 6_000_000 : 0, disputed: false },
                },
              }
            : session,
        );
      if (url.pathname === '/v1/payment_intents/' + providerIntentId)
        return Response.json({
          id: providerIntentId,
          latest_charge: { amount_refunded: refunded ? 6_000_000 : 0, disputed: false },
        });
      throw new Error('Unexpected Stripe request');
    });
    const webhook = (type: string, object: unknown, stripeAccount = seller, validSignature = true) => {
      const body = JSON.stringify({ id: 'evt_ProjectBooking123', type, livemode: false, account: stripeAccount, data: { object } });
      const seconds = Math.floor(Date.now() / 1000);
      const hash = createHmac('sha256', hookSecret)
        .update(seconds + '.' + body)
        .digest('hex');
      return http
        .post('/api/webhooks/project-booking-stripe')
        .type('json')
        .set('Stripe-Signature', `t=${seconds},v1=${validSignature ? hash : '0'.repeat(64)}`)
        .send(body);
    };
    try {
      await http
        .post('/api/admin/projects/' + project.id + '/seller')
        .set(authorization(adminSession))
        .send({
          accountId: seller,
          sellerName: 'Oak Builders',
          verifiedSellerAuthority: true,
        })
        .expect(201);
      const pay = (sessionOwner: SignedIn, id = loserId) => http.post(`/api/me/project-reservations/${id}/checkout`).set(authorization(sessionOwner)).send({});
      await pay(buyer, winner.id).expect(404);
      expect((await pay(buyer).expect(201)).body).toMatchObject({ url: publicCheckout, sellerName: 'Oak Builders', liveMode: false });
      await pay(buyer).expect(201);
      expect(await db.projectBookingPayment.count({ where: { reservationId: loserId } })).toBe(1);
      paid = true;
      await webhook('checkout.session.completed', session, 'acct_WrongSeller123').expect(400);
      await webhook('checkout.session.completed', session, seller, false).expect(400);
      await webhook('checkout.session.completed', session).expect(200);
      await webhook('checkout.session.completed', session).expect(200);
      const booked = await db.projectReservation.findUniqueOrThrow({ where: { id: loserId }, include: { deal: true } });
      expect(booked).toMatchObject({ status: 'BOOKED', deal: { status: 'OPEN', dealValue: 18_000_000, organizationId: firm.user.organizationId } });
      expect((await http.get('/api/public/projects/' + project.slug + '/units').expect(200)).body[0].availability).toBe('BOOKED');
      const dealPath = '/api/deals/' + booked.deal!.id;
      await http.patch(dealPath).set(authorization(firm)).send({ status: 'CLOSED' }).expect(200);
      expect((await db.projectReservation.findUniqueOrThrow({ where: { id: loserId } })).status).toBe('SOLD');
      refunded = true;
      await webhook('charge.refunded', { payment_intent: providerIntentId }).expect(200);
      expect((await db.projectBookingPayment.findFirstOrThrow({ where: { reservationId: loserId } })).status).toBe('REVIEW');
      expect((await db.projectReservation.findUniqueOrThrow({ where: { id: loserId } })).status).toBe('SOLD');
    } finally {
      provider.mockRestore();
      credentials.mockRestore();
    }
  });
});
