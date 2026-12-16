import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { json, urlencoded } from 'express';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/modules/auth/auth.service';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { FeaturesService } from '../src/core/features/features.service';
import { SettingsService } from '../src/core/settings/settings.service';
import { OTP_REQUEST, WhatsAppService } from '../src/modules/whatsapp/whatsapp.service';
import { issueOtp } from '../src/modules/rentals/otp';
import { EsignService } from '../src/modules/rentals/esign.service';
import { WhatsAppWindowClosedException } from '../src/common/exceptions';
import { MailService } from '../src/core/mail/mail.service';
import { RentService } from '../src/modules/rentals/rent.service';
import { WebPushService } from '../src/core/notifications/web-push.service';
import webpush from 'web-push';

/** Tenant & owner tools: rent reminders/receipts, move-in/out checklist, agreement OTP-sign, fair rent, video visits, compare & shortlist. */
jest.setTimeout(90000);

const uniq = `${process.env.E2E_UNIQ!}r`;
const email = (p: string) => `${p}.${uniq}@e2e.test`;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const binary = (res: any, cb: (e: Error | null, b: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};
const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

describe('Tenant & owner tools (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: ReturnType<typeof request>;
  let admin: string;
  let adminRefresh: string | undefined;
  let broker: { token: string; orgId: string };
  let tenant: { token: string; id: string; email: string };
  let localityId: string;
  const mails: { to: string; subject: string; html: string }[] = [];
  const lastOtp = () => /(\d{6})/.exec(mails[mails.length - 1].subject)![1];

  const newListing = async (extra: object = {}) => {
    const l = await http
      .post('/api/listings')
      .set(auth(broker.token))
      .send({
        purpose: 'RENT',
        propertyType: 'APARTMENT',
        localityId,
        price: 40000,
        securityDeposit: 80000,
        bedrooms: 2,
        bathrooms: 2,
        superArea: 1200,
        furnishing: 'SEMI_FURNISHED',
        brokerageType: 'MONTH_1',
        photos: [{ url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg' }],
        ...extra,
      })
      .expect(201);
    await http.post(`/api/admin/moderation/listings/${l.body.id}`).set(auth(admin)).send({ action: 'approve' }).expect(201);
    return l.body as { id: string; slug: string };
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({ bodyParser: false });
    app.use(json());
    app.use(urlencoded({ extended: true }));
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    http = request(app.getHttpServer());
    jest.spyOn(app.get(MailService), 'send').mockImplementation(async (m: any) => void mails.push(m));
    const adminLogin = await http
      .post('/api/auth/login')
      .send({ email: `admin.${process.env.E2E_UNIQ}@e2e.test`, password: 'Admin@12345' })
      .expect(200);
    admin = adminLogin.body.accessToken;
    adminRefresh = adminLogin.body.refreshToken;
    await app.get(SettingsService).updateAppConfig({ auth: { allowBrokerSignup: true } } as any);
    await prisma.featureFlag.deleteMany({
      where: { key: { in: ['rent_tracker', 'inspections', 'fair_rent', 'video_visits', 'agreement_esign', 'compare_shortlist'] } },
    });
    app.get(FeaturesService).invalidate();
    const b = await http
      .post('/api/auth/register')
      .send({ name: 'Rent Broker', email: email('broker'), password: 'Passw0rd!', accountType: 'BROKER', firmName: `Rent Realty ${uniq}` })
      .expect(201);
    broker = { token: b.body.accessToken, orgId: b.body.user.organizationId };
    const t = await http
      .post('/api/auth/register')
      .send({ name: 'Tara Tenant', email: email('tenant'), password: 'Passw0rd!' })
      .expect(201);
    tenant = { token: t.body.accessToken, id: t.body.user.id, email: email('tenant') };
    localityId = (await prisma.locality.findFirstOrThrow({ where: { name: 'Sector 65' } })).id;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    // Release only this suite's device session; preserve the real five-device limit.
    if (adminRefresh) await app.get(AuthService).logout(adminRefresh);
    await app.close();
  });

  let tenancyId: string;
  let ownerId: string;

  it('updates owner contacts and preserves owner and tenancy dependencies across firms', async () => {
    const linkOwner = async (name: string, phone: string) =>
      (await http.post('/api/broker/owners').set(auth(broker.token)).send({ name, phone }).expect(201)).body;
    const removable = await linkOwner('Standalone owner', '9811200007');
    const linked = await linkOwner('Owner with a lease', '9811200008');
    const foreign = await prisma.organization.create({ data: { name: 'Foreign owner firm', slug: 'foreign-owner-' + uniq } });
    const foreignOwner = await prisma.owner.create({ data: { name: 'Foreign owner', organizationId: foreign.id, phone: '+919811200009' } });
    await http
      .patch('/api/broker/owners/' + removable.id)
      .set(auth(broker.token))
      .send({ name: 'Edited owner' })
      .expect(200)
      .expect(({ body }) => expect(body.name).toBe('Edited owner'));
    await http
      .patch('/api/broker/owners/' + removable.id)
      .set(auth(broker.token))
      .send({ phone: linked.phone })
      .expect(409);
    await http
      .delete('/api/broker/owners/' + foreignOwner.id)
      .set(auth(broker.token))
      .expect(404);
    const tenancy = (
      await http
        .post('/api/broker/tenancies')
        .set(auth(broker.token))
        .send({
          ownerId: linked.id,
          tenantName: 'Lease to preserve',
          rent: 35000,
          startDate: new Date().toISOString(),
        })
        .expect(201)
    ).body;
    await http
      .patch('/api/broker/tenancies/' + tenancy.id)
      .set(auth(broker.token))
      .send({ ownerId: foreignOwner.id })
      .expect(400);
    await http
      .patch('/api/broker/tenancies/' + tenancy.id)
      .set(auth(broker.token))
      .send({ rent: 38000 })
      .expect(200);
    await http
      .delete('/api/broker/owners/' + linked.id)
      .set(auth(broker.token))
      .expect(409);
    await http
      .patch('/api/broker/tenancies/' + tenancy.id)
      .set(auth(broker.token))
      .send({ status: 'ENDED' })
      .expect(200);
    expect(await prisma.tenancy.findUniqueOrThrow({ where: { id: tenancy.id } })).toMatchObject({ ownerId: linked.id, rent: 38000, status: 'ENDED' });
    await http
      .delete('/api/broker/owners/' + removable.id)
      .set(auth(broker.token))
      .expect(200);
    expect(await prisma.auditLog.count({ where: { entityId: removable.id, action: { in: ['owner.update', 'owner.delete'] } } })).toBe(2);
  });

  it('rent: due-date reminder, paid mark, receipt PDF, tenant sees “मेरा किराया”', async () => {
    const owner = await http.post('/api/broker/owners').set(auth(broker.token)).send({ name: 'Omkar Owner', phone: '9811200001' }).expect(201);
    ownerId = owner.body.id;
    await http.patch(`/api/broker/owners/${ownerId}/payment`).set(auth(broker.token)).send({ pan: 'BAD' }).expect(400);
    await http
      .patch(`/api/broker/owners/${ownerId}/payment`)
      .set(auth(broker.token))
      .send({ upiId: 'omkar@okhdfcbank', pan: 'abcde1234f', email: email('owner') })
      .expect(200);
    const start = new Date(Date.now() - 40 * 86_400_000).toISOString();
    const lease = await http
      .post('/api/broker/tenancies')
      .set(auth(broker.token))
      .send({ ownerId, tenantName: 'Tara Tenant', rent: 32000, startDate: start })
      .expect(201);
    tenancyId = lease.body.id;
    // Registration alone does not prove ownership of the tenancy email.
    const unverified = await http
      .patch(`/api/broker/tenancies/${tenancyId}/rent`)
      .set(auth(broker.token))
      .send({ rentDueDay: 10, tenantEmail: tenant.email.toUpperCase() })
      .expect(200);
    expect(unverified.body.tenantUserId).toBeNull();
    await http
      .get('/api/me/rent')
      .set(auth(tenant.token))
      .expect(200)
      .expect(({ body }) => expect(body).toEqual([]));
    // The isolated fixture now represents a tenant who verified that email.
    await prisma.user.update({ where: { id: tenant.id }, data: { emailVerified: true } });
    const set = await http
      .patch(`/api/broker/tenancies/${tenancyId}/rent`)
      .set(auth(broker.token))
      .send({ rentDueDay: 10, tenantEmail: tenant.email.toUpperCase() })
      .expect(200);
    expect(set.body).toMatchObject({ rentDueDay: 10, tenantUserId: tenant.id, tenantEmail: tenant.email });

    // 3 days before the due date → one reminder (push + email with UPI link); running again doesn't repeat.
    const rent = app.get(RentService);
    const d = new Date(Date.now() + 5.5 * 3600_000);
    const pre = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 7, 6, 0));
    const before = mails.length;
    expect(await rent.sendReminders(pre)).toBeGreaterThanOrEqual(1);
    expect(mails.slice(before).some((m) => m.to === tenant.email && m.html.includes('upi://pay?pa=omkar%40okhdfcbank'))).toBe(true);
    await rent.sendReminders(pre);
    expect(mails.slice(before).filter((m) => m.to === tenant.email)).toHaveLength(1);
    const note = await prisma.notification.findFirst({ where: { userId: tenant.id, kind: 'RENT_DUE' } });
    expect(note?.body).toContain('32,000');

    const month = istToday().slice(0, 7);
    const paid = await http
      .post(`/api/broker/tenancies/${tenancyId}/rent-payments`)
      .set(auth(broker.token))
      .send({ month, amount: 32000, mode: 'UPI', reference: 'UTR9' })
      .expect(201);
    expect(paid.body.receiptNo).toMatch(/^RR-/);
    await http.post(`/api/broker/tenancies/${tenancyId}/rent-payments`).set(auth(broker.token)).send({ month, amount: 32000 }).expect(400);
    const pdf = await http
      .get(paid.body.receiptUrl.slice(paid.body.receiptUrl.indexOf('/api/')))
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');

    const mine = await http.get('/api/me/rent').set(auth(tenant.token)).expect(200);
    expect(mine.body[0]).toMatchObject({ rent: 32000, paidThisMonth: true, upiId: 'omkar@okhdfcbank', upiLink: null });
    expect(mine.body[0].payments[0].month).toBe(month);
    // Other firms can't touch this lease.
    const o = await http
      .post('/api/auth/register')
      .send({ name: 'Other Rent', email: email('other'), password: 'Passw0rd!', accountType: 'BROKER', firmName: `Other Rent ${uniq}` })
      .expect(201);
    await http.get(`/api/broker/tenancies/${tenancyId}/rent`).set(auth(o.body.accessToken)).expect(404);
  });

  it('move-in / move-out checklist with OTP confirmation and deposit settlement', async () => {
    const rooms = [
      {
        name: 'Living room',
        items: [
          { name: 'AC', condition: 'GOOD' },
          { name: 'Sofa', condition: 'OK', note: 'minor stain' },
        ],
      },
    ];
    const mi = await http
      .put(`/api/broker/tenancies/${tenancyId}/inspections`)
      .set(auth(broker.token))
      .send({ kind: 'MOVE_IN', rooms, meters: { electricity: '1200' }, keys: 3 })
      .expect(200);
    const token = mi.body.url.split('/i/')[1];
    const view = await http.get(`/api/public/inspections/${token}`).expect(200);
    expect(view.body.tenant.reachableAt).toContain('@e2e.test');

    const sent = await http.post(`/api/public/inspections/${token}/otp`).send({ party: 'TENANT' }).expect(201);
    expect(sent.body.sentTo).toContain('*');
    const otp = lastOtp();
    await http
      .post(`/api/public/inspections/${token}/confirm`)
      .send({ party: 'TENANT', otp: otp === '000000' ? '111111' : '000000' })
      .expect(400);
    const ok = await http.post(`/api/public/inspections/${token}/confirm`).send({ party: 'TENANT', otp }).expect(201);
    expect(ok.body.tenantConfirmedAt).toBeTruthy();
    await http.post(`/api/public/inspections/${token}/otp`).send({ party: 'LANDLORD' }).expect(201);
    await http.post(`/api/public/inspections/${token}/confirm`).send({ party: 'LANDLORD', otp: lastOtp() }).expect(201);

    // Any edit needs fresh confirmations.
    await http.put(`/api/broker/tenancies/${tenancyId}/inspections`).set(auth(broker.token)).send({ kind: 'MOVE_IN', rooms, keys: 2 }).expect(200);
    const again = await http.get(`/api/public/inspections/${token}`).expect(200);
    expect(again.body).toMatchObject({ version: 2, tenantConfirmedAt: null, landlordConfirmedAt: null });
    const history = await http.get(`/api/broker/tenancies/${tenancyId}/inspections/${mi.body.id}/revisions/1`).set(auth(broker.token)).expect(200);
    expect(history.body.snapshot).toMatchObject({ keys: 3, tenantConfirmedAt: expect.any(String), landlordConfirmedAt: expect.any(String) });
    expect(history.body.snapshot.token).toBeUndefined();
    expect(history.body.snapshot.otp).toBeUndefined();
    expect(history.body.snapshot.confirmMeta).toBeUndefined();

    const mo = await http
      .put(`/api/broker/tenancies/${tenancyId}/inspections`)
      .set(auth(broker.token))
      .send({
        kind: 'MOVE_OUT',
        rooms: [
          {
            name: 'Living room',
            items: [
              { name: 'AC', condition: 'DAMAGED', note: 'remote missing' },
              { name: 'Sofa', condition: 'OK' },
            ],
          },
        ],
        depositAmount: 64000,
        deductions: [{ reason: 'AC remote', amount: 1500 }],
        // Internal / plain-http photo URLs are never fetched by the PDF renderer.
        photos: ['http://127.0.0.1:9/secret.jpg', 'https://169.254.169.254/latest/meta-data.jpg'],
      })
      .expect(200);
    expect(mo.body.refundAmount).toBe(62500);
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const moView = await http.get(`/api/public/inspections/${mo.body.url.split('/i/')[1]}`).expect(200);
    expect(moView.body.moveIn.rooms[0].items[0].condition).toBe('GOOD');
    const pdf = await http
      .get(mo.body.pdfUrl.slice(mo.body.pdfUrl.indexOf('/api/')))
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');

    const checkin = `/api/broker/tenancies/${tenancyId}/inspections`;
    const publicCheckin = `/api/public/inspections/${token}`;
    await http
      .post(publicCheckin + '/otp')
      .send({ party: 'TENANT', version: 2 })
      .expect(201);
    const staleOtp = lastOtp();
    const edits = await Promise.all([4, 5].map((keys) => http.put(checkin).set(auth(broker.token)).send({ kind: 'MOVE_IN', version: 2, rooms, keys })));
    expect(edits.map((edit) => edit.status).sort()).toEqual([200, 409]);
    await http
      .post(publicCheckin + '/confirm')
      .send({ party: 'TENANT', version: 2, otp: staleOtp })
      .expect(409);
    await http
      .post(publicCheckin + '/confirm')
      .send({ party: 'TENANT', otp: staleOtp })
      .expect(400);
    const publicCheckout = `/api/public/inspections/${mo.body.url.split('/i/')[1]}`;
    expect((await http.get(publicCheckout).expect(200)).body.moveIn).toMatchObject({ keys: 2, version: 2 });

    await http
      .post(publicCheckin + '/otp')
      .send({ party: 'TENANT', version: 3 })
      .expect(201);
    const reason = 'The spare key was not handed over.';
    await http
      .post(publicCheckin + '/dispute')
      .send({ party: 'TENANT', version: 3, otp: lastOtp(), reason })
      .expect(201);
    const disputed = await http.get(publicCheckin).expect(200);
    expect(disputed.body.disputes.TENANT.reason).toBe(reason);
    expect(disputed.body.tenantConfirmedAt).toBeNull();
    await http
      .post(publicCheckin + '/otp')
      .send({ party: 'LANDLORD', version: 3 })
      .expect(201);
    await http
      .post(publicCheckin + '/confirm')
      .send({ party: 'LANDLORD', version: 3, otp: lastOtp() })
      .expect(409);
    await http.put(checkin).set(auth(broker.token)).send({ kind: 'MOVE_IN', version: 3, rooms, keys: 1 }).expect(200);
    expect((await http.get(publicCheckin).expect(200)).body).toMatchObject({ version: 4, disputes: {}, tenantConfirmedAt: null });
  });

  it('rent agreement OTP-sign by both parties with a certificate', async () => {
    const a = await http
      .post('/api/agreements')
      .set(auth(broker.token))
      .send({
        landlordName: 'Omkar Owner',
        tenantName: 'Tara Tenant',
        propertyAddress: 'Flat 12, Sector 65, Gurugram',
        rent: 32000,
        deposit: 64000,
        startDate: istToday(),
      })
      .expect(201);
    await http.post(`/api/agreements/${a.body.id}/sign`).set(auth(broker.token)).send({ landlordEmail: 'x', tenantEmail: tenant.email }).expect(400);
    const before = mails.length;
    const st = await http
      .post(`/api/agreements/${a.body.id}/sign`)
      .set(auth(broker.token))
      .send({ landlordEmail: email('owner'), tenantEmail: tenant.email })
      .expect(201);
    expect(st.body.signStatus).toBe('SIGNING');
    expect(st.body.documentHash).toMatch(/^[a-f0-9]{64}$/);
    const links = mails.slice(before).map((m) => /\/sign\/([\w-]+)/.exec(m.html)![1]);
    expect(links).toHaveLength(2);
    // Someone else's agreement can't be sent for signing.
    await http
      .post(`/api/agreements/${a.body.id}/sign`)
      .set(auth(tenant.token))
      .send({ landlordEmail: email('owner'), tenantEmail: tenant.email })
      .expect(404);

    for (const token of links) {
      const v = await http.get(`/api/public/sign/${token}`).expect(200);
      expect(v.body.agreement.rent).toBe(32000);
      await http.post(`/api/public/sign/${token}/otp`).expect(201);
      await http.post(`/api/public/sign/${token}/confirm`).send({ otp: lastOtp() }).expect(201);
    }
    const done = await prisma.rentAgreement.findUniqueOrThrow({ where: { id: a.body.id }, include: { signatures: true } });
    expect(done.signStatus).toBe('SIGNED');
    expect(done.signatures.every((s) => s.signedAt && s.ip)).toBe(true);
    const pdf = await http.get(`/api/public/sign/${links[0]}/pdf`).buffer(true).parse(binary).expect(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    const own = await http.get(`/api/agreements/${a.body.id}/pdf`).set(auth(broker.token)).buffer(true).parse(binary).expect(200);
    expect(own.body).toEqual(pdf.body);
    expect((own.body as Buffer).toString('latin1')).toContain('reviewed-agreement.pdf');
    const revision = await http
      .post(`/api/agreements/${a.body.id}/revisions`)
      .set(auth(broker.token))
      .send({
        landlordName: done.landlordName,
        tenantName: done.tenantName,
        propertyAddress: done.propertyAddress,
        rent: 35000,
        deposit: 70000,
        startDate: istToday(),
      })
      .expect(201);
    expect(revision.body).toMatchObject({ version: 2, signStatus: 'DRAFT', rent: 35000 });
    const original = await http.get(`/api/public/sign/${links[0]}/pdf`).buffer(true).parse(binary).expect(200);
    expect(original.body).toEqual(pdf.body);
    const old = await prisma.rentAgreement.findUniqueOrThrow({ where: { id: a.body.id } });
    expect(old).toMatchObject({ rent: 32000, signStatus: 'SIGNED', documentHash: done.documentHash });
  });

  it('records one failed agreement invitation without losing the party reached, and expires pending links', async () => {
    const draft = await http
      .post('/api/agreements')
      .set(auth(broker.token))
      .send({
        landlordName: 'Delivery Owner',
        tenantName: 'Delivery Tenant',
        propertyAddress: 'Rental property in Sector 65',
        rent: 34000,
        deposit: 68000,
        startDate: istToday(),
      })
      .expect(201);
    const input = { landlordEmail: email('delivery-owner'), tenantEmail: email('delivery-tenant') };
    const route = `/api/agreements/${draft.body.id}/sign`;
    await http
      .post(route)
      .set(auth(broker.token))
      .send({ ...input, tenantEmail: input.landlordEmail })
      .expect(400);
    const transport = jest.mocked(app.get(MailService).send);
    transport.mockRejectedValueOnce(new Error('Transport refused'));
    const started = await http.post(route).set(auth(broker.token)).send(input).expect(201);
    expect(started.body.failed).toEqual(['LANDLORD']);
    expect(started.body.signatures).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ party: 'LANDLORD', invitationStatus: 'FAILED' }),
        expect.objectContaining({ party: 'TENANT', invitationStatus: 'SENT' }),
      ]),
    );
    const signedRequest = await prisma.agreementSignature.findUniqueOrThrow({ where: { agreementId_party: { agreementId: draft.body.id, party: 'TENANT' } } });
    await prisma.agreementSignature.update({ where: { id: signedRequest.id }, data: { inviteExpiresAt: new Date(Date.now() - 1000) } });
    const stale = `/api/public/sign/${signedRequest.token}`;
    await http.get(stale).expect(404);
    await http.post(stale + '/otp').expect(404);
    expect((await http.post(route).set(auth(broker.token)).send(input).expect(201)).body.failed).toEqual([]);
    await http.get(stale).expect(404);
  });

  it('saves a replacement version and closes only the previous pending invitations', async () => {
    const from = auth(broker.token);
    const body = {
      landlordName: 'Version Owner',
      tenantName: 'Version Tenant',
      propertyAddress: 'Sector 65, Gurugram',
      rent: 27000,
      deposit: 54000,
      startDate: istToday(),
      extraClauses: ['Water included.'],
    };
    const a = await http.post('/api/agreements').set(from).send(body).expect(201);
    const original = await http.get(`/api/agreements/${a.body.id}/pdf`).set(from).buffer(true).parse(binary).expect(200);
    const revisionUrl = `/api/agreements/${a.body.id}/revisions`;
    await http.post(revisionUrl).set(auth(tenant.token)).send(body).expect(404);
    await http.get(`/api/agreements/${a.body.id}`).set(auth(tenant.token)).expect(404);
    const owners = { landlordEmail: email('draft-owner'), tenantEmail: tenant.email };
    const before = mails.length;
    const started = await http.post(`/api/agreements/${a.body.id}/sign`).set(from).send(owners).expect(201);
    const links = mails.slice(before).map((m) => /\/sign\/([\w-]+)/.exec(m.html)![1]);
    expect(started.body.documentHash).toBe(require('node:crypto').createHash('sha256').update(original.body).digest('hex'));
    const [first, second] = await Promise.all(links.map((token) => prisma.agreementSignature.findUniqueOrThrow({ where: { token } })));
    await prisma.agreementSignature.update({ where: { id: first.id }, data: { signedAt: new Date() } });
    const { otp, state } = issueOtp(`sign:${second.id}`);
    await prisma.agreementSignature.update({ where: { id: second.id }, data: { otpHash: state.hash, otpExpiresAt: new Date(state.exp) } });
    const versions = await Promise.all([
      http
        .post(revisionUrl)
        .set(from)
        .send({ ...body, rent: 28500 }),
      http
        .post(revisionUrl)
        .set(from)
        .send({ ...body, rent: 30000 }),
    ]);
    expect(versions.map((item) => item.status).sort()).toEqual([201, 409]);
    const revision = versions.find((item) => item.status === 201)!;
    expect(revision.body).toMatchObject({ revisionRootId: a.body.id, version: 2, signStatus: 'DRAFT' });
    await http.post(`/api/public/sign/${links[1]}/confirm`).send({ otp }).expect(404);
    await http.get(`/api/public/sign/${links[1]}/pdf`).expect(404);
    await http.post(`/api/agreements/${a.body.id}/sign`).set(from).send(owners).expect(409);
    const archived = await http.get(`/api/agreements/${a.body.id}/pdf`).set(from).buffer(true).parse(binary).expect(200);
    expect(archived.body).toEqual(original.body);
    const history = await http.get('/api/agreements').set(from).expect(200);
    expect(history.body.find((row: any) => row.id === revision.body.id)).toMatchObject({ isLatest: true, version: 2 });
    const older = history.body.find((row: any) => row.id === a.body.id);
    expect(older).toMatchObject({ isLatest: false, signStatus: 'SUPERSEDED', rent: 27000, extraClauses: ['Water included.'] });
    expect(older.signatures.filter((row: any) => row.signedAt)).toHaveLength(1);
    const nextPdf = await http.get(`/api/agreements/${revision.body.id}/pdf`).set(from).buffer(true).parse(binary).expect(200);
    expect(nextPdf.body).not.toEqual(original.body);
    await http.post(`/api/agreements/${revision.body.id}/sign`).set(from).send(owners).expect(201);
  });

  it('agreement OTP-sign without an email goes on the firm own WhatsApp and keeps the OTP out of the inbox', async () => {
    const sent: { to: string; text: string; opts: any }[] = [];
    const spy = jest
      .spyOn(app.get(WhatsAppService), 'send')
      .mockImplementation(async (_org: any, to: string, msg: any, opts: any) => void sent.push({ to, text: msg.text, opts }) as any);
    const a = await http
      .post('/api/agreements')
      .set(auth(broker.token))
      .send({
        landlordName: 'Omkar Owner',
        landlordPhone: '9811100001',
        tenantName: 'Tara Tenant',
        propertyAddress: 'Flat 14, Sector 65, Gurugram',
        rent: 30000,
        deposit: 60000,
        startDate: istToday(),
      })
      .expect(201);
    // Tenant has neither email nor phone: refused up front, nothing sent.
    await http.post(`/api/agreements/${a.body.id}/sign`).set(auth(broker.token)).send({ landlordEmail: '' }).expect(400);
    expect(sent).toHaveLength(0);
    const before = mails.length;
    const st = await http.post(`/api/agreements/${a.body.id}/sign`).set(auth(broker.token)).send({ tenantEmail: tenant.email }).expect(201);
    expect(st.body.signatures.find((x: any) => x.party === 'LANDLORD').via).toBe('WHATSAPP');
    expect(mails.length - before).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].opts.ownNumberOnly).toBe(true);
    const token = /\/sign\/([\w-]+)/.exec(sent[0].text)![1];
    const r = await http.post(`/api/public/sign/${token}/otp`).expect(201);
    expect(r.body.sentTo).toMatch(/0001$/);
    const otp = /(\d{6})/.exec(sent[1].text)![1];
    expect(sent[1].opts.storedBody).not.toContain(otp);
    await http.post(`/api/public/sign/${token}/confirm`).send({ otp }).expect(201);
    spy.mockRestore();
  });

  it('WhatsApp 24h window closed: broker gets a share link, party messages the firm and the OTP comes back automatically', async () => {
    const wa = app.get(WhatsAppService);
    let windowOpen = false;
    const sent: { to: string; text: string; opts: any }[] = [];
    const sendSpy = jest.spyOn(wa, 'send').mockImplementation(async (_org: any, to: string, msg: any, opts: any) => {
      if (!windowOpen) throw new WhatsAppWindowClosedException();
      sent.push({ to, text: msg.text, opts });
      return {} as any;
    });
    const firmSpy = jest.spyOn(wa, 'firmNumber').mockResolvedValue('+919800000099');
    const a = await http
      .post('/api/agreements')
      .set(auth(broker.token))
      .send({
        landlordName: 'Window Owner',
        landlordPhone: '9811100077',
        tenantName: 'Tara Tenant',
        propertyAddress: 'Flat 15, Sector 65, Gurugram',
        rent: 31000,
        deposit: 62000,
        startDate: istToday(),
      })
      .expect(201);
    // Link can't go from the firm's number: the broker gets a wa.me link to forward from their own WhatsApp.
    const st = await http.post(`/api/agreements/${a.body.id}/sign`).set(auth(broker.token)).send({ tenantEmail: tenant.email }).expect(201);
    expect(st.body.manual).toHaveLength(1);
    expect(st.body.manual[0]).toMatchObject({ party: 'LANDLORD' });
    expect(st.body.manual[0].waLink).toContain('wa.me/919811100077');
    const token = /\/sign\/([\w-]+)/.exec(st.body.manual[0].url)![1];

    // OTP request: 409 with the "message the firm first" link carrying the request code.
    const r = await http.post(`/api/public/sign/${token}/otp`).expect(409);
    expect(r.body.code).toBe('WHATSAPP_WINDOW_CLOSED');
    expect(r.body.details.waLink).toContain('wa.me/919800000099');
    const code = r.body.details.code as string;
    expect(decodeURIComponent(r.body.details.waLink)).toContain(`BrokerIQ OTP ${code}`);

    // Someone else's phone with the right code gets nothing.
    windowOpen = true;
    const sig = await prisma.agreementSignature.findUniqueOrThrow({ where: { token } });
    await app.get(EsignService).relayOtp({ orgId: broker.orgId, phone: '+919811100000', code });
    expect(sent).toHaveLength(0);
    // The party's own message: OTP sent back, masked in the firm's inbox.
    await app.get(EsignService).relayOtp({ orgId: broker.orgId, phone: '+919811100077', code });
    expect(sent).toHaveLength(1);
    const otp = /(\d{6})/.exec(sent[0].text)![1];
    expect(sent[0].opts.storedBody).not.toContain(otp);
    await http.post(`/api/public/sign/${token}/confirm`).send({ otp }).expect(201);
    expect((await prisma.agreementSignature.findUniqueOrThrow({ where: { id: sig.id } })).signedAt).not.toBeNull();
    expect(OTP_REQUEST.exec(`hello BrokerIQ OTP ${code.toLowerCase()} thanks`)?.[1].toUpperCase()).toBe(code);
    sendSpy.mockRestore();
    firmSpy.mockRestore();
  });

  it('fair rent: median and range from real listings; says so when data is thin', async () => {
    // 7 BHK keeps this test's listings apart from everything else; earlier runs' copies are removed so reruns stay exact.
    await prisma.listing.deleteMany({ where: { localityId, bedrooms: { in: [7, 9] } } });
    for (const price of [30000, 40000, 50000]) await newListing({ bedrooms: 7, price, securityDeposit: price * 2 });
    const unpublished = await newListing({ bedrooms: 7, price: 90000 });
    await prisma.listing.update({ where: { id: unpublished.id }, data: { status: 'ARCHIVED', publishedAt: null } });
    const historic = await newListing({ bedrooms: 7, price: 99000 });
    await prisma.listing.update({ where: { id: historic.id }, data: { status: 'EXPIRED', publishedAt: new Date(Date.now() - 370 * 86400000) } });
    const r = await http.get(`/api/public/fair-rent?localityId=${localityId}&bedrooms=7&price=60000`).expect(200);
    expect(r.body).toMatchObject({ enough: true, samples: 3, median: 40000, p25: 35000, p75: 45000, verdict: 'HIGH', scope: 'LOCALITY' });
    const filtered = `/api/public/fair-rent?localityId=${localityId}&bedrooms=7&furnishing=SEMI_FURNISHED`;
    expect((await http.get(filtered).expect(200)).body).toMatchObject({ furnishingApplied: false, requestedFurnishing: 'SEMI_FURNISHED', samples: 3 });
    for (const price of [40000, 60000]) await newListing({ bedrooms: 7, price, securityDeposit: price * 2 });
    await newListing({ bedrooms: 7, price: 200000, furnishing: 'FULLY_FURNISHED' });
    expect((await http.get(filtered).expect(200)).body).toMatchObject({ furnishingApplied: true, samples: 5, median: 40000, p25: 40000, p75: 50000 });
    const thin = await http.get(`/api/public/fair-rent?localityId=${localityId}&bedrooms=9`).expect(200);
    expect(thin.body.enough).toBe(false);
    await http.get('/api/public/fair-rent?localityId=&bedrooms=2').expect(404);
  });

  it('authorizes video invitations, rotates them on reschedule, and closes them after cancellation', async () => {
    const lead = await http.post('/api/leads').set(auth(broker.token)).send({ name: 'Video Lead', phone: '9811200077', source: 'MANUAL' }).expect(201);
    const v = await http
      .post('/api/visits')
      .set(auth(broker.token))
      .send({ leadId: lead.body.id, scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), mode: 'VIDEO' })
      .expect(201);
    expect(v.body.mode).toBe('VIDEO');
    expect(v.body.meetingUrl).toMatch(/^https:\/\/meet\.jit\.si\/BrokerIQ-[A-Za-z0-9]+$/);
    const scope = `/api/visits/${v.body.id}`;
    const invitePath = (url: string) => `/api/public/video-visits/${new URL(url).pathname.split('/').at(-1)}`;
    const first = await http
      .get(scope + '/video')
      .set(auth(broker.token))
      .expect(200);
    const old = invitePath(first.body.inviteUrl);
    await http
      .get(scope + '/video')
      .set(auth(tenant.token))
      .expect(403);
    await http.get(`/api/me/visits/${v.body.id}/video`).set(auth(tenant.token)).expect(404);
    const pending = await http.get(old).expect(200);
    expect(pending.headers['cache-control']).toBe('private, no-store');
    expect(pending.body).toMatchObject({ joinUrl: null, inviteUrl: null });
    expect(pending.text).not.toContain('Video Lead');
    await http.get(old + 'x').expect(404);
    const changed = await http
      .patch(scope)
      .set(auth(broker.token))
      .send({ scheduledAt: new Date(Date.now() + 600_000).toISOString() })
      .expect(200);
    expect(changed.body.meetingUrl).not.toBe(v.body.meetingUrl);
    await http.get(old).expect(404);
    const next = await http
      .get(scope + '/video')
      .set(auth(broker.token))
      .expect(200);
    const active = invitePath(next.body.inviteUrl);
    expect((await http.get(active).expect(200)).body.joinUrl).toBe(changed.body.meetingUrl);
    await http.delete(scope).set(auth(broker.token)).expect(200);
    await http.get(active).expect(404);
    await prisma.featureFlag.upsert({ where: { key: 'video_visits' }, create: { key: 'video_visits', enabled: false }, update: { enabled: false } });
    app.get(FeaturesService).invalidate();
    await http
      .post('/api/visits')
      .set(auth(broker.token))
      .send({ leadId: lead.body.id, scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), mode: 'VIDEO' })
      .expect(403);
    await prisma.featureFlag.update({ where: { key: 'video_visits' }, data: { enabled: true } });
    app.get(FeaturesService).invalidate();
  });

  it('compare 2–4 homes and share the saved shortlist (revocable)', async () => {
    const [l1, l2] = [await newListing({ price: 41000 }), await newListing({ price: 43000 })];
    const cmp = await http.get(`/api/public/compare?ids=${l1.id},${l2.id}`).expect(200);
    expect(cmp.body.map((x: any) => x.price)).toEqual([41000, 43000]);
    expect(cmp.body[0]).toHaveProperty('amenities');
    await http.get(`/api/public/compare?ids=${l1.id}`).expect(400);

    await http.post(`/api/listings/${l1.id}/save`).set(auth(tenant.token)).expect(201);
    const share = await http.post('/api/me/shortlist/share').set(auth(tenant.token)).expect(201);
    const token = share.body.url.split('/shortlist/')[1];
    const again = await http.post('/api/me/shortlist/share').set(auth(tenant.token)).expect(201);
    expect(again.body.token).toBe(token);
    expect((await http.get('/api/me/shortlist/share').set(auth(tenant.token)).expect(200)).body.url).toBe(share.body.url);
    const view = await http.get(`/api/public/shortlist/${token}`).expect(200);
    expect(view.body.by).toBe('Tara');
    expect(view.body.listings.map((x: any) => x.id)).toContain(l1.id);
    expect(view.body.listings[0].latitude).toBeUndefined();
    expect(cmp.body[0].preferredTenants).toBeUndefined();
    expect(JSON.stringify(view.body)).not.toContain(tenant.email);
    await prisma.listing.update({ where: { id: l2.id }, data: { status: 'ARCHIVED' } });
    expect((await http.get(`/api/public/compare?ids=${l1.id},${l2.id}`).expect(200)).body).toHaveLength(1);
    await http.delete('/api/me/shortlist/share').set(auth(tenant.token)).expect(200);
    await http.get(`/api/public/shortlist/${token}`).expect(404);
    expect((await http.get('/api/me/shortlist/share').set(auth(tenant.token)).expect(200)).body.url).toBeNull();
  });

  it('submits one sandbox digital-signing workflow, fences OTP, and recalls the previous version', async () => {
    const body = {
      landlordName: 'Licensed landlord',
      tenantName: 'Licensed tenant',
      propertyAddress: 'Sector 65, Gurugram',
      rent: 28000,
      deposit: 56000,
      startDate: istToday(),
    };
    const draft = await http.post('/api/agreements').set(auth(broker.token)).send(body).expect(201);
    const route = `/api/agreements/${draft.body.id}/digital-sign`;
    const signers = { landlordEmail: email('licensed-landlord'), tenantEmail: email('licensed-tenant'), consentToSendAgreement: true };
    const actor = await prisma.user.findFirstOrThrow({ where: { organizationId: broker.orgId, role: 'BROKER_ADMIN' } });
    await prisma.user.update({ where: { id: actor.id }, data: { emailVerified: true } });
    const settings = app.get(SettingsService);
    const resolver = settings.resolve.bind(settings);
    const credentials = jest.spyOn(settings, 'resolve').mockImplementation((key, orgId) =>
      key === 'emsigner'
        ? Promise.resolve({
            mode: 'sandbox',
            appName: 'BrokerIQ contract test',
            appSecret: 'contract-secret',
            userToken: 'contract-token',
            userName: actor.email,
            sandboxActorEmail: actor.email,
          })
        : resolver(key, orgId),
    );
    let reference = '';
    let remoteStatus = 'In Progress';
    let sends = 0;
    let recalls = 0;
    const provider = jest.spyOn(global, 'fetch').mockImplementation(async (target, init) => {
      const address = new URL(String(target));
      expect(address.origin).toBe('https://demoapi.emsigner.com');
      const input = JSON.parse(String(init?.body));
      const respond = (value: unknown) => Response.json({ IsSuccess: true, Response: value });
      switch (address.pathname) {
        case '/api/ValidateLogin':
          expect(new Headers(init?.headers).get('Authtoken')).toBe('contract-token');
          return respond({ AuthToken: 'fixture-session' });
        case '/api/InitiateAndSign':
          expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer fixture-session');
          expect(input[0].Signatories.map((signer: { EmailId: string; ModeOfSignature: string }) => [signer.EmailId, signer.ModeOfSignature])).toEqual([
            [signers.landlordEmail, '3'],
            [signers.tenantEmail, '3'],
          ]);
          expect(Buffer.from(input[0].FileData, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
          sends++;
          reference = input[0].ReferenceNo;
          return respond({ WorkflowId: 123, ReferenceNo: reference, Status: true });
        case '/api/GetWorkflowInfo':
          expect(input.ReferenceNo).toBe(reference);
          return respond({ WorkflowId: 123, ReferenceNo: reference, WorkflowStatus: remoteStatus, NoOfDocuments: 1, DocumentInfo: [{ DocumentId: 1234 }] });
        case '/api/DownloadWorkflowDocuments':
          return respond({ WorkflowId: 123, ReferenceNo: reference, FileList: [Buffer.from('%PDF-unsigned').toString('base64')] });
        case '/api/RecallWorkflow':
          expect(input.ReferenceNo).toBe(reference);
          recalls++;
          return respond(true);
        default:
          throw new Error('Unexpected emSigner request');
      }
    });
    try {
      await http.post(route).set(auth(tenant.token)).send(signers).expect(404);
      await http
        .post(route)
        .set(auth(broker.token))
        .send({ ...signers, consentToSendAgreement: false })
        .expect(400);
      await http
        .post(route)
        .set(auth(broker.token))
        .send({ ...signers, tenantEmail: signers.landlordEmail })
        .expect(400);
      expect((await http.post(route).set(auth(broker.token)).send(signers).expect(201)).body).toMatchObject({
        provider: 'emsigner',
        mode: 'sandbox',
        status: 'SENT',
      });
      await http.post(route).set(auth(broker.token)).send(signers).expect(201);
      expect(sends).toBe(1);
      await http.post(`/api/agreements/${draft.body.id}/sign`).set(auth(broker.token)).send(signers).expect(409);
      remoteStatus = 'Completed';
      await http
        .post(route + '/refresh')
        .set(auth(broker.token))
        .expect(502);
      expect((await prisma.rentAgreement.findUniqueOrThrow({ where: { id: draft.body.id } })).signStatus).toBe('DRAFT');
      await http.post(`/api/agreements/${draft.body.id}/revisions`).set(auth(broker.token)).send(body).expect(409);
      remoteStatus = 'In Progress';
      const newer = await http
        .post(`/api/agreements/${draft.body.id}/revisions`)
        .set(auth(broker.token))
        .send({ ...body, rent: 30000 })
        .expect(201);
      expect(newer.body.version).toBe(2);
      expect(recalls).toBe(1);
      expect((await prisma.agreementDigitalSigning.findUniqueOrThrow({ where: { agreementId: draft.body.id } })).status).toBe('RECALLED');
    } finally {
      provider.mockRestore();
      credentials.mockRestore();
    }
  });

  it('keeps browser subscriptions bound to the active sign-in and cleans up stale or replaced subscriptions', async () => {
    const alice = await http
      .post('/api/auth/register')
      .send({ name: 'Browser user A', email: email('browser-a'), password: 'Passw0rd!' })
      .expect(201);
    const bob = await http
      .post('/api/auth/register')
      .send({ name: 'Browser user B', email: email('browser-b'), password: 'Passw0rd!' })
      .expect(201);
    const route = '/api/me/push-tokens';
    const endpoint = `https://fcm.googleapis.com/fcm/send/brokeriq-${alice.body.user.id}`;
    const keys = { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16, 6).toString('base64url') };
    const body = (url: string, authKey = keys.auth) => ({ platform: 'web', token: JSON.stringify({ endpoint: url, keys: { ...keys, auth: authKey } }) });
    await http.post(route).set(auth(alice.body.accessToken)).send(body('https://127.0.0.1/internal')).expect(400);
    const [firstKey, secondKey] = await Promise.all([1, 2].map(() => http.get('/api/public/webpush-key').expect(200)));
    expect(firstKey.body.publicKey).toBe(secondKey.body.publicKey);
    expect(await prisma.systemSetting.count({ where: { key: 'webpush.vapid' } })).toBe(1);
    await http.post(route).set(auth(alice.body.accessToken)).send(body(endpoint)).expect(201);
    expect(
      (
        await http
          .get(route + '/web-state')
          .set(auth(alice.body.accessToken))
          .expect(200)
      ).body.enabled,
    ).toBe(true);
    expect(
      (
        await http
          .get(route + '/web-state')
          .set(auth(bob.body.accessToken))
          .expect(200)
      ).body.enabled,
    ).toBe(false);
    await http
      .post(route)
      .set(auth(bob.body.accessToken))
      .send(body(endpoint, Buffer.alloc(16, 9).toString('base64url')))
      .expect(403);

    const transport = jest.spyOn(webpush, 'sendNotification').mockResolvedValue({ statusCode: 201 } as never);
    const service = app.get(WebPushService);
    try {
      await http.post(route).set(auth(bob.body.accessToken)).send(body(endpoint)).expect(201);
      expect(
        (
          await http
            .get(route + '/web-state')
            .set(auth(alice.body.accessToken))
            .expect(200)
        ).body.enabled,
      ).toBe(false);
      expect(await service.send([alice.body.user.id], 'A', 'A')).toBe(0);
      expect(
        await service.send(
          [bob.body.user.id],
          'B',
          'B',
          {},
          {
            [bob.body.user.id]: { notificationId: 'owned-id', recipientUserId: bob.body.user.id },
          },
        ),
      ).toBe(1);
      expect(JSON.parse(transport.mock.calls[0][1] as string)).toMatchObject({ notificationId: 'owned-id', recipientUserId: bob.body.user.id });
      await http.post('/api/auth/logout').send({ refreshToken: bob.body.refreshToken }).expect(200);
      expect(await service.send([bob.body.user.id], 'B', 'B')).toBe(0);
      expect(await prisma.pushToken.count({ where: { platform: 'web', userId: bob.body.user.id } })).toBe(0);

      await http.post(route).set(auth(alice.body.accessToken)).send(body(endpoint)).expect(201);
      transport.mockRejectedValueOnce({ statusCode: 410 });
      expect(await service.send([alice.body.user.id], 'A', 'A')).toBe(0);
      expect(
        (
          await http
            .get(route + '/web-state')
            .set(auth(alice.body.accessToken))
            .expect(200)
        ).body.enabled,
      ).toBe(false);
    } finally {
      transport.mockRestore();
    }
  });
});
