import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { defaultModulePolicies, LANGUAGE_CODES } from '@brokeriq/shared';
const mediaRoot = mkdtempSync(join(tmpdir(), 'brokeriq-invoice-payments-'));
process.env.MEDIA_ROOT = mediaRoot;
const { AppModule } = require('../src/app.module');
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { ModulesService } from '../src/core/features/modules.service';
import { LocalStorageService } from '../src/core/media/local-storage.service';
import { MailService } from '../src/core/mail/mail.service';
import { WhatsAppService } from '../src/modules/whatsapp/whatsapp.service';
import { NotificationsService } from '../src/core/notifications/notifications.service';
import { InvoicesService } from '../src/modules/invoices/invoices.service';
import { IntegrationNotConfiguredException } from '../src/common/exceptions';

/** Isolated PostgreSQL plus real HTTP guards/row locks/media encryption. No provider sends. */
describe('Invoice partial receipt verification and private proof', () => {
  let app: INestApplication, db: PrismaService, storage: LocalStorageService, orgId: string, foreignId: string, leadId: string;
  const uid = randomUUID();
  const actors: Record<string, { id: string; token: string }> = {};
  const http = () => request(app.getHttpServer());
  const auth = (who = 'admin') => ({ Authorization: 'Bearer ' + actors[who].token });
  const invoicePath = (id: string) => '/api/broker/invoices/' + id;
  const paymentPath = (id: string, paymentId?: string) => invoicePath(id) + '/payments' + (paymentId ? '/' + paymentId : '');
  async function invoice(dealId?: string, gstPct = 18) {
    return (
      await http()
        .post('/api/broker/invoices')
        .set(auth('agent'))
        .send({
          leadId,
          dealId,
          clientName: 'Receipt test client',
          gstPct,
          items: [{ description: 'Agreed brokerage', amount: 1000 }],
        })
        .expect(201)
    ).body;
  }
  async function claim(id: string, amount: number, overrides = {}) {
    return (
      await http()
        .post(paymentPath(id))
        .set(auth('agent'))
        .send({ amount, mode: 'UPI', reference: 'UTR-' + randomUUID(), idempotencyKey: randomUUID(), ...overrides })
        .expect(201)
    ).body;
  }
  async function deal() {
    return db.deal.create({
      data: { organizationId: orgId, leadId, agentId: actors.agent.id, title: 'Receipt linked deal', dealValue: 25000, commissionAmount: 1000 },
    });
  }
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({ trySendTemplate: async () => false, sendTemplateOutcome: async () => 'REJECTED' })
      .compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    storage = app.get(LocalStorageService);
    jest
      .spyOn(app.get(ModulesService), 'all')
      .mockResolvedValue({ ...defaultModulePolicies(), deals: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] } });
    orgId = (await db.organization.create({ data: { name: 'Invoice receipt test', slug: 'invoice-receipt-' + uid, upiId: 'test@okicici' } })).id;
    foreignId = (await db.organization.create({ data: { name: 'Other invoice firm', slug: 'other-invoice-' + uid } })).id;
    for (const [who, role, organizationId, grants] of [
      ['admin', 'BROKER_ADMIN', orgId, []],
      ['agent', 'BROKER_AGENT', orgId, []],
      ['peer', 'BROKER_AGENT', orgId, []],
      ['foreign', 'BROKER_ADMIN', foreignId, []],
      ['editor', 'SUB_BROKER_ADMIN', orgId, ['deals:view', 'deals:edit']],
      ['viewer', 'SUB_BROKER_ADMIN', orgId, ['deals:view']],
    ] as const) {
      const user = await db.user.create({
        data: { name: who, role, organizationId, email: who + '.invoice.' + uid + '@e2e.test', delegatedPermissions: [...grants] },
        include: { organization: true },
      });
      actors[who] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    leadId = (await db.lead.create({ data: { organizationId: orgId, name: 'Scoped invoice client', phone: '+919123456783', assignedToId: actors.agent.id } }))
      .id;
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
    await rm(mediaRoot, { recursive: true, force: true });
  });

  it('rolls invoice creation, sequence and history back together if audit persistence fails', async () => {
    const before = await db.clientInvoice.count({ where: { organizationId: orgId } });
    const seq = (await db.organization.findUniqueOrThrow({ where: { id: orgId } })).invoiceSeq;
    const trigger = 'invoice_create_failure_' + uid.replace(/-/g, '');
    try {
      await db.$executeRawUnsafe(
        `CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" = '${orgId}' AND NEW.action = 'invoice.create' THEN RAISE EXCEPTION 'Isolated invoice creation audit failure'; END IF; RETURN NEW; END; $$`,
      );
      await db.$executeRawUnsafe(`CREATE TRIGGER "${trigger}" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`);
      await http()
        .post('/api/broker/invoices')
        .set(auth('agent'))
        .send({ leadId, clientName: 'Rollback invoice', items: [{ description: 'Brokerage', amount: 1000 }] })
        .expect(500);
      expect(await db.clientInvoice.count({ where: { organizationId: orgId } })).toBe(before);
      expect((await db.organization.findUniqueOrThrow({ where: { id: orgId } })).invoiceSeq).toBe(seq);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON "AuditLog"`);
      await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${trigger}"()`);
    }
  });

  it('keeps a reported payment pending and private, without reducing outstanding or adding commission', async () => {
    const d = await deal();
    const inv = await invoice(d.id);
    const payment = await claim(inv.id, 590);
    expect(payment).toMatchObject({ amount: 590, status: 'PENDING', createdById: actors.agent.id, verifiedById: null });
    const got = (await http().get(invoicePath(inv.id)).set(auth()).expect(200)).body;
    expect(got).toMatchObject({ paidAmount: 0, outstandingAmount: 1180, status: 'SENT' });
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).commissionReceived).toBe(0);
    const token = inv.link.split('/pay/')[1];
    const pub = (
      await http()
        .get('/api/public/invoices/' + token)
        .expect(200)
    ).body;
    expect(new URL(pub.upi).searchParams.get('am')).toBe('1180.00');
    expect(pub.payments).toBeUndefined();
    expect(JSON.stringify(pub)).not.toContain(payment.id);
    await http().get(paymentPath(inv.id)).set(auth('peer')).expect(404);
    await http().get(paymentPath(inv.id)).set(auth('foreign')).expect(404);
    await http()
      .post(paymentPath(inv.id, payment.id) + '/verify')
      .set(auth('agent'))
      .send({})
      .expect(403);
  });

  it('verifies partial and final receipts exactly once under concurrent retries, excluding GST from commission', async () => {
    const d = await deal();
    const inv = await invoice(d.id);
    const a = await claim(inv.id, 590);
    const verify = () =>
      http()
        .post(paymentPath(inv.id, a.id) + '/verify')
        .set(auth('editor'))
        .send({ reason: 'Bank receipt checked' });
    const results = await Promise.all([verify(), verify()]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({ paidAmount: 590, status: 'SENT', paidAt: null });
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).commissionReceived).toBe(500);
    expect(await db.auditLog.count({ where: { entityId: inv.id, action: 'invoice.payment.verified' } })).toBe(1);
    const pub = (
      await http()
        .get('/api/public/invoices/' + inv.link.split('/pay/')[1])
        .expect(200)
    ).body;
    expect(new URL(pub.upi).searchParams.get('am')).toBe('590.00');
    const summary = (await http().get('/api/broker/invoices?paginated=true&status=SENT').set(auth('agent')).expect(200)).body;
    expect(summary.items.find((i: any) => i.id === inv.id)).toMatchObject({ paidAmount: 590, outstandingAmount: 590 });
    const b = await claim(inv.id, 590);
    await http()
      .post(paymentPath(inv.id, b.id) + '/verify')
      .set(auth())
      .send({})
      .expect(201);
    expect(await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({ status: 'PAID', paidAmount: 1180 });
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).commissionReceived).toBe(1000);
    const pdf = await http()
      .get('/api/public/invoices/' + inv.link.split('/pay/')[1] + '/pdf')
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
  });

  it('rejects conflicting idempotency payloads while returning the original pending report on retries', async () => {
    const inv = await invoice();
    const input = { amount: 300, mode: 'CASH', idempotencyKey: randomUUID() };
    const [a, b] = await Promise.all([
      http().post(paymentPath(inv.id)).set(auth('agent')).send(input),
      http().post(paymentPath(inv.id)).set(auth('agent')).send(input),
    ]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.id).toBe(b.body.id);
    await http()
      .post(paymentPath(inv.id))
      .set(auth('agent'))
      .send({ ...input, amount: 301 })
      .expect(409);
    await http()
      .post(paymentPath(inv.id))
      .set(auth('agent'))
      .send({ ...input, amount: 1.001, idempotencyKey: randomUUID() })
      .expect(400);
    expect(await db.clientInvoicePayment.count({ where: { invoiceId: inv.id } })).toBe(1);
  });

  it('serializes competing amounts to prevent overpayment, with reasoned rejection and immutable history', async () => {
    const inv = await invoice();
    const a = await claim(inv.id, 800);
    const b = await claim(inv.id, 800);
    const results = await Promise.all(
      [a, b].map((p) =>
        http()
          .post(paymentPath(inv.id, p.id) + '/verify')
          .set(auth())
          .send({}),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const pending = await db.clientInvoicePayment.findFirstOrThrow({ where: { invoiceId: inv.id, status: 'PENDING' } });
    await http()
      .post(paymentPath(inv.id, pending.id) + '/reject')
      .set(auth())
      .send({ reason: ' ' })
      .expect(400);
    await http()
      .post(paymentPath(inv.id, pending.id) + '/reject')
      .set(auth())
      .send({ reason: 'Duplicate receipt report' })
      .expect(201);
    expect(await db.clientInvoicePayment.count({ where: { invoiceId: inv.id } })).toBe(2);
    await http().patch(invoicePath(inv.id)).set(auth()).send({ status: 'CANCELLED' }).expect(409);
  });

  it('voids only the verified receipt and its credited commission once; later whole-payment remains compatible', async () => {
    const d = await deal();
    const inv = await invoice(d.id);
    const a = await claim(inv.id, 590);
    await http()
      .post(paymentPath(inv.id, a.id) + '/verify')
      .set(auth())
      .send({})
      .expect(201);
    const voidIt = () =>
      http()
        .post(paymentPath(inv.id, a.id) + '/void')
        .set(auth())
        .send({ reason: 'Bank reversed this transfer' });
    const results = await Promise.all([voidIt(), voidIt()]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({ paidAmount: 0, status: 'SENT' });
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).commissionReceived).toBe(0);
    expect(await db.auditLog.count({ where: { entityId: inv.id, action: 'invoice.payment.voided' } })).toBe(1);
    const paid = () => http().patch(invoicePath(inv.id)).set(auth('agent')).send({ status: 'PAID', paidMode: 'UPI', paidRef: 'Checked legacy reference' });
    const done = await Promise.all([paid(), paid()]);
    expect(done.map((r) => r.status)).toEqual([200, 200]);
    expect(await db.clientInvoicePayment.count({ where: { invoiceId: inv.id, status: 'VERIFIED' } })).toBe(1);
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).commissionReceived).toBe(1000);
  });

  it('does not credit historical fully-paid baseline invoices again', async () => {
    const d = await deal();
    await db.deal.update({ where: { id: d.id }, data: { commissionReceived: 1000 } });
    const inv = await db.clientInvoice.create({
      data: {
        organizationId: orgId,
        dealId: d.id,
        number: 'LEGACY-' + uid,
        clientName: 'Historical client',
        items: [],
        subtotal: 1000,
        total: 1180,
        paidAmount: 1180,
        status: 'PAID',
        publicToken: randomUUID(),
      },
    });
    await http().patch(invoicePath(inv.id)).set(auth()).send({ status: 'PAID' }).expect(200);
    expect(await db.clientInvoicePayment.count({ where: { invoiceId: inv.id } })).toBe(0);
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).commissionReceived).toBe(1000);
  });

  it('binds private immutable proof to its invoice and blocks generic/public and cross-agent reads', async () => {
    const inv = await invoice();
    const other = await invoice();
    const signed = (
      await http()
        .post(invoicePath(inv.id) + '/payment-proof-upload')
        .set(auth('agent'))
        .send({ contentType: 'application/pdf' })
        .expect(201)
    ).body;
    expect(signed.publicUrl).toBeUndefined();
    expect(signed.maxBytes).toBe(10 * 1024 * 1024);
    const bytes = await new Promise<Buffer>((resolve) => {
      const doc = new PDFDocument();
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.text('Isolated invoice payment evidence');
      doc.addPage().text('Evidence page two');
      doc.end();
    });
    const token = new URL(signed.uploadUrl).pathname.split('/').pop();
    await http()
      .put('/api/media/upload/' + token)
      .set('Content-Type', 'application/pdf')
      .send(bytes)
      .expect(200);
    await http()
      .put('/api/media/upload/' + token)
      .set('Content-Type', 'application/pdf')
      .send(Buffer.from('%PDF-1.4 replacement'))
      .expect(409);
    await http()
      .get('/api/media/f/' + signed.proofMediaId)
      .expect(404);
    const payment = await claim(inv.id, 200, { proofMediaId: signed.proofMediaId });
    expect(payment.proofUrl).toBeTruthy();
    expect(payment.proofSha256).toBeUndefined();
    await http()
      .get('/api' + payment.proofUrl)
      .expect(401);
    await http()
      .get('/api' + payment.proofUrl)
      .set(auth('peer'))
      .expect(404);
    await http()
      .get('/api' + payment.proofUrl)
      .set(auth('foreign'))
      .expect(404);
    const proof = await http()
      .get('/api' + payment.proofUrl)
      .set(auth())
      .expect(200);
    expect(proof.headers['cache-control']).toBe('private, no-store');
    expect(proof.body).toEqual(bytes);
    const page = await http()
      .get('/api' + payment.proofUrl + '?render=page&page=2')
      .set(auth())
      .expect(200);
    expect(page.body).toMatchObject({ contentType: 'image/png', page: 2, pages: 2 });
    expect(page.body.data.length).toBeGreaterThan(100);
    await http()
      .get('/api' + payment.proofUrl + '?render=page&page=3')
      .set(auth())
      .expect(400);
    await http()
      .post(paymentPath(other.id))
      .set(auth('agent'))
      .send({ amount: 200, mode: 'UPI', idempotencyKey: randomUUID(), proofMediaId: signed.proofMediaId })
      .expect(400);
    await http()
      .post(invoicePath(inv.id) + '/payment-proof-upload')
      .set(auth('viewer'))
      .send({ contentType: 'application/pdf' })
      .expect(403);
  });

  it('preserves exact original PNG payment evidence with idempotent uploads and immutable saved proof', async () => {
    const inv = await invoice();
    const bytes = await sharp({ create: { width: 24, height: 18, channels: 3, background: '#31a467' } })
      .png()
      .toBuffer();
    const signed = (
      await http()
        .post(invoicePath(inv.id) + '/payment-proof-upload')
        .set(auth('agent'))
        .send({ contentType: 'image/png' })
        .expect(201)
    ).body;
    const token = new URL(signed.uploadUrl).pathname.split('/').pop();
    for (let i = 0; i < 2; i++)
      await http()
        .put('/api/media/upload/' + token)
        .set('Content-Type', 'image/png')
        .send(bytes)
        .expect(200);
    const payment = await claim(inv.id, 300, { proofMediaId: signed.proofMediaId });
    const preview = await http()
      .get(paymentPath(inv.id, payment.id) + '/proof')
      .set(auth())
      .expect(200);
    expect(preview.headers['content-type']).toContain('image/png');
    expect(preview.body.equals(bytes)).toBe(true);
    const different = await sharp({ create: { width: 24, height: 18, channels: 3, background: '#b4519d' } })
      .png()
      .toBuffer();
    await http()
      .put('/api/media/upload/' + token)
      .set('Content-Type', 'image/png')
      .send(different)
      .expect(409);
    expect(
      (
        await http()
          .get(paymentPath(inv.id, payment.id) + '/proof')
          .set(auth())
          .expect(200)
      ).body.equals(bytes),
    ).toBe(true);
  });

  it('preserves prior manual collections above the agreed amount and rolls back rejected financial audits', async () => {
    const d = await deal();
    await db.deal.update({ where: { id: d.id }, data: { commissionReceived: 1200 } });
    const inv = await invoice(d.id);
    const payment = await claim(inv.id, 590);
    await http()
      .post(paymentPath(inv.id, payment.id) + '/verify')
      .set(auth())
      .send({})
      .expect(201);
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).commissionReceived).toBe(1200);
    await http()
      .post(paymentPath(inv.id, payment.id) + '/void')
      .set(auth())
      .send({ reason: 'Receipt reversed' })
      .expect(201);
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).commissionReceived).toBe(1200);

    const clean = await deal();
    const pending = await invoice(clean.id);
    const report = await claim(pending.id, 590);
    const functionName = 'invoice_receipt_audit_' + uid.replace(/-/g, '');
    await db.$executeRawUnsafe(
      `CREATE FUNCTION "${functionName}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."entityId" = '${pending.id}' AND NEW.action = 'invoice.payment.verified' THEN RAISE EXCEPTION 'isolated audit rejection'; END IF; RETURN NEW; END $$`,
    );
    await db.$executeRawUnsafe(`CREATE TRIGGER "${functionName}" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION "${functionName}"()`);
    try {
      await http()
        .post(paymentPath(pending.id, report.id) + '/verify')
        .set(auth())
        .send({})
        .expect(500);
      expect((await db.clientInvoice.findUniqueOrThrow({ where: { id: pending.id } })).paidAmount).toBe(0);
      expect((await db.clientInvoicePayment.findUniqueOrThrow({ where: { id: report.id } })).status).toBe('PENDING');
      expect((await db.deal.findUniqueOrThrow({ where: { id: clean.id } })).commissionReceived).toBe(0);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER "${functionName}" ON "AuditLog"`);
      await db.$executeRawUnsafe(`DROP FUNCTION "${functionName}"()`);
    }
  });

  it('audits paid metadata corrections without changing its verified money or requiring a new legacy field', async () => {
    const inv = await invoice();
    await http().patch(invoicePath(inv.id)).set(auth()).send({ status: 'PAID', paidMode: 'UPI', paidRef: 'original-reference' }).expect(200);
    await http()
      .patch(invoicePath(inv.id))
      .set(auth())
      .send({ paidMode: 'BANK', paidRef: 'correct-reference', reason: 'Corrected bank reference' })
      .expect(200);
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: inv.id, action: 'invoice.update' }, orderBy: { createdAt: 'desc' } });
    expect(audit.meta).toMatchObject({
      reason: 'Corrected bank reference',
      before: { status: 'PAID', paidAmount: 1180, paidRef: 'original-reference' },
      after: { status: 'PAID', paidAmount: 1180, paidRef: 'correct-reference' },
    });
    expect(await db.clientInvoicePayment.count({ where: { invoiceId: inv.id, status: 'VERIFIED' } })).toBe(1);
  });

  it('claims a reminder interval once across concurrent workers and replay, using current outstanding', async () => {
    const inv = await invoice();
    const a = await claim(inv.id, 590);
    await http()
      .post(paymentPath(inv.id, a.id) + '/verify')
      .set(auth())
      .send({})
      .expect(201);
    const now = new Date();
    await db.clientInvoice.update({ where: { id: inv.id }, data: { dueDate: new Date(now.getTime() - 86400000), clientEmail: 'reminder@e2e.test' } });
    const wa = jest.spyOn(app.get(WhatsAppService), 'send').mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {} as any;
    });
    const mail = jest.spyOn(app.get(MailService), 'sendTemplateOutcome').mockResolvedValue('REJECTED');
    const notify = jest.spyOn(app.get(NotificationsService), 'notifyOrg').mockResolvedValue(undefined);
    try {
      const sent = await Promise.all([app.get(InvoicesService).runReminders(now), app.get(InvoicesService).runReminders(now)]);
      expect(sent.reduce((a, b) => a + b, 0)).toBe(1);
      expect(wa).toHaveBeenCalledTimes(1);
      expect(mail).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledTimes(1);
      expect((wa.mock.calls[0][2] as any).text).toContain('590');
      expect((await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).remindersSent).toBe(1);
      expect(await app.get(InvoicesService).runReminders(now)).toBe(0);
      expect(wa).toHaveBeenCalledTimes(1);
    } finally {
      wa.mockRestore();
      mail.mockRestore();
      notify.mockRestore();
    }
  });

  it('does not consume a reminder or announce delivery when all channels fail, and leaves a retry eligible', async () => {
    const inv = await invoice();
    const now = new Date();
    await db.clientInvoice.update({ where: { id: inv.id }, data: { dueDate: new Date(now.getTime() - 86400000), clientEmail: 'failed-reminder@e2e.test' } });
    const wa = jest.spyOn(app.get(WhatsAppService), 'send').mockRejectedValue(new IntegrationNotConfiguredException('whatsapp'));
    const mail = jest.spyOn(app.get(MailService), 'sendTemplateOutcome').mockResolvedValue('REJECTED');
    const notify = jest.spyOn(app.get(NotificationsService), 'notifyOrg').mockResolvedValue(undefined);
    try {
      expect(await app.get(InvoicesService).runReminders(now)).toBe(0);
      expect(await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({ remindersSent: 0, lastReminderAt: null });
      expect(notify).not.toHaveBeenCalled();
      wa.mockResolvedValue({} as any);
      expect(await app.get(InvoicesService).runReminders(now)).toBe(1);
      expect((await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).remindersSent).toBe(1);
      expect(notify).toHaveBeenCalledTimes(1);
    } finally {
      wa.mockRestore();
      mail.mockRestore();
      notify.mockRestore();
    }
  });

  it('blocks automatic retries after uncertain delivery, scopes history and requires an audited review', async () => {
    // Keep this attempt isolated from prior test invoices becoming due at the future retry time.
    await db.clientInvoice.updateMany({ where: { organizationId: orgId }, data: { dueDate: null } });
    const inv = await invoice();
    const now = new Date();
    await db.clientInvoice.update({
      where: { id: inv.id },
      data: { dueDate: new Date(now.getTime() - 86400000), clientPhone: null, clientEmail: `uncertain.${uid}@e2e.test` },
    });
    const mail = jest.spyOn(app.get(MailService), 'sendTemplateOutcome').mockResolvedValue('UNCERTAIN');
    try {
      expect(await app.get(InvoicesService).runReminders(now)).toBe(0);
      const history = (
        await http()
          .get(invoicePath(inv.id) + '/reminders')
          .set(auth())
          .expect(200)
      ).body;
      expect(history.items).toHaveLength(1);
      const attempt = history.items[0];
      expect(attempt).toMatchObject({ outcome: 'UNCERTAIN', reviewable: true });
      await http()
        .get(invoicePath(inv.id) + '/reminders')
        .set(auth('foreign'))
        .expect(404);
      await http()
        .get(invoicePath(inv.id) + '/reminders')
        .set(auth('peer'))
        .expect(404);
      expect(await app.get(InvoicesService).runReminders(new Date(now.getTime() + 5 * 86400000))).toBe(0);
      expect(mail.mock.calls.filter((call) => call[1] === `uncertain.${uid}@e2e.test`)).toHaveLength(1);
      const path = invoicePath(inv.id) + '/reminders/' + attempt.id + '/review';
      const body = { outcome: 'CONFIRMED_NOT_SENT', reason: 'Provider console confirms no delivery' };
      await http().post(path).set(auth('agent')).send(body).expect(403);
      await http().post(path).set(auth('viewer')).send(body).expect(403);
      await http().post(path).set(auth('foreign')).send(body).expect(404);
      await Promise.all([http().post(path).set(auth()).send(body).expect(201), http().post(path).set(auth('editor')).send(body).expect(201)]);
      expect(await db.auditLog.count({ where: { entityId: inv.id, action: 'invoice.reminder.review' } })).toBe(1);
      expect(await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({ remindersSent: 0, lastReminderAt: null });
      mail.mockResolvedValue('ACCEPTED');
      expect(await app.get(InvoicesService).runReminders(now)).toBe(1);
      await http().post(path).set(auth()).send({ outcome: 'CONFIRMED_SENT', reason: 'Conflicting later review' }).expect(409);
    } finally {
      mail.mockRestore();
    }
  });

  it('treats unknown WhatsApp errors after potential acceptance as uncertain instead of retrying', async () => {
    const inv = await invoice();
    const now = new Date();
    await db.clientInvoice.update({ where: { id: inv.id }, data: { dueDate: new Date(now.getTime() - 86400000), clientEmail: null } });
    const wa = jest.spyOn(app.get(WhatsAppService), 'send').mockRejectedValue(new Error('Local message persistence failed after provider response'));
    const mail = jest.spyOn(app.get(MailService), 'sendTemplateOutcome').mockResolvedValue('REJECTED');
    try {
      await app.get(InvoicesService).runReminders(now);
      expect(
        (
          await http()
            .get(invoicePath(inv.id) + '/reminders')
            .set(auth())
            .expect(200)
        ).body.items[0],
      ).toMatchObject({ outcome: 'UNCERTAIN', reviewable: true });
      const calls = wa.mock.calls.filter((call) => call[3]?.leadId === leadId).length;
      await app.get(InvoicesService).runReminders(new Date(now.getTime() + 5 * 86400000));
      expect(wa.mock.calls.filter((call) => call[3]?.leadId === leadId)).toHaveLength(calls);
      expect(await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({ remindersSent: 0 });
    } finally {
      wa.mockRestore();
      mail.mockRestore();
    }
  });

  it('recovers an interrupted claimed delivery only by review without making an external send', async () => {
    const inv = await invoice();
    const at = new Date(Date.now() - 11 * 60000);
    await db.clientInvoice.update({ where: { id: inv.id }, data: { lastReminderAt: at } });
    const attempt = await db.job.create({
      data: {
        type: 'invoice.reminder-attempt',
        status: 'RUNNING',
        attempts: 1,
        maxAttempts: 1,
        lockedAt: at,
        createdAt: at,
        payload: {
          invoiceId: inv.id,
          orgId,
          outcome: 'IN_FLIGHT',
          claimedAt: at.toISOString(),
          previousCount: 0,
          previousReminderAt: null,
          outstandingAmount: inv.total,
        },
      },
    });
    const path = invoicePath(inv.id) + '/reminders/' + attempt.id + '/review';
    const body = { outcome: 'CONFIRMED_SENT', reason: 'Provider message acceptance checked' };
    await Promise.all([http().post(path).set(auth()).send(body).expect(201), http().post(path).set(auth()).send(body).expect(201)]);
    expect((await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).remindersSent).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: inv.id, action: 'invoice.reminder.review' } })).toBe(1);
    expect(
      (
        await http()
          .get(invoicePath(inv.id) + '/reminders')
          .set(auth())
          .expect(200)
      ).body.items[0],
    ).toMatchObject({ outcome: 'CONFIRMED_SENT', reviewable: false });
  });

  it('requires reviewer edit permission and rejects cancelled-deal invoice creation', async () => {
    const inv = await invoice();
    const payment = await claim(inv.id, 100);
    await http()
      .post(paymentPath(inv.id, payment.id) + '/verify')
      .set(auth('viewer'))
      .send({})
      .expect(403);
    await http()
      .post(paymentPath(inv.id, payment.id) + '/verify')
      .set(auth('foreign'))
      .send({})
      .expect(404);
    const d = await deal();
    await db.deal.update({ where: { id: d.id }, data: { status: 'CANCELLED' } });
    await http()
      .post('/api/broker/invoices')
      .set(auth())
      .send({ dealId: d.id, clientName: 'Should reject', items: [{ description: 'Brokerage', amount: 100 }] })
      .expect(409);
  });
  it('rejects stale metadata editors after a verified receipt and preserves legacy clients', async () => {
    const inv = await invoice();
    const revision = (await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).updatedAt.toISOString();
    const payment = await claim(inv.id, 100);
    await http()
      .post(paymentPath(inv.id, payment.id) + '/verify')
      .set(auth())
      .send({})
      .expect(201);
    await http().patch(invoicePath(inv.id)).set(auth()).send({ expectedUpdatedAt: revision, notes: 'Stale form' }).expect(409);
    expect(await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({ paidAmount: 100, notes: null });
    await http().patch(invoicePath(inv.id)).set(auth()).send({ notes: 'Legacy metadata edit' }).expect(200);
  });

  it('serves locale-aware public PDFs from the actual partially verified invoice and rejects invalid locale input', async () => {
    const inv = await invoice();
    const payment = await claim(inv.id, 590);
    await http()
      .post(paymentPath(inv.id, payment.id) + '/verify')
      .set(auth())
      .send({})
      .expect(201);
    const url = '/api/public/invoices/' + inv.link.split('/pay/')[1] + '/pdf';
    for (const language of LANGUAGE_CODES) {
      const result = await http()
        .get(url + '?lang=' + language)
        .expect(200)
        .expect('Content-Type', /application\/pdf/);
      expect(result.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(result.body.length).toBeGreaterThan(10000);
    }
    await http().get(url).expect(200);
    await http()
      .get(url + '?lang=invalid')
      .expect(400);
    await http()
      .get(url + '?lang=hi&lang=ur')
      .expect(400);
    expect(await db.clientInvoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({ paidAmount: 590, total: 1180, status: 'SENT' });
  }, 60000);

  it('keeps an explicitly cleared new-editor contact empty while legacy lead defaults remain compatible', async () => {
    await db.lead.update({ where: { id: leadId }, data: { email: 'existing-contact@e2e.test' } });
    const fields = {
      leadId,
      clientName: 'Reviewed invoice recipient',
      clientPhone: null,
      clientEmail: null,
      items: [{ description: 'Reviewed brokerage', amount: 100 }],
    };
    const explicit = await http()
      .post('/api/broker/invoices')
      .set(auth())
      .send({ ...fields, useLeadContactDefaults: false })
      .expect(201);
    expect(explicit.body).toMatchObject({ clientPhone: null, clientEmail: null });
    const legacy = await http().post('/api/broker/invoices').set(auth()).send(fields).expect(201);
    expect(legacy.body.clientPhone).toBeTruthy();
    expect(legacy.body.clientEmail).toBe('existing-contact@e2e.test');
  });
});
