import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Role } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { OwnersService } from '../src/modules/owners/owners.service';
import { defaultModulePolicies } from '@brokeriq/shared';
import { RentService } from '../src/modules/rentals/rent.service';

describe('Owners & leases — preserved scope and lifecycle', () => {
  let app: INestApplication, db: PrismaService, orgId: string, otherOrgId: string, ownerId: string, propertyId: string, leaseId: string;
  let admin: string, agent: string, outsider: string, owner: string, anotherOwner: string, delegate: string;
  let adminId: string, agentId: string, ownerUserId: string;
  let previousPolicies: unknown;
  const stamp = randomUUID(),
    http = () => request(app.getHttpServer());
  const hdr = (token: string) => ({ Authorization: 'Bearer ' + token });
  const prefix = '/api/broker';
  async function actor(name: string, role: Role, organizationId?: string, delegatedPermissions: string[] = []) {
    const u = await db.user.create({
      data: { name, role, organizationId, email: name + stamp + '@e2e.test', emailVerified: true, delegatedPermissions },
      include: { organization: true },
    });
    return { id: u.id, token: (await app.get(AuthService).issue(u)).accessToken };
  }
  beforeAll(async () => {
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    previousPolicies = (await db.systemSetting.findUnique({ where: { key: 'platform.modules' } }))?.value;
    await db.systemSetting.upsert({
      where: { key: 'platform.modules' },
      create: { key: 'platform.modules', value: { ...defaultModulePolicies(), owners: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] } } },
      update: { value: { ...defaultModulePolicies(), owners: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] } } },
    });
    orgId = (await db.organization.create({ data: { name: 'Lease regression firm', slug: 'owners-' + stamp } })).id;
    otherOrgId = (await db.organization.create({ data: { name: 'Separate firm', slug: 'other-' + stamp } })).id;
    const a = await actor('admin', 'BROKER_ADMIN', orgId);
    admin = a.token;
    adminId = a.id;
    const b = await actor('agent', 'BROKER_AGENT', orgId);
    agent = b.token;
    agentId = b.id;
    outsider = (await actor('external', 'BROKER_ADMIN', otherOrgId)).token;
    const c = await actor('landlord', 'PROPERTY_OWNER', orgId);
    owner = c.token;
    ownerUserId = c.id;
    anotherOwner = (await actor('other-landlord', 'PROPERTY_OWNER', orgId)).token;
    delegate = (await actor('delegate', 'SUB_BROKER_ADMIN', orgId, ['owners:view', 'owners:edit', 'owners:create', 'inventory:view'])).token;
    const row = await http()
      .post(prefix + '/owners')
      .set(hdr(admin))
      .send({ name: 'Original Owner', phone: '9899911111', notes: 'Private owner note' })
      .expect(201);
    ownerId = row.body.id;
    const p = await http()
      .post('/api/inventory')
      .set(hdr(admin))
      .send({ sector: 'Sector 46', houseNo: 'LEASE-PRIVATE', purpose: 'RENT', monthlyRent: 48000, ownerPhone: '9899911111', ownerName: 'Original Owner' })
      .expect(201);
    propertyId = p.body.id;
    await http()
      .post(prefix + `/owners/${ownerId}/inventory/${propertyId}`)
      .set(hdr(admin))
      .send({})
      .expect(201);
    await db.inventoryItem.update({ where: { id: propertyId }, data: { ownerUserId } });
  });
  afterAll(async () => {
    if (db) {
      if (previousPolicies !== undefined) await db.systemSetting.update({ where: { key: 'platform.modules' }, data: { value: previousPolicies as never } });
      else await db.systemSetting.deleteMany({ where: { key: 'platform.modules' } });
    }
    await app?.close();
  });
  it('creates a lease against private inventory without manufacturing a public listing', async () => {
    const row = await http()
      .post(prefix + '/tenancies')
      .set(hdr(admin))
      .send({
        inventoryId: propertyId,
        ownerId,
        tenantName: 'Current Tenant',
        rent: 48000,
        startDate: '2026-01-31',
        endDate: '2026-12-31',
        terms: { deposit: 96000, noticeDays: 30 },
      })
      .expect(201);
    leaseId = row.body.id;
    expect(row.body.inventoryId).toBe(propertyId);
    expect(row.body.listingId).toBeNull();
    expect(row.body.terms.deposit).toBe(96000);
    expect(await db.listing.count({ where: { inventoryOrigin: { id: propertyId } } })).toBe(0);
    const detail = (
      await http()
        .get(prefix + '/owners/' + ownerId)
        .set(hdr(admin))
        .expect(200)
    ).body;
    expect(detail.inventoryItems.some((p: { id: string }) => p.id === propertyId)).toBe(true);
    expect(detail.tenancies.some((t: { id: string }) => t.id === leaseId)).toBe(true);
  });
  it('validates date order, invalid status and different-firm relationships', async () => {
    await http()
      .post(prefix + '/tenancies')
      .set(hdr(admin))
      .send({ tenantName: 'Invalid dates', rent: 100, startDate: '2026-12-31', endDate: '2026-01-01' })
      .expect(400);
    await http()
      .get(prefix + '/tenancies?status=INVALID')
      .set(hdr(admin))
      .expect(400);
    await http()
      .get(prefix + '/tenancies/' + leaseId)
      .set(hdr(outsider))
      .expect(404);
    await http()
      .post(prefix + '/tenancies')
      .set(hdr(outsider))
      .send({ inventoryId: propertyId, tenantName: 'Outside', rent: 100, startDate: '2026-01-01' })
      .expect(400);
  });
  it('does not leak owner/tenant contacts to Half agents or unrelated delegated staff, and honors current Full access', async () => {
    await db.inventoryDetailAccess.create({
      data: { inventoryId: propertyId, agentId, status: 'APPROVED', accessMode: 'HALF', expiresAt: new Date(Date.now() + 3600000) },
    });
    expect(
      (
        await http()
          .get(prefix + '/owners')
          .set(hdr(agent))
          .expect(200)
      ).body,
    ).toEqual([]);
    await http()
      .get(prefix + '/owners/' + ownerId)
      .set(hdr(agent))
      .expect(404);
    await http()
      .get(prefix + '/tenancies/' + leaseId)
      .set(hdr(agent))
      .expect(404);
    await http()
      .get(prefix + '/tenancies/' + leaseId + '/operations')
      .set(hdr(agent))
      .expect(404);
    await http()
      .get(prefix + '/owners/' + ownerId)
      .set(hdr(delegate))
      .expect(404);
    await db.inventoryDetailAccess.update({ where: { inventoryId_agentId: { inventoryId: propertyId, agentId } }, data: { accessMode: 'FULL' } });
    const full = (
      await http()
        .get(prefix + '/owners/' + ownerId)
        .set(hdr(agent))
        .expect(200)
    ).body;
    expect(full.phone).toBe('+919899911111');
    expect(full.notes).toBeNull();
    expect(full).not.toHaveProperty('pan');
    expect(full).not.toHaveProperty('reportToken');
    await http()
      .patch(prefix + '/owners/' + ownerId)
      .set(hdr(agent))
      .send({ notes: null, name: 'Preserved Owner' })
      .expect(200);
    expect((await db.owner.findUniqueOrThrow({ where: { id: ownerId } })).notes).toBe('Private owner note');
    await http()
      .patch(prefix + '/owners/' + ownerId + '/payment')
      .set(hdr(agent))
      .send({ pan: 'ABCDE1234F' })
      .expect(403);
  });
  it('preserves actor-created standalone owner access without exposing other contacts', async () => {
    const own = (
      await http()
        .post(prefix + '/owners')
        .set(hdr(agent))
        .send({ name: 'Own new contact', phone: '9899911122', notes: 'Own note' })
        .expect(201)
    ).body;
    const read = (
      await http()
        .get(prefix + '/owners/' + own.id)
        .set(hdr(agent))
        .expect(200)
    ).body;
    expect(read.notes).toBe('Own note');
    await http()
      .get(prefix + '/owners/' + own.id)
      .set(hdr(outsider))
      .expect(404);
  });
  it('detects stale edits and serializes concurrent renewal while keeping the old term intact', async () => {
    const initial = (
      await http()
        .get(prefix + '/tenancies/' + leaseId)
        .set(hdr(admin))
        .expect(200)
    ).body;
    await http()
      .patch(prefix + '/tenancies/' + leaseId)
      .set(hdr(admin))
      .send({ notes: 'Revised', expectedUpdatedAt: initial.updatedAt })
      .expect(200);
    await http()
      .patch(prefix + '/tenancies/' + leaseId)
      .set(hdr(admin))
      .send({ rent: 1, expectedUpdatedAt: initial.updatedAt })
      .expect(409);
    const outcomes = await Promise.all(
      [1, 2].map(() =>
        http()
          .patch(prefix + '/tenancies/' + leaseId)
          .set(hdr(admin))
          .send({ renewMonths: 1 }),
      ),
    );
    expect(outcomes.map((r) => r.status).sort()).toEqual([200, 409]);
    const successor = outcomes.find((r) => r.status === 200)!.body;
    expect(successor.endDate.slice(0, 10)).toBe('2027-01-31');
    expect(successor.terms.deposit).toBe(96000);
    const prior = await db.tenancy.findUniqueOrThrow({ where: { id: leaseId } });
    expect(prior.status).toBe('RENEWED');
    expect(prior.endDate.toISOString().slice(0, 10)).toBe('2026-12-31');
    leaseId = successor.id;
  });
  it('retains complete activity history, idempotency, actual bills and role-appropriate review', async () => {
    const path = prefix + '/tenancies/' + leaseId + '/operations',
      body = {
        clientMutationId: randomUUID(),
        details: { type: 'UTILITY', title: 'Actual water bill', category: 'WATER', period: '2027-01', amount: 1250, billReference: 'WB-01' },
      };
    const results = await Promise.all([1, 2].map(() => http().post(path).set(hdr(admin)).send(body)));
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results[0].body.id).toBe(results[1].body.id);
    const id = results[0].body.id;
    await http()
      .post(path)
      .set(hdr(admin))
      .send({ ...body, details: { ...body.details, amount: 1 } })
      .expect(409);
    await http()
      .patch(path + '/' + id)
      .set(hdr(agent))
      .send({ expectedVersion: 1, status: 'APPROVED' })
      .expect(403);
    await http()
      .patch(path + '/' + id)
      .set(hdr(admin))
      .send({ expectedVersion: 1, status: 'APPROVED', note: 'Bill reviewed' })
      .expect(200);
    await http()
      .patch(path + '/' + id)
      .set(hdr(admin))
      .send({ expectedVersion: 1, status: 'CANCELLED', note: 'Stale' })
      .expect(409);
    expect(await db.rentPayment.count({ where: { tenancyId: leaseId } })).toBe(0);
    expect((await db.tenancy.findUniqueOrThrow({ where: { id: leaseId } })).status).toBe('ACTIVE');
    const view = (await http().get(path).set(hdr(admin)).expect(200)).body;
    expect(view.items[0].history.map((x: { status: string }) => x.status)).toEqual(['OPEN', 'APPROVED']);
  });
  it('exposes only explicitly linked Owner-account leases', async () => {
    const mine = (await http().get('/api/owner/leases').set(hdr(owner)).expect(200)).body;
    expect(mine.items.some((x: { id: string }) => x.id === leaseId)).toBe(true);
    expect((await http().get('/api/owner/leases').set(hdr(anotherOwner)).expect(200)).body.items).toEqual([]);
    await http()
      .get('/api/owner/leases/' + leaseId + '/operations')
      .set(hdr(anotherOwner))
      .expect(404);
    const path = '/api/owner/leases/' + leaseId + '/operations';
    await http()
      .post(path)
      .set(hdr(owner))
      .send({ clientMutationId: randomUUID(), details: { type: 'MAINTENANCE', title: 'Water tap repair', note: 'Kitchen tap' } })
      .expect(201);
    expect((await http().get(path).set(hdr(owner)).expect(200)).body.canManage).toBe(true);
    await db.inventoryItem.update({ where: { id: propertyId }, data: { ownerUserId: null } });
    await http().get(path).set(hdr(owner)).expect(404);
  });
  it('requires full Admin authority for owner payment details even after a delegated user gains Full property access', async () => {
    const u = await db.user.findFirstOrThrow({ where: { organizationId: orgId, role: 'SUB_BROKER_ADMIN' } });
    await db.inventoryDetailAccess.create({
      data: { inventoryId: propertyId, agentId: u.id, status: 'APPROVED', accessMode: 'FULL', expiresAt: new Date(Date.now() + 3600000) },
    });
    const view = (
      await http()
        .get(prefix + '/owners/' + ownerId)
        .set(hdr(delegate))
        .expect(200)
    ).body;
    expect(view.canManagePaymentDetails).toBe(false);
    expect(view).not.toHaveProperty('pan');
    await http()
      .patch(prefix + '/owners/' + ownerId + '/payment')
      .set(hdr(delegate))
      .send({ pan: 'ABCDE1234F' })
      .expect(403);
  });
  it('does not auto-claim a tenant by profile phone or unverified email and keeps an existing explicit link', async () => {
    const tenant = await db.user.create({
      data: { name: 'Unverified tenant', email: 'unverified-' + stamp + '@e2e.test', emailVerified: false, phone: '+919899922222', role: 'USER' },
    });
    const lease = await db.tenancy.create({
      data: {
        organizationId: orgId,
        tenantName: tenant.name,
        tenantPhone: tenant.phone,
        tenantEmail: tenant.email,
        rent: 100,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2027-01-01'),
      },
    });
    const rent = app.get(RentService);
    expect((await rent.settings(orgId, lease.id, { rentDueDay: 5 })).tenantUserId).toBeNull();
    await db.user.update({ where: { id: tenant.id }, data: { emailVerified: true } });
    expect((await rent.settings(orgId, lease.id, { rentDueDay: 6 })).tenantUserId).toBe(tenant.id);
    await db.user.update({ where: { id: tenant.id }, data: { emailVerified: false } });
    expect((await rent.settings(orgId, lease.id, { rentDueDay: 7 })).tenantUserId).toBe(tenant.id);
  });
  it('preserves historical privacy scope when a lease is relinked away from the private property', async () => {
    const cleared = (
      await http()
        .patch(prefix + '/tenancies/' + leaseId)
        .set(hdr(admin))
        .send({ inventoryId: null, listingId: null, ownerId: null })
        .expect(200)
    ).body;
    expect(cleared.privacyInventoryIds).toContain(propertyId);
    await db.inventoryDetailAccess.update({ where: { inventoryId_agentId: { inventoryId: propertyId, agentId } }, data: { accessMode: 'HALF' } });
    await http()
      .get(prefix + '/tenancies/' + leaseId)
      .set(hdr(agent))
      .expect(404);
  });
  it('deduplicates renewal reminders from parallel scheduler runs without provider sends', async () => {
    const lease = await db.tenancy.create({
      data: { organizationId: orgId, ownerId, tenantName: 'Reminder term', rent: 100, startDate: new Date('2026-01-01'), endDate: new Date('2027-02-10') },
    });
    await Promise.all([1, 2].map(() => app.get(OwnersService).runRenewalReminders(new Date('2027-02-05T00:00:00Z'))));
    const notes = await db.notification.findMany({ where: { kind: 'TENANCY_RENEWAL', data: { path: ['tenancyId'], equals: lease.id } } });
    expect(notes.length).toBeGreaterThan(0);
    expect(new Set(notes.map((n) => n.userId)).size).toBe(notes.length);
    expect((await db.tenancy.findUniqueOrThrow({ where: { id: lease.id } })).remindersSent.sort((a, b) => a - b)).toEqual([7, 30, 60]);
  });
});
