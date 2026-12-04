import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { defaultRoleModuleGrants, inventoryMonth, ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';

describe('Explicit Agent export and expiring sector work access', () => {
  let app: INestApplication;
  let db: PrismaService;
  let orgId: string;
  let outsideOrg: string;
  let firstId: string;
  let aliasId: string;
  let permanentId: string;
  const actors: Record<string, { id: string; token: string }> = {};
  const stamp = Date.now().toString(36);
  const api = () => request(app.getHttpServer());
  const h = (name: string) => ({ Authorization: 'Bearer ' + actors[name].token });
  const preview = async (actor = 'admin') => (await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46' }).set(h(actor)).expect(200)).body;
  const grant = (body: Record<string, unknown>, actor = 'admin') => api().post('/api/inventory/access/sector-grant').set(h(actor)).send(body);

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(); configureApp(app); await app.listen(0, '127.0.0.1'); db = app.get(PrismaService);
    orgId = (await db.organization.create({ data: { name: 'Temporary access regression', slug: 'temporary-' + stamp, onboarded: true } })).id;
    outsideOrg = (await db.organization.create({ data: { name: 'Separate access regression', slug: 'temporary-outside-' + stamp } })).id;
    for (const [name, role, organizationId] of [
      ['admin', 'BROKER_ADMIN', orgId], ['agent', 'BROKER_AGENT', orgId], ['reader', 'BROKER_AGENT', orgId],
      ['exporter', 'BROKER_AGENT', orgId], ['outside', 'BROKER_ADMIN', outsideOrg], ['outsideAgent', 'BROKER_AGENT', outsideOrg],
    ] as const) {
      const user = await db.user.create({ data: { name, role, organizationId, email: `${name}.temporary.${stamp}@e2e.test`,
        ...(name === 'exporter' ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, role), 'inventory:export'] } : {}),
      }, include: { organization: true } });
      actors[name] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    const create = (sector: string, organizationId = orgId, assignedToId = actors.admin.id) => db.inventoryItem.create({ data: {
      organizationId, createdById: actors.admin.id, assignedToId, sector, houseNo: 'PRIVATE-46', address: 'Private sector address', ownerPhone: '+919800000001',
      status: 'ACTIVE', availability: 'AVAILABLE', verificationStatus: 'VERIFIED', directoryMonth: inventoryMonth(),
      purpose: 'RENT', category: 'RESIDENTIAL', propertyType: 'APARTMENT', roomKind: 'BHK', bhk: 2, furnishing: 'UNFURNISHED', monthlyRent: 30000,
    } });
    firstId = (await create('Sector 46')).id;
    aliasId = (await create('Sector sector 46')).id;
    permanentId = (await create('Sector 46', orgId, actors.agent.id)).id;
    await create('Sector 47');
    await create('Sector 46', outsideOrg, actors.outside.id);
  });
  afterAll(async () => {
    if (db) { await db.user.deleteMany({ where: { id: { in: Object.values(actors).map((actor) => actor.id) } } }); await db.organization.deleteMany({ where: { id: { in: [orgId, outsideOrg].filter(Boolean) } } }); }
    await app?.close();
  });

  it('denies default Agent exports and permits only the explicitly granted module', async () => {
    await api().get('/api/inventory/export').set(h('agent')).expect(403);
    await api().get('/api/leads/export').set(h('agent')).expect(403);
    const exported = await api().get('/api/inventory/export').set(h('exporter')).expect(200);
    expect(exported.text).not.toContain('PRIVATE-46');
    await api().get('/api/leads/export').set(h('exporter')).expect(403);
    const defaults = defaultRoleModuleGrants(undefined, 'BROKER_AGENT');
    const current = await db.user.findUniqueOrThrow({ where: { id: actors.exporter.id } });
    await api().patch(`/api/broker/team/members/${actors.exporter.id}/module-access`).set(h('admin'))
      .send({ expectedUpdatedAt: current.updatedAt.toISOString(), rolePermissions: defaults }).expect(200);
    await api().get('/api/inventory/export').set(h('exporter')).expect(403);
    const restricted = await db.user.findUniqueOrThrow({ where: { id: actors.exporter.id } });
    expect(restricted.role).toBe('BROKER_AGENT');
    await api().patch(`/api/broker/team/members/${actors.exporter.id}/module-access`).set(h('admin'))
      .send({ expectedUpdatedAt: restricted.updatedAt.toISOString(), rolePermissions: [...defaults, 'inventory:export'] }).expect(200);
    await api().get('/api/inventory/export').set(h('exporter')).expect(200);
  });
  it('previews only canonical aliases in the current firm and rejects foreign agents or stale inventory', async () => {
    const snapshot = await preview();
    expect(snapshot.inventoryCount).toBe(3);
    expect(snapshot.agents.map((agent: any) => agent.id)).not.toContain(actors.outsideAgent.id);
    await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46' }).set(h('agent')).expect(403);
    await grant({ sector: 'Sector 46', selectionVersion: snapshot.selectionVersion, agentIds: [actors.outsideAgent.id], durationHours: 5 }).expect(400);
    await db.inventoryItem.update({ where: { id: firstId }, data: { revision: { increment: 1 } } });
    await grant({ sector: 'Sector 46', selectionVersion: snapshot.selectionVersion, agentIds: [actors.agent.id], durationHours: 5 }).expect(409);
    expect(await db.inventoryDetailAccess.count({ where: { agentId: actors.agent.id } })).toBe(0);
  });
  it('grants five-hour detail updates to the selected sector without changing permanent ownership', async () => {
    const snapshot = await preview();
    const result = await grant({ sector: 'sector sector 46', selectionVersion: snapshot.selectionVersion, agentIds: [actors.agent.id], durationHours: 5, editAllowed: true }).expect(201);
    expect(result.body).toMatchObject({ sector: 'Sector 46', inventoryCount: 3, granted: 2 });
    const grants = await db.inventoryDetailAccess.findMany({ where: { agentId: actors.agent.id } });
    expect(grants).toHaveLength(2);
    expect(grants.every((row) => row.editAllowed)).toBe(true);
    expect(grants[0].expiresAt!.getTime() - Date.now()).toBeGreaterThan(4.99 * 3600000);
    expect(grants[0].expiresAt!.getTime() - Date.now()).toBeLessThanOrEqual(5 * 3600000);
    const detail = (await api().get('/api/inventory/' + aliasId).set(h('agent')).expect(200)).body;
    expect(detail).toMatchObject({ canEdit: true, detailAccess: 'APPROVED', houseNo: 'PRIVATE-46' });
    await api().patch('/api/inventory/' + aliasId).set(h('agent')).send({ notes: 'Calling details updated', expectedRevision: detail.revision, assignedToId: actors.admin.id }).expect(200);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: aliasId } })).assignedToId).toBe(actors.admin.id);
    await api().patch('/api/inventory/' + aliasId).set(h('agent')).send({ assignedToId: actors.agent.id }).expect(403);
    await api().delete('/api/inventory/' + aliasId).set(h('agent')).expect(404);
    expect(await db.inventoryDetailAccess.count({ where: { inventoryId: permanentId, agentId: actors.agent.id } })).toBe(0);
    await api().get('/api/inventory/export').set(h('agent')).expect(403);
  });
  it('keeps ten-hour read-only access distinct from detail editing', async () => {
    const snapshot = await preview();
    await grant({ sector: 'Sector 46', selectionVersion: snapshot.selectionVersion, agentIds: [actors.reader.id], durationHours: 10, editAllowed: false }).expect(201);
    const row = await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: firstId, agentId: actors.reader.id } } });
    expect(row.expiresAt!.getTime() - Date.now()).toBeGreaterThan(9.99 * 3600000);
    expect(row.editAllowed).toBe(false);
    expect((await api().get('/api/inventory/' + firstId).set(h('reader')).expect(200)).body).toMatchObject({ detailAccess: 'APPROVED', canEdit: false });
    await api().patch('/api/inventory/' + firstId).set(h('reader')).send({ notes: 'not allowed' }).expect(404);
    await api().post('/api/inventory/' + firstId + '/access/grant').set(h('admin'))
      .send({ agentIds: [actors.reader.id], durationHours: 5 }).expect(201);
    const shortened = await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: firstId, agentId: actors.reader.id } } });
    expect(shortened.expiresAt!.getTime() - Date.now()).toBeLessThanOrEqual(5 * 3600000);
    expect(shortened.expiresAt!.getTime() - Date.now()).toBeGreaterThan(4.99 * 3600000);
  });
  it('expires read, edit and explicit-export detail projection while retaining genuinely permanent assignments', async () => {
    const snapshot = await preview();
    await grant({ sector: 'Sector 46', selectionVersion: snapshot.selectionVersion, agentIds: [actors.exporter.id], durationHours: 5, editAllowed: true }).expect(201);
    expect((await api().get('/api/inventory/export').set(h('exporter')).expect(200)).text).toContain('PRIVATE-46');
    await db.inventoryDetailAccess.updateMany({ where: { agentId: { in: [actors.agent.id, actors.exporter.id] } }, data: { expiresAt: new Date(Date.now() - 1000) } });
    for (const actor of ['agent', 'exporter']) {
      expect((await api().get('/api/inventory/' + firstId).set(h(actor)).expect(200)).body).toMatchObject({ detailAccess: 'EXPIRED', canEdit: false, houseNo: null });
      await api().patch('/api/inventory/' + firstId).set(h(actor)).send({ notes: 'expired edit' }).expect(404);
    }
    expect((await api().get('/api/inventory/export').set(h('exporter')).expect(200)).text).not.toContain('PRIVATE-46');
    expect((await api().get('/api/inventory/' + permanentId).set(h('agent')).expect(200)).body).toMatchObject({ detailAccess: 'OWN', canEdit: true });
  });
});
