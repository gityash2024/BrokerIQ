import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { defaultModulePolicies } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/core/settings/settings.service';
import { ModulesService } from '../src/core/features/modules.service';
import { invoicePdfCopy } from '../src/modules/invoices/invoice-pdf';
import { verifySignedId } from '../src/common/utils';

const binary = (res: any, done: (error: Error | null, data: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

/** Run explicitly with BROKER_FIRST=true against an isolated test database. */
(process.env.BROKER_FIRST === 'true' ? describe : describe.skip)('Signed reports in the launch authorization stack', () => {
  let app: INestApplication, db: PrismaService, http: ReturnType<typeof request>, policy: ModulesService;
  let token: string, userId: string, orgId: string;
  const headers = () => ({ Authorization: `Bearer ${token}` });
  const uniq = `${process.env.E2E_UNIQ}-report-launch`;
  const actor = () => ({ id: userId, role: 'BROKER_ADMIN' as const, orgId, email: `broker.${uniq}@e2e.test` });
  const reportPolicy = { state: 'ACTIVE', roles: ['BROKER_ADMIN'] };

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    http = request(app.getHttpServer());
    policy = app.get(ModulesService);
    await db.systemSetting.upsert({
      where: { key: 'platform.modules' },
      create: { key: 'platform.modules', value: { ...defaultModulePolicies(), reports: reportPolicy, broker_reports: reportPolicy } },
      update: { value: { ...defaultModulePolicies(), reports: reportPolicy, broker_reports: reportPolicy } },
    });
    await app.get(SettingsService).updateAppConfig({ auth: { allowBrokerSignup: true } } as any);
    const registration = await http
      .post('/api/auth/register')
      .send({ name: 'Launch Report Broker', email: `broker.${uniq}@e2e.test`, password: 'Passw0rd!', accountType: 'BROKER', firmName: `Report launch ${uniq}` })
      .expect(201);
    token = registration.body.accessToken;
    userId = registration.body.user.id;
    orgId = registration.body.user.organizationId;
    await db.clientInvoice.create({
      data: {
        organizationId: orgId,
        number: 'RPT-813',
        publicToken: `${uniq}-invoice`,
        clientName: 'अशोक / علی',
        items: [{ description: 'Brokerage', amount: 1000 }],
        subtotal: 1000,
        total: 1180,
        gstPct: 18,
        paidAmount: 250.5,
        status: 'SENT',
        createdAt: new Date('2026-12-01T12:00:00Z'),
      },
    });
  });
  afterAll(async () => {
    await app?.close();
  });
  const link = async (lang = 'en') => {
    const r = await http
      .post('/api/broker/reports/download-link')
      .set(headers())
      .send({ format: 'csv', type: 'invoices', from: '2026-12-01', to: '2026-12-01', lang })
      .expect(201);
    return r.body.url.slice(r.body.url.indexOf('/api/')) as string;
  };

  it('lets an anonymous browser use the signed link, keeping requested language and numeric data', async () => {
    const path = await link('hi');
    const r = await http.get(path).expect(200);
    expect(r.text).toContain(invoicePdfCopy('hi')('Invoice no'));
    expect(r.text).toContain('RPT-813');
    expect(r.text).toContain('250.5,929.5');
    expect(r.headers['cache-control']).toBe('private, no-store');
    const signatureAt = path.lastIndexOf('.') + 1;
    const tampered = `${path.slice(0, signatureAt)}${path[signatureAt] === 'A' ? 'B' : 'A'}${path.slice(signatureAt + 1)}`;
    expect(verifySignedId('report-download', tampered.split('/').at(-1)!)).toBeNull();
    await http.get(tampered).expect(404);
  });
  it('blocks the signed URL when Reports is disabled and restores it only on authorized reactivation', async () => {
    const path = await link();
    await policy.save('reports', { state: 'HIDDEN', roles: ['BROKER_ADMIN'] }, actor());
    try {
      await http.get(path).expect(403);
    } finally {
      await policy.save('reports', reportPolicy, actor());
    }
    await http.get(path).expect(200);
  });
  it('checks the current issuer deletion timestamp even if its legacy status still says ACTIVE', async () => {
    const path = await link();
    await db.user.update({ where: { id: userId }, data: { deletedAt: new Date() } });
    try {
      await http.get(path).expect(404);
    } finally {
      await db.user.update({ where: { id: userId }, data: { deletedAt: null } });
    }
  });
  it('rejects unsupported locale input instead of silently changing export language', async () => {
    await http.get('/api/broker/reports/export.csv?type=invoices&lang=ja').set(headers()).expect(400);
    await http.get('/api/broker/reports/export.pdf?lang=ja').set(headers()).expect(400);
    await http.post('/api/broker/reports/download-link').set(headers()).send({ format: 'pdf', lang: 'ja' }).expect(400);
  });
  it('serves the localized PDF through both authenticated and signed browser routes', async () => {
    const direct = await http.get('/api/broker/reports/export.pdf?from=2026-12-01&to=2026-12-01&lang=hi').set(headers()).buffer(true).parse(binary).expect(200);
    expect((direct.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const issued = await http
      .post('/api/broker/reports/download-link')
      .set(headers())
      .send({ format: 'pdf', from: '2026-12-01', to: '2026-12-01', lang: 'ur' })
      .expect(201);
    const signed = await http
      .get(issued.body.url.slice(issued.body.url.indexOf('/api/')))
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect((signed.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect(signed.headers['content-disposition']).toBe('attachment; filename="business-report.pdf"');
  });

  it('exports CRM, inventory and recorded rent as CSV and PDF through the same signed scope', async () => {
    const from = '2026-12-01';
    const to = '2026-12-31';
    const at = new Date('2026-12-13T08:00:00Z');
    const tenancy = await db.tenancy.create({
      data: {
        organizationId: orgId,
        tenantName: 'Scoped rental customer',
        rent: 18000,
        startDate: at,
        endDate: new Date('2027-11-30T00:00:00Z'),
        remindersSent: [],
        rentReminders: [],
      },
    });
    await db.rentPayment.create({
      data: {
        tenancyId: tenancy.id,
        organizationId: orgId,
        month: '2026-12',
        amount: 16789.35,
        paidOn: at,
        receiptNo: 'RENT-100',
        token: orgId + '-export-test',
      },
    });
    await db.lead.create({
      data: { organizationId: orgId, name: 'Scoped pipeline lead', phone: '9812344321', source: 'MANUAL', stage: 'INTERESTED', createdAt: at },
    });
    await db.inventoryItem.create({
      data: { organizationId: orgId, purpose: 'RENT', availability: 'AVAILABLE', verificationStatus: 'NEEDS_REVIEW', createdAt: at },
    });
    const types = ['leads', 'inventory', 'rentals'] as const;
    for (const type of types) {
      const csv = await http.get('/api/broker/reports/export.csv').query({ type, from, to, lang: 'hi' }).set(headers()).expect(200);
      expect(csv.headers['content-disposition']).toContain(type + '_2026-12-01_to_2026-12-31.csv');
      expect(csv.headers['cache-control']).toContain('no-store');
      expect(csv.text).toContain(type === 'rentals' ? '16789.35' : type === 'inventory' ? 'AVAILABLE' : 'INTERESTED');
      const link = await http.post('/api/broker/reports/download-link').set(headers()).send({ format: 'pdf', type, from, to, lang: 'hi' }).expect(201);
      const pdf = await http.get(new URL(link.body.url).pathname).buffer(true).parse(binary).expect(200);
      expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
      expect(pdf.headers['content-disposition']).toContain(type + '.pdf');
    }
  });
});
