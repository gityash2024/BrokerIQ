import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { defaultModulePolicies } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { ModulesService } from '../src/core/features/modules.service';
import { MailService } from '../src/core/mail/mail.service';
import { WhatsAppService } from '../src/modules/whatsapp/whatsapp.service';

(process.env.RUN_DEALS_LOAD === 'true' ? describe : describe.skip)('100 scoped Deals & Invoices sessions (isolated PostgreSQL)', () => {
  let app: INestApplication, db: PrismaService, orgId: string, adminToken: string;
  const uid = randomUUID(),
    actors: { token: string; userId: string; dealId: string; invoiceId: string; clientIp: string; restricted: boolean; ownerPhone: string }[] = [];
  const samples: number[] = [];
  let requests = 0;
  let stage = 'setup';
  let activeHttp = 0,
    peakActiveHttp = 0;
  const failures: { stage: string; message: string }[] = [];
  const http = () => request(app.getHttpServer());
  const headers = (actor: (typeof actors)[number]) => ({ Authorization: 'Bearer ' + actor.token, 'X-Forwarded-For': actor.clientIp });
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({
        sendTemplate: async () => {
          throw Error('No provider sends allowed');
        },
        trySendTemplate: async () => false,
        sendTemplateOutcome: async () => 'REJECTED',
      })
      .overrideProvider(WhatsAppService)
      .useValue({
        send: async () => {
          throw Error('No provider sends allowed');
        },
      })
      .compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    jest
      .spyOn(app.get(ModulesService), 'all')
      .mockResolvedValue({ ...defaultModulePolicies(), deals: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] } });
    orgId = (await db.organization.create({ data: { name: 'Isolated financial load fixture', slug: 'deals-load-' + uid } })).id;
    const admin = await db.user.create({
      data: { name: 'Load reviewer', email: `reviewer.${uid}@load.e2e.test`, role: 'BROKER_ADMIN', organizationId: orgId },
      include: { organization: true },
    });
    adminToken = (await app.get(AuthService).issue(admin)).accessToken;
    for (let index = 0; index < 100; index++) {
      const user = await db.user.create({
        data: { name: `Financial session ${index}`, email: `${index}.${uid}@load.e2e.test`, role: 'BROKER_AGENT', organizationId: orgId },
        include: { organization: true },
      });
      const lead = await db.lead.create({
        data: { organizationId: orgId, assignedToId: user.id, name: `Load client ${index}`, phone: `+9199${String(index).padStart(8, '0')}` },
      });
      const restricted = index % 2 === 0,
        ownerPhone = `+9197${String(index).padStart(8, '0')}`;
      const property = await db.inventoryItem.create({
        data: {
          organizationId: orgId,
          assignedToId: user.id,
          createdById: admin.id,
          sector: '46',
          houseNo: 'PRIVATE-' + index,
          ownerPhone,
          status: 'ACTIVE',
          availability: 'AVAILABLE',
        },
      });
      if (restricted)
        await db.inventoryDetailAccess.create({
          data: { inventoryId: property.id, agentId: user.id, status: 'APPROVED', accessMode: 'HALF', editAllowed: true },
        });
      const deal = await db.deal.create({
        data: {
          organizationId: orgId,
          leadId: lead.id,
          agentId: user.id,
          inventoryId: property.id,
          privacyInventoryIds: [property.id],
          title: 'Load agreement owner ' + ownerPhone,
          notes: 'Private property unit PRIVATE-' + index,
          dealValue: 25000,
          commissionAmount: 1000,
        },
      });
      const invoice = await db.clientInvoice.create({
        data: {
          organizationId: orgId,
          leadId: lead.id,
          dealId: deal.id,
          createdById: user.id,
          number: 'LOAD-' + index,
          clientName: lead.name!,
          publicToken: randomUUID(),
          subtotal: 1000,
          total: 1180,
          gstPct: 18,
          items: [{ description: 'Brokerage', amount: 1000 }],
        },
      });
      actors.push({
        token: (await app.get(AuthService).issue(user)).accessToken,
        userId: user.id,
        dealId: deal.id,
        invoiceId: invoice.id,
        restricted,
        ownerPhone,
        clientIp: `198.51.100.${index + 1}`,
      });
    }
  }, 120000);
  afterAll(async () => {
    if (failures.length) console.error('Financial load failure evidence', JSON.stringify({ stage, requests, failures }));
    jest.restoreAllMocks();
    await app?.close();
  });
  async function measured<T>(run: () => Promise<T>) {
    const start = performance.now();
    activeHttp++;
    peakActiveHttp = Math.max(peakActiveHttp, activeHttp);
    try {
      return await run();
    } catch (error) {
      failures.push({ stage, message: (error as Error).message });
      throw error;
    } finally {
      activeHttp--;
      samples.push(performance.now() - start);
      requests++;
    }
  }
  async function concurrent<T>(tasks: Promise<T>[]): Promise<T[]> {
    const settled = await Promise.allSettled(tasks);
    const failed = settled.find((result) => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
    return settled.map((result) => (result as PromiseFulfilledResult<T>).value);
  }
  it('preserves scope and receipt totals under concurrent list/detail/report/verify/replay load', async () => {
    const start = performance.now();
    for (let round = 0; round < 6; round++) {
      stage = `read-round-${round + 1}`;
      await concurrent(
        actors.map(async (actor) => {
          const deals = await measured(() => http().get('/api/deals').set(headers(actor)).expect(200));
          expect(deals.body).toHaveLength(1);
          expect(deals.body[0].id).toBe(actor.dealId);
          if (actor.restricted) {
            expect(deals.body[0]).toMatchObject({ privacyRestricted: true, notes: null, maskedFields: ['title', 'notes'] });
            expect(JSON.stringify(deals.body)).not.toContain(actor.ownerPhone);
          } else expect(deals.body[0].title).toContain(actor.ownerPhone);
          const invoice = await measured(() =>
            http()
              .get('/api/broker/invoices/' + actor.invoiceId)
              .set(headers(actor))
              .expect(200),
          );
          expect(invoice.body.createdById).toBe(actor.userId);
          const list = await measured(() => http().get('/api/broker/invoices?paginated=true').set(headers(actor)).expect(200));
          expect(list.body.total).toBe(1);
          if (actor.restricted)
            for (const record of [invoice.body, list.body.items[0]]) {
              expect(record).toMatchObject({ privacyRestricted: true, clientName: 'Client', clientPhone: null, clientEmail: null, notes: null });
              expect(record.link).toBeUndefined();
              expect(record.publicToken).toBeUndefined();
            }
          else expect(invoice.body.link).toContain('/pay/');
        }),
      );
    }
    stage = 'payment-reports';
    const payments = await concurrent(
      actors.map((actor) =>
        measured(() =>
          http()
            .post(`/api/broker/invoices/${actor.invoiceId}/payments`)
            .set(headers(actor))
            .send({ amount: 590, mode: 'UPI', reference: 'LOAD-' + uid, idempotencyKey: randomUUID() })
            .expect(201),
        ),
      ),
    );
    stage = 'payment-verifications';
    await concurrent(
      actors.map(async (actor, index) => {
        const path = `/api/broker/invoices/${actor.invoiceId}/payments/${payments[index].body.id}/verify`;
        const reviewHeaders = { Authorization: 'Bearer ' + adminToken, 'X-Forwarded-For': '203.0.113.1' };
        //100 real concurrent sessions; each session retries only after its response.
        //The separate integrity suite covers simultaneous same-receipt verification races.
        await measured(() => http().post(path).set(reviewHeaders).send({ reason: 'Load-test reconciliation' }).expect(201));
        await measured(() => http().post(path).set(reviewHeaders).send({ reason: 'Load-test reconciliation' }).expect(201));
        const inv = await db.clientInvoice.findUniqueOrThrow({ where: { id: actor.invoiceId } });
        expect(inv.paidAmount).toBe(590);
        expect((await db.deal.findUniqueOrThrow({ where: { id: actor.dealId } })).commissionReceived).toBe(500);
      }),
    );
    expect(await db.auditLog.count({ where: { organizationId: orgId, action: 'invoice.payment.verified' } })).toBe(100);
    const sorted = samples.slice().sort((a, b) => a - b),
      p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
    const evidence = {
      environment: 'ISOLATED_LOOPBACK_POSTGRESQL',
      concurrentSessions: 100,
      peakActiveHttp,
      halfAccessSessions: 50,
      fullAccessSessions: 50,
      privateTextLeaks: 0,
      verificationReplay: 'sequential within each of 100 concurrent sessions; same-receipt races covered separately',
      requests,
      p95Ms: p95,
      maxMs: sorted.at(-1),
      elapsedSeconds: (performance.now() - start) / 1000,
      verifiedPayments: 100,
      duplicateVerificationWrites: 0,
      failures,
      providerSends: false,
      physicalDevice: false,
      capturedAt: new Date().toISOString(),
    };
    if (process.env.DEALS_LOAD_METRICS_PATH) writeFileSync(process.env.DEALS_LOAD_METRICS_PATH, JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
    expect(p95).toBeLessThan(2500);
  }, 120000);
});
