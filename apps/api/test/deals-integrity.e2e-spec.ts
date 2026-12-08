import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Role } from '@prisma/client';
import request from 'supertest';
import { defaultModulePolicies } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { ModulesService } from '../src/core/features/modules.service';
import { delegatedEndpoint } from '../src/common/guards/delegated-access';
import { EventsService } from '../src/core/events/events.service';
import { OwnersService } from '../src/modules/owners/owners.service';

describe('Deals listing isolation and cancellation integrity (real PostgreSQL)', () => {
  let app: INestApplication, db: PrismaService, orgId: string, foreignOrgId: string, leadId: string;
  let ownListing: string, deletedListing: string, foreignListing: string;
  let localityId: string;
  let scenarioIndex = 0;
  const uid = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const actors: Record<string, { id: string; token: string }> = {};
  const http = () => request(app.getHttpServer());
  const auth = (label = 'admin') => ({ Authorization: 'Bearer ' + actors[label].token });
  const payload = (extra = {}) => ({ leadId, title: 'Deal integrity ' + uid, dealValue: 25000, commissionAmount: 1000, ...extra });
  const seedDeal = async (extra: Record<string, unknown> = {}) =>
    db.deal.create({ data: { organizationId: orgId, leadId, agentId: actors.agent.id, title: 'Preserved deal ' + uid, dealValue: 25000, ...extra } });
  const scenario = async () => {
    const index = ++scenarioIndex;
    const followUpAt = new Date(Date.now() + 86400000);
    const lead = await db.lead.create({
      data: {
        organizationId: orgId,
        name: 'Lifecycle client ' + index,
        phone: '+91912000' + String(index).padStart(4, '0'),
        assignedToId: actors.agent.id,
        lostReason: 'Prior reason',
        nextFollowUpAt: followUpAt,
      },
    });
    const listing = await db.listing.create({
      data: {
        slug: `lifecycle-${uid}-${index}`,
        title: 'Lifecycle property',
        organizationId: orgId,
        localityId,
        postedById: actors.admin.id,
        purpose: 'RENT',
        category: 'RESIDENTIAL',
        propertyType: 'APARTMENT',
        price: 25000,
        postedByType: 'BROKER',
      },
    });
    const followUp = await db.followUp.create({
      data: { organizationId: orgId, leadId: lead.id, type: 'CALL', dueAt: followUpAt, assignedToId: actors.agent.id },
    });
    return { lead, listing, followUp };
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    // Enable only this app instance's module fixture, without changing shared test settings.
    jest.spyOn(app.get(ModulesService), 'all').mockResolvedValue({
      ...defaultModulePolicies(),
      deals: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] },
      owners: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] },
    });
    orgId = (await db.organization.create({ data: { name: 'Deal integrity fixture', slug: 'deal-integrity-' + uid } })).id;
    foreignOrgId = (await db.organization.create({ data: { name: 'Foreign deal fixture', slug: 'foreign-deal-integrity-' + uid } })).id;
    for (const [label, role, organizationId, delegatedPermissions] of [
      ['admin', 'BROKER_ADMIN', orgId, []],
      ['agent', 'BROKER_AGENT', orgId, []],
      ['peer', 'BROKER_AGENT', orgId, []],
      ['foreign', 'BROKER_ADMIN', foreignOrgId, []],
      ['editor', 'SUB_BROKER_ADMIN', orgId, ['deals:view', 'deals:edit']],
      ['canceller', 'SUB_BROKER_ADMIN', orgId, ['deals:view', 'deals:delete']],
      ['manager', 'SUB_BROKER_ADMIN', orgId, ['deals:view', 'deals:edit', 'deals:delete']],
    ] as [string, Role, string, string[]][]) {
      const actor = await db.user.create({
        data: { name: label, role, organizationId, delegatedPermissions, email: `${label}.deals.${uid}@e2e.test` },
        include: { organization: true },
      });
      actors[label] = { id: actor.id, token: (await app.get(AuthService).issue(actor)).accessToken };
    }
    leadId = (await db.lead.create({ data: { organizationId: orgId, name: 'Scoped deal client', phone: '+919123456789', assignedToId: actors.agent.id } })).id;
    const locality = await db.locality.create({ data: { name: 'Isolated deal locality', slug: 'deal-locality-' + uid, latitude: 28.4, longitude: 77.1 } });
    localityId = locality.id;
    const listing = async (label: string, organizationId: string, deletedAt?: Date) =>
      db.listing.create({
        data: {
          slug: `deal-${label}-${uid}`,
          title: label,
          organizationId,
          localityId: locality.id,
          postedById: actors[organizationId === orgId ? 'admin' : 'foreign'].id,
          purpose: 'RENT',
          category: 'RESIDENTIAL',
          propertyType: 'APARTMENT',
          price: 25000,
          postedByType: 'BROKER',
          deletedAt,
        },
      });
    ownListing = (await listing('own', orgId)).id;
    deletedListing = (await listing('deleted', orgId, new Date())).id;
    foreignListing = (await listing('foreign', foreignOrgId)).id;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });

  it('rejects foreign, deleted and missing listings before any deal, stage or audit write', async () => {
    const before = await db.deal.count({ where: { organizationId: orgId } });
    for (const listingId of [foreignListing, deletedListing, 'missing-' + uid]) {
      await http()
        .post('/api/deals')
        .set(auth())
        .send(payload({ listingId, closedAt: new Date().toISOString() }))
        .expect(404);
    }
    expect(await db.deal.count({ where: { organizationId: orgId } })).toBe(before);
    expect((await db.lead.findUniqueOrThrow({ where: { id: leadId } })).stage).toBe('NEW');
    expect(await db.auditLog.count({ where: { organizationId: orgId, action: 'deal.create' } })).toBe(0);
    const result = await http()
      .post('/api/deals')
      .set(auth('agent'))
      .send(payload({ listingId: ownListing }))
      .expect(201);
    expect(result.body).toMatchObject({ listingId: ownListing, agentId: actors.agent.id, status: 'OPEN', commissionAmount: 1000 });
    expect(await db.auditLog.count({ where: { entityId: result.body.id, action: 'deal.create', actorId: actors.agent.id } })).toBe(1);
    await http()
      .post('/api/deals')
      .set(auth('peer'))
      .send(payload({ listingId: ownListing }))
      .expect(404);
  });

  it('applies identical cancellation guards to PATCH and DELETE for closed deals and linked history', async () => {
    const closed = await seedDeal({ status: 'CLOSED', closedAt: new Date() });
    const invoiced = await seedDeal();
    // Use the installed-client invoice columns: the guard must preserve legacy linked history too.
    await db.$executeRaw`INSERT INTO "ClientInvoice" (id, "organizationId", "dealId", number, "clientName", "publicToken", items, subtotal, total, "updatedAt")
      VALUES (${'guard-' + uid}, ${orgId}, ${invoiced.id}, ${'GUARD-' + uid}, 'History client', ${'history-' + uid},
      '[{"description":"Brokerage","amount":1000}]'::jsonb, 1000, 1000, NOW())`;
    const leased = await seedDeal();
    await db.tenancy.create({
      data: {
        organizationId: orgId,
        dealId: leased.id,
        tenantName: 'Linked tenant',
        rent: 25000,
        startDate: new Date(),
        endDate: new Date(Date.now() + 86400000),
      },
    });
    for (const deal of [closed, invoiced, leased]) {
      await http()
        .patch('/api/deals/' + deal.id)
        .set(auth())
        .send({ status: 'CANCELLED', notes: 'Must not replace history' })
        .expect(409);
      await http()
        .delete('/api/deals/' + deal.id)
        .set(auth())
        .expect(409);
      expect((await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).status).toBe(deal.status);
      expect(await db.auditLog.count({ where: { entityId: deal.id, action: 'deal.cancel' } })).toBe(0);
    }
  });

  it('requires delete permission on either route, and edit permission for additional PATCH fields', async () => {
    const d = await seedDeal();
    const path = '/api/deals/' + d.id;
    await http().patch(path).set(auth('editor')).send({ status: 'CANCELLED' }).expect(403);
    await http().delete(path).set(auth('editor')).expect(403);
    await http().patch(path).set(auth('canceller')).send({ status: 'CANCELLED', notes: 'Needs edit too' }).expect(403);
    const result = await http().patch(path).set(auth('canceller')).send({ status: 'CANCELLED' }).expect(200);
    expect(result.body).toMatchObject({ id: d.id, status: 'CANCELLED', notes: null });
    expect(result.body._count).toBeUndefined();
    expect(await db.auditLog.count({ where: { entityId: d.id, action: 'deal.cancel', actorRole: 'SUB_BROKER_ADMIN' } })).toBe(1);
    const editable = await seedDeal();
    const edited = await http()
      .patch('/api/deals/' + editable.id)
      .set(auth('manager'))
      .send({ status: 'CANCELLED', notes: 'Reviewed cancellation' })
      .expect(200);
    expect(edited.body.notes).toBe('Reviewed cancellation');
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: editable.id, action: 'deal.cancel' } });
    expect(audit.meta).toMatchObject({ previousStatus: 'OPEN', status: 'CANCELLED', updatedFields: ['notes'] });
  });

  it('scopes both routes, prevents foreign listing relinking, and commits one cancellation across concurrent retries', async () => {
    const d = await seedDeal();
    const path = '/api/deals/' + d.id;
    for (const label of ['peer', 'foreign']) {
      await http().patch(path).set(auth(label)).send({ status: 'CANCELLED' }).expect(404);
      await http().delete(path).set(auth(label)).expect(404);
    }
    await http().patch(path).set(auth()).send({ status: 'CANCELLED', listingId: foreignListing }).expect(404);
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('OPEN');
    await Promise.all([
      http().patch(path).set(auth('agent')).send({ status: 'CANCELLED' }).expect(200),
      http().delete(path).set(auth('agent')).expect(200),
      http().patch(path).set(auth()).send({ status: 'CANCELLED' }).expect(200),
    ]);
    expect(await db.auditLog.count({ where: { entityId: d.id, action: 'deal.cancel' } })).toBe(1);
    const retry = await http().patch(path).set(auth()).send({ status: 'CANCELLED', notes: 'Retry cannot alter the cancelled deal' }).expect(200);
    expect(retry.body.notes).toBeNull();
    expect((await http().delete(path).set(auth()).expect(200)).body).toEqual({ ok: true });
  });

  it('rolls back cancellation if its audit write fails', async () => {
    const d = await seedDeal();
    const trigger = 'deal_cancel_failure_' + uid;
    try {
      await db.$executeRawUnsafe(
        `CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."entityId" = '${d.id}' AND NEW.action = 'deal.cancel' THEN RAISE EXCEPTION 'Isolated cancellation audit failure'; END IF; RETURN NEW; END; $$`,
      );
      await db.$executeRawUnsafe(`CREATE TRIGGER "${trigger}" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`);
      await http()
        .patch('/api/deals/' + d.id)
        .set(auth())
        .send({ status: 'CANCELLED', notes: 'Must roll back too' })
        .expect(500);
      const saved = await db.deal.findUniqueOrThrow({ where: { id: d.id } });
      expect(saved).toMatchObject({ status: 'OPEN', notes: null });
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON "AuditLog"`);
      await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${trigger}"()`);
    }
  });

  it('maps financial proof/review routes to existing view/edit grants without an unavailable approve grant', () => {
    expect(delegatedEndpoint('/broker/invoices/:id/payments', 'GET')).toEqual({ module: 'deals', actions: ['view'] });
    expect(delegatedEndpoint('/broker/invoices/:id/payments/:paymentid/proof', 'GET')).toEqual({ module: 'deals', actions: ['view'] });
    for (const path of [
      '/broker/invoices/:id/payments',
      '/broker/invoices/:id/payment-proof-upload',
      ...['verify', 'reject', 'void'].map((a) => '/broker/invoices/:id/payments/:paymentid/' + a),
    ]) {
      expect(delegatedEndpoint(path, 'POST')).toEqual({ module: 'deals', actions: ['view', 'edit'] });
    }
  });

  it('validates status filters while preserving the legacy unfiltered response', async () => {
    await http().get('/api/deals?status=not-a-status').set(auth()).expect(400);
    await http().get('/api/deals?status=OPEN&status=CLOSED').set(auth()).expect(400);
    const empty = await http().get('/api/deals?status=').set(auth()).expect(200);
    expect(Array.isArray(empty.body)).toBe(true);
    const open = await http().get('/api/deals?status=OPEN').set(auth()).expect(200);
    expect(open.body.every((deal: { status: string }) => deal.status === 'OPEN')).toBe(true);
  });

  it('audits financial before/after values and optional reason without removing legacy received edits', async () => {
    const d = await seedDeal({ commissionReceived: 100, commissionAmount: 1000 });
    const path = '/api/deals/' + d.id;
    await http().patch(path).set(auth()).send({ commissionReceived: 500 }).expect(200);
    const legacy = await db.auditLog.findFirstOrThrow({ where: { entityId: d.id, action: 'deal.update' } });
    expect(legacy.meta).toMatchObject({
      before: { commissionReceived: 100 },
      after: { commissionReceived: 500 },
      correctionReason: null,
      reasonSource: 'LEGACY_CLIENT_NO_REASON',
    });
    await http().patch(path).set(auth()).send({ commissionReceived: 600, correctionReason: 'Bank reference reconciled' }).expect(200);
    const corrected = await db.auditLog.findFirstOrThrow({
      where: { entityId: d.id, action: 'deal.update', meta: { path: ['reasonSource'], equals: 'USER_PROVIDED' } },
    });
    expect(corrected.meta).toMatchObject({
      before: { commissionReceived: 500 },
      after: { commissionReceived: 600 },
      correctionReason: 'Bank reference reconciled',
    });
  });

  it('preserves create-already-closed stage, follow-up, listing and rental-tenancy behavior', async () => {
    const s = await scenario();
    const emit = jest.spyOn(app.get(EventsService), 'emit');
    try {
      const result = await http()
        .post('/api/deals')
        .set(auth('agent'))
        .send(payload({ leadId: s.lead.id, listingId: s.listing.id, closedAt: '2026-12-08' }))
        .expect(201);
      expect(result.body).toMatchObject({ status: 'CLOSED', closedAt: '2026-12-08T00:00:00.000Z' });
      const lead = await db.lead.findUniqueOrThrow({ where: { id: s.lead.id } });
      expect(lead).toMatchObject({ stage: 'WON', lostReason: null, nextFollowUpAt: null });
      expect(lead.firstResponseAt).not.toBeNull();
      expect((await db.followUp.findUniqueOrThrow({ where: { id: s.followUp.id } })).status).toBe('CANCELLED');
      expect((await db.listing.findUniqueOrThrow({ where: { id: s.listing.id } })).status).toBe('RENTED');
      expect(await db.activity.count({ where: { leadId: s.lead.id, type: 'STAGE_CHANGE' } })).toBe(1);
      expect(emit.mock.calls.filter(([event, data]) => event === 'deal.closed' && 'dealId' in data && data.dealId === result.body.id)).toHaveLength(1);
      for (let i = 0; i < 50 && !(await db.tenancy.count({ where: { dealId: result.body.id } })); i++) await new Promise((resolve) => setTimeout(resolve, 20));
      expect(await db.tenancy.count({ where: { dealId: result.body.id } })).toBe(1);
    } finally {
      emit.mockRestore();
    }
  });

  it('closes once across concurrent retries and invoice creation using compatible lock ordering', async () => {
    const s = await scenario();
    const d = await seedDeal({ leadId: s.lead.id, listingId: s.listing.id });
    const emit = jest.spyOn(app.get(EventsService), 'emit');
    try {
      const results = await Promise.all([
        ...Array.from({ length: 3 }, () =>
          http()
            .patch('/api/deals/' + d.id)
            .set(auth('agent'))
            .send({ status: 'CLOSED' })
            .expect(200),
        ),
        http()
          .post('/api/broker/invoices')
          .set(auth('agent'))
          .send({ dealId: d.id, items: [{ description: 'Brokerage', amount: 1000 }] })
          .expect(201),
      ]);
      expect(results[3].body.dealId).toBe(d.id);
      expect(await db.activity.count({ where: { leadId: s.lead.id, type: 'STAGE_CHANGE' } })).toBe(1);
      expect(await db.auditLog.count({ where: { entityId: d.id, action: 'deal.close' } })).toBe(1);
      expect(emit.mock.calls.filter(([event, data]) => event === 'deal.closed' && 'dealId' in data && data.dealId === d.id)).toHaveLength(1);
      expect((await db.listing.findUniqueOrThrow({ where: { id: s.listing.id } })).status).toBe('RENTED');
      expect((await db.lead.findUniqueOrThrow({ where: { id: s.lead.id } })).stage).toBe('WON');
    } finally {
      emit.mockRestore();
    }
  });

  it('rolls back deal close, lead stage/activity, follow-ups and listing together when history fails', async () => {
    const s = await scenario();
    const d = await seedDeal({ leadId: s.lead.id, listingId: s.listing.id });
    const trigger = 'deal_close_failure_' + uid;
    const emit = jest.spyOn(app.get(EventsService), 'emit');
    try {
      await db.$executeRawUnsafe(
        `CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."entityId" = '${d.id}' AND NEW.action = 'deal.close' THEN RAISE EXCEPTION 'Isolated close history failure'; END IF; RETURN NEW; END; $$`,
      );
      await db.$executeRawUnsafe(`CREATE TRIGGER "${trigger}" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`);
      await http()
        .patch('/api/deals/' + d.id)
        .set(auth('agent'))
        .send({ status: 'CLOSED' })
        .expect(500);
      expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('OPEN');
      expect((await db.lead.findUniqueOrThrow({ where: { id: s.lead.id } })).stage).toBe('NEW');
      expect((await db.followUp.findUniqueOrThrow({ where: { id: s.followUp.id } })).status).toBe('PENDING');
      expect((await db.listing.findUniqueOrThrow({ where: { id: s.listing.id } })).status).toBe('DRAFT');
      expect(await db.activity.count({ where: { leadId: s.lead.id, type: 'STAGE_CHANGE' } })).toBe(0);
      expect(await db.job.count({ where: { type: 'deal.closed', payload: { path: ['dealId'], equals: d.id } } })).toBe(0);
      expect(
        emit.mock.calls.filter(
          ([event, data]) =>
            (event === 'deal.closed' && 'dealId' in data && data.dealId === d.id) ||
            (event === 'lead.stage_changed' && 'leadId' in data && data.leadId === s.lead.id),
        ),
      ).toHaveLength(0);
    } finally {
      emit.mockRestore();
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON "AuditLog"`);
      await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${trigger}"()`);
    }
  });

  it('retains a durable close job when immediate events are lost and creates only one tenancy across concurrent recovery', async () => {
    const s = await scenario();
    const d = await seedDeal({ leadId: s.lead.id, listingId: s.listing.id });
    const emit = jest.spyOn(app.get(EventsService), 'emit').mockImplementation(() => undefined);
    try {
      const results = await Promise.all(
        Array.from({ length: 3 }, () =>
          http()
            .patch('/api/deals/' + d.id)
            .set(auth('agent'))
            .send({ status: 'CLOSED' })
            .expect(200),
        ),
      );
      expect(await db.tenancy.count({ where: { dealId: d.id } })).toBe(0);
      const jobs = await db.job.findMany({ where: { type: 'deal.closed', payload: { path: ['dealId'], equals: d.id } } });
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({ payload: { dealId: d.id, orgId } });
      expect(results.some((result) => jobs[0].key === `deal.closed:${d.id}:${new Date(result.body.updatedAt).getTime()}`)).toBe(true);
      const owners = app.get(OwnersService);
      const recovered = await Promise.all(Array.from({ length: 4 }, () => owners.tenancyFromDeal(d.id)));
      expect(new Set(recovered.map((row) => row?.id)).size).toBe(1);
      expect(await db.tenancy.count({ where: { dealId: d.id } })).toBe(1);
      await owners.tenancyFromDeal(d.id);
      expect(await db.tenancy.count({ where: { dealId: d.id } })).toBe(1);
    } finally {
      emit.mockRestore();
    }
  });

  it('preserves authorized reopening while historical close markers prevent cancellation bypass', async () => {
    for (const closedAt of [new Date('2026-12-01T00:00:00Z'), null]) {
      const d = await seedDeal({ status: 'CLOSED', closedAt });
      const reopened = await http()
        .patch('/api/deals/' + d.id)
        .set(auth())
        .send({ status: 'OPEN', closedAt: null, correctionReason: 'Reopened for review' })
        .expect(200);
      expect(reopened.body.status).toBe('OPEN');
      if (closedAt) expect(reopened.body.closedAt).toBe(closedAt.toISOString());
      await http()
        .patch('/api/deals/' + d.id)
        .set(auth())
        .send({ status: 'CANCELLED' })
        .expect(409);
      await http()
        .delete('/api/deals/' + d.id)
        .set(auth())
        .expect(409);
    }
    const cancelled = await seedDeal({ status: 'CANCELLED' });
    await http()
      .patch('/api/deals/' + cancelled.id)
      .set(auth())
      .send({ status: 'OPEN', correctionReason: 'Cancellation was entered by mistake' })
      .expect(200);
    await http()
      .delete('/api/deals/' + cancelled.id)
      .set(auth())
      .expect(200);
  });
  it('rejects stale new-editor writes without overwriting a newer collection, retaining old clients', async () => {
    const d = await seedDeal();
    const originalRevision = d.updatedAt.toISOString();
    await db.deal.update({ where: { id: d.id }, data: { commissionReceived: 250, updatedAt: new Date(d.updatedAt.getTime() + 1000) } });
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth())
      .send({ title: 'Stale title', commissionReceived: 0, expectedUpdatedAt: originalRevision })
      .expect(409);
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth())
      .send({ status: 'CANCELLED', expectedUpdatedAt: originalRevision })
      .expect(409);
    const latest = await db.deal.findUniqueOrThrow({ where: { id: d.id } });
    expect(latest).toMatchObject({ title: d.title, commissionReceived: 250, status: 'OPEN' });
    const updated = await http()
      .patch('/api/deals/' + d.id)
      .set(auth())
      .send({ notes: 'Fresh correction', expectedUpdatedAt: latest.updatedAt.toISOString() })
      .expect(200);
    expect(updated.body.commissionReceived).toBe(250);
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth())
      .send({ notes: 'Legacy client remains compatible' })
      .expect(200);
  });
});
