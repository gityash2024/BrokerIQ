import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { defaultModulePolicies } from '@brokeriq/shared';
const mediaRoot = mkdtempSync(join(tmpdir(), 'brokeriq-invoice-property-privacy-'));
process.env.MEDIA_ROOT = mediaRoot;
const { AppModule } = require('../src/app.module');
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { ModulesService } from '../src/core/features/modules.service';
import { MailService } from '../src/core/mail/mail.service';
import { WhatsAppService } from '../src/modules/whatsapp/whatsapp.service';

/** Approved Half rule: retain financial operations, hide private artifacts; existing client links stay valid. */
describe('Invoice property privacy with preserved financial flows (isolated PostgreSQL)', () => {
  let app: INestApplication, db: PrismaService, orgId: string, foreignId: string, leadId: string;
  const uid = randomUUID(),
    actors: Record<string, { id: string; token: string }> = {},
    waSend = jest.fn(async () => undefined),
    emailSend = jest.fn(async () => false);
  const http = () => request(app.getHttpServer()),
    auth = (who = 'agent') => ({ Authorization: 'Bearer ' + actors[who].token });
  const path = (id: string) => '/api/broker/invoices/' + id;
  async function setGrant(propertyId: string, accessMode = 'HALF', expiresAt: Date | null = null, status = 'APPROVED') {
    await db.inventoryDetailAccess.upsert({
      where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } },
      create: { inventoryId: propertyId, agentId: actors.agent.id, accessMode, status, expiresAt },
      update: { accessMode, status, expiresAt },
    });
  }
  async function fixture() {
    const secret = 'PRIVATE-813-' + randomUUID(),
      property = await db.inventoryItem.create({
        data: {
          organizationId: orgId,
          createdById: actors.admin.id,
          sector: '46',
          houseNo: '813',
          ownerPhone: '+919876540813',
          status: 'ACTIVE',
          availability: 'AVAILABLE',
          verificationStatus: 'VERIFIED',
          directoryMonth: '2026-12',
        },
      });
    await setGrant(property.id, 'FULL');
    const deal = await db.deal.create({
      data: {
        organizationId: orgId,
        leadId,
        agentId: actors.agent.id,
        inventoryId: property.id,
        privacyInventoryIds: [property.id],
        title: secret,
        notes: secret,
        dealValue: 25000,
        commissionAmount: 1000,
      },
    });
    const fields = {
      dealId: deal.id,
      clientName: secret,
      clientPhone: '+919876540813',
      clientEmail: 'private-owner813@e2e.test',
      useLeadContactDefaults: false,
      gstPct: 18,
      notes: secret,
      items: [{ description: 'Brokerage — ' + secret, amount: 1000 }],
    };
    const inv = (await http().post('/api/broker/invoices').set(auth()).send(fields).expect(201)).body;
    return { secret, property, deal, fields, inv, token: inv.link.split('/pay/')[1] };
  }
  const masked = (record: any, secret: string) => {
    expect(record).toMatchObject({
      privacyRestricted: true,
      clientName: 'Client',
      clientPhone: null,
      clientEmail: null,
      notes: null,
      paidRef: null,
      items: [{ description: 'Brokerage', amount: 1000 }],
    });
    expect(record.publicToken).toBeUndefined();
    expect(record.link).toBeUndefined();
    expect(JSON.stringify(record)).not.toContain(secret);
    expect(JSON.stringify(record)).not.toContain('+919876540813');
  };
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({ trySendTemplate: emailSend, sendTemplateOutcome: async () => 'REJECTED' })
      .overrideProvider(WhatsAppService)
      .useValue({ send: waSend })
      .compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    jest
      .spyOn(app.get(ModulesService), 'all')
      .mockResolvedValue({ ...defaultModulePolicies(), deals: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] } });
    orgId = (await db.organization.create({ data: { name: 'Isolated invoice privacy firm', slug: 'invoice-privacy-' + uid, upiId: 'regression@upi' } })).id;
    foreignId = (await db.organization.create({ data: { name: 'Other isolated invoice privacy firm', slug: 'foreign-invoice-privacy-' + uid } })).id;
    for (const [who, role, organizationId, grants] of [
      ['admin', 'BROKER_ADMIN', orgId, []],
      ['agent', 'BROKER_AGENT', orgId, []],
      ['peer', 'BROKER_AGENT', orgId, []],
      ['foreign', 'BROKER_ADMIN', foreignId, []],
      ['editor', 'SUB_BROKER_ADMIN', orgId, ['deals:view', 'deals:edit']],
    ] as const) {
      const user = await db.user.create({
        data: { name: who, role, organizationId, delegatedPermissions: [...grants], email: who + '.invoice-privacy.' + uid + '@e2e.test' },
        include: { organization: true },
      });
      actors[who] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    leadId = (await db.lead.create({ data: { organizationId: orgId, name: 'Scoped client', phone: '+919123456780', assignedToId: actors.agent.id } })).id;
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
    await rm(mediaRoot, { recursive: true, force: true });
  });
  it('projects list/detail/create/update safely and preserves originals when older forms echo hidden notes', async () => {
    const f = await fixture();
    await setGrant(f.property.id);
    masked((await http().get(path(f.inv.id)).set(auth()).expect(200)).body, f.secret);
    const legacy = (await http().get('/api/broker/invoices').set(auth()).expect(200)).body;
    masked(
      legacy.find((r: any) => r.id === f.inv.id),
      f.secret,
    );
    const page = (await http().get('/api/broker/invoices?paginated=true').set(auth()).expect(200)).body;
    masked(
      page.items.find((r: any) => r.id === f.inv.id),
      f.secret,
    );
    const revised = (await http().patch(path(f.inv.id)).set(auth()).send({ notes: null, dueDate: '2026-12-20' }).expect(200)).body;
    masked(revised, f.secret);
    expect(revised).toMatchObject({ total: 1180, paidAmount: 0, outstandingAmount: 1180, status: 'SENT' });
    const stored = await db.clientInvoice.findUniqueOrThrow({ where: { id: f.inv.id } });
    expect(stored.notes).toBe(f.secret);
    expect(stored.clientName).toBe(f.secret);
    expect(stored.publicToken).toBe(f.token);
    // Creation while Half saves original input without returning its private text/token to the restricted actor.
    const created = (await http().post('/api/broker/invoices').set(auth()).send(f.fields).expect(201)).body;
    masked(created, f.secret);
    expect((await db.clientInvoice.findUniqueOrThrow({ where: { id: created.id } })).notes).toBe(f.secret);
    const admin = (await http().get(path(f.inv.id)).set(auth('admin')).expect(200)).body;
    expect(admin).toMatchObject({ clientName: f.secret, notes: f.secret, publicToken: f.token });
    expect(admin.link).toContain(f.token);
    for (const who of ['peer', 'foreign']) await http().get(path(f.inv.id)).set(auth(who)).expect(404);
  });
  it('retains pending plain payment reporting, retries and legacy whole-paid while hiding references/custom modes', async () => {
    const f = await fixture();
    await setGrant(f.property.id);
    const input = { amount: 300, mode: 'OWNER-813', reference: f.secret, idempotencyKey: randomUUID() };
    const first = (
      await http()
        .post(path(f.inv.id) + '/payments')
        .set(auth())
        .send(input)
        .expect(201)
    ).body;
    expect(first).toMatchObject({
      amount: 300,
      status: 'PENDING',
      reference: null,
      mode: 'OTHER',
      proofMediaId: null,
      proofUrl: null,
      privacyRestricted: true,
    });
    expect(JSON.stringify(first)).not.toContain(f.secret);
    const retry = (
      await http()
        .post(path(f.inv.id) + '/payments')
        .set(auth())
        .send(input)
        .expect(201)
    ).body;
    expect(retry).toEqual(first);
    const history = (
      await http()
        .get(path(f.inv.id) + '/payments')
        .set(auth())
        .expect(200)
    ).body;
    expect(history).toMatchObject({ paidAmount: 0, outstandingAmount: 1180, privacyRestricted: true });
    expect(history.items[0].reference).toBeNull();
    const paid = (await http().patch(path(f.inv.id)).set(auth()).send({ status: 'PAID', paidMode: 'OWNER-813', paidRef: f.secret, notes: null }).expect(200))
      .body;
    masked(paid, f.secret);
    expect(paid).toMatchObject({ status: 'PAID', paidAmount: 1180, outstandingAmount: 0, paidMode: 'OTHER' });
    await http().patch(path(f.inv.id)).set(auth()).send({ status: 'PAID', paidRef: null, paidMode: null, notes: null }).expect(200);
    expect(await db.clientInvoice.findUniqueOrThrow({ where: { id: f.inv.id } })).toMatchObject({
      notes: f.secret,
      paidRef: f.secret,
      paidMode: 'OWNER-813',
      paidAmount: 1180,
    });
    expect((await db.clientInvoicePayment.findUniqueOrThrow({ where: { id: first.id } })).reference).toBe(f.secret);
  });
  it('denies proof upload/read/attachment/send before provider calls while preserving existing client links and PDFs', async () => {
    const f = await fixture(),
      bytes = await sharp({ create: { width: 24, height: 18, channels: 3, background: '#31a467' } })
        .png()
        .toBuffer();
    const signed = (
      await http()
        .post(path(f.inv.id) + '/payment-proof-upload')
        .set(auth())
        .send({ contentType: 'image/png' })
        .expect(201)
    ).body;
    const uploadToken = new URL(signed.uploadUrl).pathname.split('/').pop();
    await http()
      .put('/api/media/upload/' + uploadToken)
      .set('Content-Type', 'image/png')
      .send(bytes)
      .expect(200);
    const input = { amount: 100, mode: 'UPI', reference: f.secret, proofMediaId: signed.proofMediaId, idempotencyKey: randomUUID() };
    const report = (
      await http()
        .post(path(f.inv.id) + '/payments')
        .set(auth())
        .send(input)
        .expect(201)
    ).body;
    await setGrant(f.property.id);
    const before = await db.clientInvoicePayment.count({ where: { invoiceId: f.inv.id } });
    waSend.mockClear();
    emailSend.mockClear();
    await http()
      .post(path(f.inv.id) + '/payment-proof-upload')
      .set(auth())
      .send({ contentType: 'image/png' })
      .expect(403);
    await http()
      .get(path(f.inv.id) + '/payments/' + report.id + '/proof')
      .set(auth())
      .expect(403);
    await http()
      .post(path(f.inv.id) + '/payments')
      .set(auth())
      .send(input)
      .expect(403);
    await http()
      .post(path(f.inv.id) + '/payments')
      .set(auth())
      .send({ ...input, idempotencyKey: randomUUID() })
      .expect(403);
    await http()
      .post(path(f.inv.id) + '/send')
      .set(auth())
      .send({})
      .expect(403);
    expect(waSend).not.toHaveBeenCalled();
    expect(emailSend).not.toHaveBeenCalled();
    expect(await db.clientInvoicePayment.count({ where: { invoiceId: f.inv.id } })).toBe(before);
    const history = (
      await http()
        .get(path(f.inv.id) + '/payments')
        .set(auth())
        .expect(200)
    ).body;
    expect(history.items[0]).toMatchObject({ proofMediaId: null, proofUrl: null, reference: null });
    const client = (
      await http()
        .get('/api/public/invoices/' + f.token)
        .expect(200)
    ).body;
    expect(client).toMatchObject({ clientName: f.secret, notes: f.secret, total: 1180 });
    expect(client.upi).toContain('am=1180.00');
    await http()
      .get('/api/public/invoices/' + f.token + '/pdf?lang=en')
      .expect(200)
      .expect('Content-Type', /application\/pdf/);
    expect((await db.clientInvoice.findUniqueOrThrow({ where: { id: f.inv.id } })).publicToken).toBe(f.token);
    // Admin's authorized proof read is unchanged.
    expect(
      (
        await http()
          .get(path(f.inv.id) + '/payments/' + report.id + '/proof')
          .set(auth('admin'))
          .expect(200)
      ).body.equals(bytes),
    ).toBe(true);
  });
  it('rechecks sector Full precedence, expiry, revoke, independent grants and historical property scope on every read', async () => {
    const f = await fixture();
    await setGrant(f.property.id);
    const sector = await db.inventorySectorDelegation.create({
      data: {
        organizationId: orgId,
        agentId: actors.agent.id,
        batchId: randomUUID(),
        sector: '46',
        scope: 'PENDING',
        selectionVersion: randomUUID(),
        reviewedById: actors.admin.id,
        expiresAt: new Date(Date.now() + 3600000),
        items: { create: { inventoryId: f.property.id, inventoryRevision: f.property.revision } },
      },
    });
    expect((await http().get(path(f.inv.id)).set(auth()).expect(200)).body.link).toContain(f.token);
    await db.inventorySectorDelegation.update({ where: { id: sector.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    masked((await http().get(path(f.inv.id)).set(auth()).expect(200)).body, f.secret);
    await db.inventorySectorDelegation.update({ where: { id: sector.id }, data: { expiresAt: new Date(Date.now() + 3600000), revokedAt: new Date() } });
    masked((await http().get(path(f.inv.id)).set(auth()).expect(200)).body, f.secret);
    await setGrant(f.property.id, 'FULL', new Date(Date.now() - 1000));
    masked((await http().get(path(f.inv.id)).set(auth()).expect(200)).body, f.secret);
    await setGrant(f.property.id, 'FULL');
    expect((await http().get(path(f.inv.id)).set(auth()).expect(200)).body.clientName).toBe(f.secret);
    await setGrant(f.property.id, 'FULL', null, 'REVOKED');
    masked((await http().get(path(f.inv.id)).set(auth()).expect(200)).body, f.secret);
    await http()
      .patch('/api/deals/' + f.deal.id)
      .set(auth('admin'))
      .send({ inventoryId: null })
      .expect(200);
    masked((await http().get(path(f.inv.id)).set(auth()).expect(200)).body, f.secret);
    await setGrant(f.property.id, 'FULL');
    expect((await http().get(path(f.inv.id)).set(auth()).expect(200)).body.clientName).toBe(f.secret);
  });
  it('projects every delegated reviewer response, including idempotent verify/reject/void paths and reminder reasons', async () => {
    const f = await fixture();
    const report = (
      await http()
        .post(path(f.inv.id) + '/payments')
        .set(auth())
        .send({ amount: 100, mode: 'OWNER-813', reference: f.secret, idempotencyKey: randomUUID() })
        .expect(201)
    ).body;
    const paymentPath = path(f.inv.id) + '/payments/' + report.id;
    for (let i = 0; i < 2; i++) {
      const result = (
        await http()
          .post(paymentPath + '/verify')
          .set(auth('editor'))
          .send({ reason: f.secret })
          .expect(201)
      ).body;
      expect(result).toMatchObject({ reference: null, reviewReason: null, mode: 'OTHER', privacyRestricted: true });
    }
    const history = (
      await http()
        .get(path(f.inv.id) + '/payments')
        .set(auth('editor'))
        .expect(200)
    ).body;
    expect(history.items[0].reviewReason).toBeNull();
    for (let i = 0; i < 2; i++)
      expect(
        (
          await http()
            .post(paymentPath + '/void')
            .set(auth('editor'))
            .send({ reason: f.secret })
            .expect(201)
        ).body,
      ).toMatchObject({ reference: null, reviewReason: null, privacyRestricted: true });
    const second = (
      await http()
        .post(path(f.inv.id) + '/payments')
        .set(auth())
        .send({ amount: 100, mode: 'UPI', reference: f.secret, idempotencyKey: randomUUID() })
        .expect(201)
    ).body;
    for (let i = 0; i < 2; i++)
      expect(
        (
          await http()
            .post(path(f.inv.id) + '/payments/' + second.id + '/reject')
            .set(auth('editor'))
            .send({ reason: f.secret })
            .expect(201)
        ).body,
      ).toMatchObject({ reference: null, reviewReason: null, privacyRestricted: true });
    await db.job.create({
      data: { type: 'invoice.reminder-attempt', status: 'DONE', payload: { invoiceId: f.inv.id, orgId, outcome: 'CONFIRMED_SENT', reason: f.secret } },
    });
    expect(
      (
        await http()
          .get(path(f.inv.id) + '/reminders')
          .set(auth('editor'))
          .expect(200)
      ).body.items[0].reason,
    ).toBeNull();
    expect(
      (
        await http()
          .get(path(f.inv.id) + '/reminders')
          .set(auth('admin'))
          .expect(200)
      ).body.items[0].reason,
    ).toBe(f.secret);
  });
  it('projects cancelled idempotent responses without dropping the financial record or rewriting hidden notes', async () => {
    const f = await fixture();
    await setGrant(f.property.id);
    masked((await http().patch(path(f.inv.id)).set(auth()).send({ status: 'CANCELLED', notes: null }).expect(200)).body, f.secret);
    masked((await http().patch(path(f.inv.id)).set(auth()).send({ status: 'CANCELLED' }).expect(200)).body, f.secret);
    expect(await db.clientInvoice.findUniqueOrThrow({ where: { id: f.inv.id } })).toMatchObject({
      status: 'CANCELLED',
      notes: f.secret,
      total: 1180,
      paidAmount: 0,
      publicToken: f.token,
    });
  });
});
