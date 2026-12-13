import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { inventoryMonth, ROLE_PERMISSIONS_MARKER, defaultRoleModuleGrants } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { VisitsService } from '../src/modules/leads/visits.service';

describe('Individual Half privacy and Sector Full precedence', () => {
  let app: INestApplication;
  let db: PrismaService;
  let orgId: string;
  let propertyId: string;
  const actors: Record<string, { id: string; token: string }> = {};
  const stamp = Date.now().toString(36);
  const api = () => request(app.getHttpServer());
  const h = (who: string) => ({ Authorization: 'Bearer ' + actors[who].token });
  const phone = '+919812340987';
  const house = 'SECRET-HOUSE-813';
  const detail = async (who = 'agent') => (await api().get(`/api/inventory/${propertyId}`).set(h(who)).expect(200)).body;
  const grant = (mode: 'HALF' | 'FULL', editAllowed = false) =>
    api()
      .post(`/api/inventory/${propertyId}/access/grant`)
      .set(h('admin'))
      .send({ agentIds: [actors.agent.id], accessMode: mode, durationHours: 12, editAllowed });
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    orgId = (await db.organization.create({ data: { name: 'Isolated Half access regression', slug: 'half-' + stamp, onboarded: true } })).id;
    for (const [name, role] of [
      ['admin', 'BROKER_ADMIN'],
      ['agent', 'BROKER_AGENT'],
    ] as const) {
      const user = await db.user.create({
        data: {
          name,
          role,
          organizationId: orgId,
          email: `${name}.half.${stamp}@e2e.test`,
          ...(role === 'BROKER_AGENT'
            ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, role), 'inventory:export'] }
            : {}),
        },
        include: { organization: true },
      });
      actors[name] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    propertyId = (
      await db.inventoryItem.create({
        data: {
          organizationId: orgId,
          createdById: actors.admin.id,
          assignedToId: actors.agent.id,
          sector: 'Sector 46',
          houseNo: house,
          unitLabel: 'SECRET-UNIT-813',
          ownerPhone: phone,
          ownerName: 'Private owner',
          address: house + ' Sector 46',
          notes: `Call ${phone}, ${house}`,
          directionsUrl: 'https://maps.google.com/?q=' + house,
          photoUrls: ['https://example.test/api/media/f/listing/secret.jpg'],
          videoUrls: ['https://example.test/secret.mp4'],
          status: 'ACTIVE',
          availability: 'AVAILABLE',
          verificationStatus: 'VERIFIED',
          directoryMonth: inventoryMonth(),
          purpose: 'RENT',
          propertyType: 'APARTMENT',
          category: 'RESIDENTIAL',
          bhk: 2,
          monthlyRent: 30000,
          contacts: { create: { role: 'OWNER', phone, name: 'Private owner' } },
        },
      })
    ).id;
  });
  afterAll(async () => {
    if (db) {
      await db.user.deleteMany({ where: { id: { in: Object.values(actors).map((a) => a.id) } } });
      await db.organization.deleteMany({ where: { id: orgId } });
    }
    await app?.close();
  });
  it('defaults historical grants to Full and allows explicit Half for an assigned agent', async () => {
    await db.inventoryDetailAccess.create({ data: { inventoryId: propertyId, agentId: actors.agent.id, status: 'APPROVED' } });
    expect((await detail()).houseNo).toBe(house);
    expect(
      (await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } } })).accessMode,
    ).toBe('FULL');
    const eligible = (await api().get(`/api/inventory/${propertyId}/access/agents`).set(h('admin')).expect(200)).body;
    expect(eligible.some((row: any) => row.id === actors.agent.id)).toBe(true);
    await grant('HALF', true).expect(201);
    const row = await detail();
    expect(row).toMatchObject({
      detailAccess: 'APPROVED',
      detailAccessMode: 'HALF',
      houseNo: null,
      unitLabel: null,
      ownerPhone: null,
      address: null,
      notes: null,
      contacts: [],
      photoUrls: [],
      videoUrls: [],
      directionsUrl: null,
      canEdit: true,
    });
    expect(JSON.stringify(row)).not.toContain(phone);
    expect(JSON.stringify(row)).not.toContain(house);
    expect((await detail('admin')).houseNo).toBe(house);
  });
  it('does not reveal private fields through search, exports, matching or onward media', async () => {
    for (const query of [{ search: phone }, { search: house }, { houseNo: house }]) {
      const rows = (await api().get('/api/inventory').query(query).set(h('agent')).expect(200)).body;
      expect(rows.items.some((row: any) => row.id === propertyId)).toBe(false);
    }
    const csv = (await api().get('/api/inventory/export').set(h('agent')).expect(200)).text;
    expect(csv).not.toContain(phone);
    expect(csv).not.toContain(house);
    await api().post(`/api/inventory/${propertyId}/photo-gallery`).set(h('agent')).send({ includeVideos: true }).expect(400);
    const matched = (await api().get('/api/inventory/survey-property-matches').query({ sector: 'Sector 46', houseNo: house }).set(h('agent')).expect(200)).body;
    expect(matched).toHaveLength(0);
  });
  it('preserves hidden values on sparse safe edits and blocks hidden-field writes', async () => {
    const before = await detail();
    const saved = (
      await api().patch(`/api/inventory/${propertyId}`).set(h('agent')).send({ monthlyRent: 31000, expectedRevision: before.revision }).expect(200)
    ).body;
    expect(saved).toMatchObject({ monthlyRent: 31000, detailAccessMode: 'HALF', houseNo: null, ownerPhone: null });
    const stored = await db.inventoryItem.findUniqueOrThrow({ where: { id: propertyId } });
    expect(stored.houseNo).toBe(house);
    expect(stored.ownerPhone).toBe(phone);
    for (const input of [{ houseNo: null }, { ownerPhone: null }, { contacts: [] }, { notes: 'hidden rewrite' }, { photoUrls: [] }, { directionsUrl: null }])
      await api().patch(`/api/inventory/${propertyId}`).set(h('agent')).send(input).expect(403);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: propertyId } })).revision).toBe(stored.revision);
  });
  it('masks historical visit snapshots even for assigned property access', async () => {
    const service = app.get(VisitsService);
    const user = { id: actors.agent.id, role: 'BROKER_AGENT' as const, orgId, email: 'agent@e2e.test' };
    const snapshot = {
      kind: 'INVENTORY',
      id: propertyId,
      title: house,
      address: house,
      houseNo: house,
      directionsUrl: 'https://maps.google.com/?q=' + house,
      stops: [{ id: propertyId, title: house, address: house, houseNo: house }],
    };
    const rows = await service.withVisitDirections([{ address: house, propertySnapshot: snapshot }], user);
    expect(JSON.stringify(rows)).not.toContain(house);
    expect(rows[0].address).toBeNull();
  });
  it('Sector Full temporarily overrides Half without overwriting it; revoke restores Half', async () => {
    const before = await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } } });
    const preview = (await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46' }).set(h('admin')).expect(200)).body;
    const result = (
      await api()
        .post('/api/inventory/access/sector-grant')
        .set(h('admin'))
        .send({
          sector: 'Sector 46',
          agentIds: [actors.agent.id],
          durationHours: 12,
          selectionVersion: preview.selectionVersion,
          requestId: preview.requestId,
          previewToken: preview.previewToken,
        })
        .expect(201)
    ).body;
    expect(await detail()).toMatchObject({
      detailAccessMode: 'FULL',
      detailAccessOrigin: 'SECTOR',
      houseNo: house,
      ownerPhone: phone,
      detailAccessExpiresAt: result.expiresAt,
    });
    expect(await db.inventoryDetailAccess.findUniqueOrThrow({ where: { id: before.id } })).toEqual(before);
    const row = await db.inventorySectorDelegation.findFirstOrThrow({ where: { batchId: result.batchId } });
    await api()
      .post(`/api/inventory/access/sector-delegations/${row.id}/review`)
      .set(h('admin'))
      .send({ action: 'revoke', expectedRevision: row.revision })
      .expect(201);
    expect(await detail()).toMatchObject({ detailAccessMode: 'HALF', houseNo: null, ownerPhone: null });
  });
  it('does not expose owner reports and keeps other agents out of the grant', async () => {
    await api().get(`/api/inventory/${propertyId}/owner`).set(h('agent')).expect(404);
    const current = await detail('admin');
    await api()
      .post(`/api/inventory/${propertyId}/access/grant`)
      .set(h('admin'))
      .send({ agentIds: [actors.agent.id], accessMode: 'FULL', durationHours: 12, expectedRevision: current.revision - 1 })
      .expect(409);
  });
  it('keeps individual Half effective after sector expiry and blocks prior agent-created media links', async () => {
    await db.inventoryPhotoGallery.create({ data: { id: 'e'.repeat(48), inventoryId: propertyId, createdById: actors.agent.id } });
    await api()
      .get('/api/public/photo-galleries/' + 'e'.repeat(48))
      .expect(404);
    const snapshot = (await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46' }).set(h('admin')).expect(200)).body;
    const result = (
      await api()
        .post('/api/inventory/access/sector-grant')
        .set(h('admin'))
        .send({ sector: 'Sector 46', selectionVersion: snapshot.selectionVersion, agentIds: [actors.agent.id], durationHours: 12 })
        .expect(201)
    ).body;
    expect(await detail()).toMatchObject({ detailAccessMode: 'FULL', houseNo: house });
    await db.inventorySectorDelegation.updateMany({ where: { batchId: result.batchId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await detail()).toMatchObject({ detailAccessMode: 'HALF', houseNo: null });
    const individual = await db.inventoryDetailAccess.findUniqueOrThrow({
      where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } },
    });
    expect(individual.accessMode).toBe('HALF');
    expect(individual.expiresAt!.getTime()).toBeGreaterThan(Date.now());
  });
  it('expires individual Half without reviving an expired grant and retains genuine underlying assignment', async () => {
    await db.inventoryDetailAccess.updateMany({
      where: { inventoryId: propertyId, agentId: actors.agent.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await detail()).toMatchObject({ detailAccess: 'OWN', detailAccessMode: 'FULL', houseNo: house });
    expect(
      (
        await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } } })
      ).expiresAt!.getTime(),
    ).toBeLessThan(Date.now());
  });
  it('retains multiple allowed tenants across legacy echoes and Half sparse edits without exposing owner text', async () => {
    const item = await db.inventoryItem.create({
      data: {
        organizationId: orgId,
        createdById: actors.admin.id,
        assignedToId: actors.agent.id,
        sector: 'Sector 46',
        houseNo: 'PRIVATE-TENANT-HOUSE',
        ownerPhone: phone,
        purpose: 'RENT',
        status: 'ACTIVE',
        availability: 'UNKNOWN',
        propertyType: 'APARTMENT',
        category: 'RESIDENTIAL',
        details: { tenantType: 'FAMILY', petFriendly: true },
      },
    });
    const path = `/api/inventory/${item.id}`;
    const patch = async (who: string, details: Record<string, unknown>) => {
      const revision = (await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).revision;
      return api().patch(path).set(h(who)).send({ expectedRevision: revision, details }).expect(200);
    };
    await patch('admin', { tenantTypes: ['FAMILY', 'GIRLS'] });
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).details).toMatchObject({
      tenantType: 'FAMILY',
      tenantTypes: ['FAMILY', 'GIRLS'],
    });
    await patch('admin', { tenantType: 'FAMILY', petFriendly: false });
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).details).toMatchObject({
      tenantTypes: ['FAMILY', 'GIRLS'],
      petFriendly: false,
    });
    await api()
      .post(`${path}/access/grant`)
      .set(h('admin'))
      .send({ agentIds: [actors.agent.id], accessMode: 'HALF', durationHours: 12, editAllowed: true })
      .expect(201);
    const half = (await api().get(path).set(h('agent')).expect(200)).body;
    expect(half.details.tenantTypes).toEqual(['FAMILY', 'GIRLS']);
    expect(JSON.stringify(half)).not.toContain(phone);
    await api().patch(path).set(h('agent')).send({ expectedRevision: half.revision, monthlyRent: 26000 }).expect(200);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).details).toMatchObject({ tenantTypes: ['FAMILY', 'GIRLS'] });
    await patch('admin', { tenantTypes: ['BOYS', 'COMPANY'] });
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).details).toMatchObject({
      tenantType: 'BOYS',
      tenantTypes: ['BOYS', 'COMPANY'],
      petFriendly: false,
    });
    const filtered = (
      await api()
        .get('/api/inventory')
        .set(h('admin'))
        .query({ detailFilters: JSON.stringify({ tenantTypes: ['COMPANY'] }) })
        .expect(200)
    ).body;
    expect(filtered.items.some((row: any) => row.id === item.id)).toBe(true);
    await patch('admin', { tenantType: 'GIRLS' });
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).details).toMatchObject({ tenantType: 'GIRLS', tenantTypes: ['GIRLS'] });
    await patch('admin', { propertyGrade: 'Grade 1—Luxury' });
    const graded = (
      await api()
        .get('/api/inventory')
        .set(h('admin'))
        .query({ detailFilters: JSON.stringify({ propertyGrade: ['Grade 1—Luxury'] }) })
        .expect(200)
    ).body;
    expect(graded.items.some((row: { id: string }) => row.id === item.id)).toBe(true);
    const otherGrade = (
      await api()
        .get('/api/inventory')
        .set(h('admin'))
        .query({ detailFilters: JSON.stringify({ propertyGrade: ['Grade 3—Standard'] }) })
        .expect(200)
    ).body;
    expect(otherGrade.items.some((row: { id: string }) => row.id === item.id)).toBe(false);
    await patch('admin', { tenantTypes: [] });
    // Accepted legacy input is stored using the approved A–D taxonomy; unrelated tenant edits retain that grade.
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).details).toMatchObject({ propertyGrade: 'A—Luxury' });
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).details).toMatchObject({ tenantType: null, tenantTypes: null });
  });
});
