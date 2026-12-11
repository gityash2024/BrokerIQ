import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/core/settings/settings.service';

jest.setTimeout(90000);
const uniq = `${process.env.E2E_UNIQ}-reports`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('Reports source totals and downloadable access (e2e)', () => {
  let app: INestApplication;
  let db: PrismaService;
  let http: ReturnType<typeof request>;
  let token: string;
  let orgId: string;
  let userId: string;
  let otherToken: string;
  let otherOrgId: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    http = request(app.getHttpServer());
    await app.get(SettingsService).updateAppConfig({ auth: { allowBrokerSignup: true } } as any);
    const register = async (suffix: string) => {
      const r = await http
        .post('/api/auth/register')
        .send({
          name: `Report ${suffix}`,
          email: `${suffix}.${uniq}@e2e.test`,
          password: 'Passw0rd!',
          accountType: 'BROKER',
          firmName: `Report ${suffix} ${uniq}`,
        })
        .expect(201);
      return { token: r.body.accessToken, orgId: r.body.user.organizationId as string, userId: r.body.user.id as string };
    };
    ({ token, orgId, userId } = await register('owner'));
    const other = await register('other');
    otherToken = other.token;
    otherOrgId = other.orgId;
    const invoice = (
      number: string,
      organizationId: string,
      createdAt: string,
      status: 'SENT' | 'PAID' | 'CANCELLED' | 'DRAFT',
      total: number,
      paidAmount: number,
      extra: object = {},
    ) =>
      db.clientInvoice.create({
        data: {
          organizationId,
          number,
          publicToken: `${uniq}-${number}-${organizationId}`,
          clientName: 'Accounting client',
          items: [{ description: 'Brokerage', amount: total / 1.18 }],
          subtotal: total / 1.18,
          gstPct: 18,
          total,
          paidAmount,
          status,
          createdAt: new Date(createdAt),
          ...extra,
        },
      });
    const partial = await invoice('PARTIAL', orgId, '2026-12-01T18:29:59.999Z', 'SENT', 1180, 250.5, { clientName: ' \t=SUM(1)', paidAt: null });
    await db.clientInvoicePayment.createMany({
      data: [
        {
          invoiceId: partial.id,
          amount: 250.5,
          mode: 'UPI',
          status: 'VERIFIED',
          idempotencyKey: `${uniq}-verified`,
          createdById: userId,
          verifiedById: userId,
          verifiedAt: new Date('2026-12-02T05:00:00Z'),
        },
        { invoiceId: partial.id, amount: 929.5, mode: 'UPI', status: 'PENDING', idempotencyKey: `${uniq}-pending`, createdById: userId },
      ],
    });
    await invoice('PAID', orgId, '2026-11-30T18:30:00.000Z', 'PAID', 590, 590, { paidAt: new Date('2026-12-02T05:00:00Z') });
    await invoice('CANCELLED', orgId, '2026-12-01T10:00:00Z', 'CANCELLED', 999, 0);
    await invoice('DRAFT', orgId, '2026-12-01T10:00:00Z', 'DRAFT', 999, 0);
    await invoice('BEFORE', orgId, '2026-11-30T18:29:59.999Z', 'SENT', 999, 0);
    await invoice('AFTER', orgId, '2026-12-01T18:30:00.000Z', 'SENT', 999, 0);
    await invoice('FOREIGN', otherOrgId, '2026-12-01T10:00:00Z', 'SENT', 999, 0);
  });
  afterAll(async () => {
    await app?.close();
  });

  it('matches current verified invoice balances for the inclusive IST issue-date cohort, excluding pending claims and other firms', async () => {
    const r = await http.get('/api/broker/reports?from=2026-12-01&to=2026-12-01').set(auth(token)).expect(200);
    expect(r.body.totals).toMatchObject({ invoiced: 1770, invoicesPaid: 590, invoiceReceived: 840.5, invoiceOutstanding: 929.5, gst: 270 });
    expect(r.body.months).toHaveLength(1);
    expect(r.body.months[0]).toMatchObject({ month: '2026-12', invoiced: 1770, invoiceReceived: 840.5, invoiceOutstanding: 929.5 });
    expect(r.body.basis).toMatchObject({ invoices: 'createdAt', balances: 'currentVerified', timezone: 'Asia/Kolkata' });
    const foreign = await http.get('/api/broker/reports?from=2026-12-01&to=2026-12-01').set(auth(otherToken)).expect(200);
    expect(foreign.body.totals.invoiced).toBe(999);
  });

  it('exports the same invoice amounts, preserves old fields, and neutralizes formula text', async () => {
    const r = await http.get('/api/broker/reports/export.csv?type=invoices&from=2026-12-01&to=2026-12-01').set(auth(token)).expect(200);
    expect(r.text).toContain('Verified received,Outstanding');
    expect(r.text).toContain("' \t=SUM(1)");
    expect(r.text).toContain('250.5,929.5');
    expect(r.text).not.toContain('FOREIGN');
    expect(r.text).not.toContain('CANCELLED');
    expect(r.text).not.toContain('BEFORE');
    expect(r.headers['cache-control']).toBe('private, no-store');
  });

  it.each(['bad', '2026-02-29', '2026-04-31', '2026-00-01', '2026-12-01T00:00:00Z'])(
    'returns 400 for an invalid calendar filter %s on both summary and link creation',
    async (from) => {
      await http
        .get(`/api/broker/reports?from=${encodeURIComponent(from)}&to=2026-12-31`)
        .set(auth(token))
        .expect(400);
      await http.post('/api/broker/reports/download-link').set(auth(token)).send({ format: 'csv', type: 'gst', from, to: '2026-12-31' }).expect(400);
    },
  );

  it('invalidates a previously issued link when its issuer is suspended', async () => {
    const r = await http
      .post('/api/broker/reports/download-link')
      .set(auth(token))
      .send({ format: 'csv', type: 'invoices', from: '2026-12-01', to: '2026-12-01' })
      .expect(201);
    const path = r.body.url.slice(r.body.url.indexOf('/api/'));
    await http.get(path).expect(200);
    await db.user.update({ where: { id: userId }, data: { status: 'SUSPENDED' } });
    try {
      await http.get(path).expect(404);
    } finally {
      await db.user.update({ where: { id: userId }, data: { status: 'ACTIVE' } });
    }
  });

  it('rechecks the issuer’s current export grants when opening a link, keeping report-view access separate', async () => {
    const r = await http
      .post('/api/broker/reports/download-link')
      .set(auth(token))
      .send({ format: 'csv', type: 'gst', from: '2026-12-01', to: '2026-12-01' })
      .expect(201);
    const path = r.body.url.slice(r.body.url.indexOf('/api/'));
    await db.user.update({ where: { id: userId }, data: { delegatedPermissions: ['$role-permissions', 'reports:view'] } });
    try {
      await http.get('/api/broker/reports?from=2026-12-01&to=2026-12-01').set(auth(token)).expect(200);
      await http.get(path).expect(403);
      await http.get('/api/broker/reports/export.csv?type=gst&from=2026-12-01&to=2026-12-01').set(auth(token)).expect(403);
    } finally {
      await db.user.update({ where: { id: userId }, data: { delegatedPermissions: [] } });
    }
  });
});
