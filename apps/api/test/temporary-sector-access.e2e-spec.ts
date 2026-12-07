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
  const preview = async (actor = 'admin') =>
    (await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46' }).set(h(actor)).expect(200)).body;
  const grant = (body: Record<string, unknown>, actor = 'admin') => api().post('/api/inventory/access/sector-grant').set(h(actor)).send(body);

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    orgId = (await db.organization.create({ data: { name: 'Temporary access regression', slug: 'temporary-' + stamp, onboarded: true } })).id;
    outsideOrg = (await db.organization.create({ data: { name: 'Separate access regression', slug: 'temporary-outside-' + stamp } })).id;
    for (const [name, role, organizationId] of [
      ['admin', 'BROKER_ADMIN', orgId],
      ['approver', 'BROKER_ADMIN', orgId],
      ['agent', 'BROKER_AGENT', orgId],
      ['reader', 'BROKER_AGENT', orgId],
      ['exporter', 'BROKER_AGENT', orgId],
      ['outside', 'BROKER_ADMIN', outsideOrg],
      ['outsideAgent', 'BROKER_AGENT', outsideOrg],
    ] as const) {
      const user = await db.user.create({
        data: {
          name,
          role,
          organizationId,
          email: `${name}.temporary.${stamp}@e2e.test`,
          ...(name === 'approver'
            ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, 'inventory:view', 'inventory:approve_details'] }
            : name === 'exporter'
              ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, role), 'inventory:export'] }
              : {}),
        },
        include: { organization: true },
      });
      actors[name] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    const create = (sector: string, organizationId = orgId, assignedToId = actors.admin.id) =>
      db.inventoryItem.create({
        data: {
          organizationId,
          createdById: actors.admin.id,
          assignedToId,
          sector,
          houseNo: 'PRIVATE-46',
          address: 'Private sector address',
          ownerPhone: '+919800000001',
          status: 'ACTIVE',
          availability: 'AVAILABLE',
          verificationStatus: 'VERIFIED',
          directoryMonth: inventoryMonth(),
          purpose: 'RENT',
          category: 'RESIDENTIAL',
          propertyType: 'APARTMENT',
          roomKind: 'BHK',
          bhk: 2,
          furnishing: 'UNFURNISHED',
          monthlyRent: 30000,
        },
      });
    firstId = (await create('Sector 46')).id;
    aliasId = (await create('Sector sector 46')).id;
    permanentId = (await create('Sector 46', orgId, actors.agent.id)).id;
    await create('Sector 47');
    await create('Sector 46', outsideOrg, actors.outside.id);
  });
  afterAll(async () => {
    if (db) {
      await db.user.deleteMany({ where: { id: { in: Object.values(actors).map((actor) => actor.id) } } });
      await db.organization.deleteMany({ where: { id: { in: [orgId, outsideOrg].filter(Boolean) } } });
    }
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
    await api()
      .patch(`/api/broker/team/members/${actors.exporter.id}/module-access`)
      .set(h('admin'))
      .send({ expectedUpdatedAt: current.updatedAt.toISOString(), rolePermissions: defaults })
      .expect(200);
    await api().get('/api/inventory/export').set(h('exporter')).expect(403);
    const restricted = await db.user.findUniqueOrThrow({ where: { id: actors.exporter.id } });
    expect(restricted.role).toBe('BROKER_AGENT');
    await api()
      .patch(`/api/broker/team/members/${actors.exporter.id}/module-access`)
      .set(h('admin'))
      .send({ expectedUpdatedAt: restricted.updatedAt.toISOString(), rolePermissions: [...defaults, 'inventory:export'] })
      .expect(200);
    await api().get('/api/inventory/export').set(h('exporter')).expect(200);
  });
  it('previews only canonical aliases in the current firm and rejects foreign agents or stale inventory', async () => {
    const snapshot = await preview();
    expect(snapshot.inventoryCount).toBe(3);
    const timed = (await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46', durationHours: '24' }).set(h('admin')).expect(200))
      .body;
    expect(Date.parse(timed.expiresAt) - Date.parse(timed.serverTime)).toBe(24 * 3600000);
    await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46', durationHours: '1.5' }).set(h('admin')).expect(400);
    expect(snapshot.agents.map((agent: any) => agent.id)).not.toContain(actors.outsideAgent.id);
    await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46' }).set(h('agent')).expect(403);
    await grant({ sector: 'Sector 46', selectionVersion: snapshot.selectionVersion, agentIds: [actors.outsideAgent.id], durationHours: 5 }).expect(400);
    await db.inventoryItem.update({ where: { id: firstId }, data: { revision: { increment: 1 } } });
    await grant({ sector: 'Sector 46', selectionVersion: snapshot.selectionVersion, agentIds: [actors.agent.id], durationHours: 5 }).expect(409);
    expect(await db.inventoryDetailAccess.count({ where: { agentId: actors.agent.id } })).toBe(0);
  });
  it('grants five-hour detail updates to the selected sector without changing permanent ownership', async () => {
    const snapshot = await preview();
    const result = await grant({
      sector: 'sector sector 46',
      selectionVersion: snapshot.selectionVersion,
      agentIds: [actors.agent.id],
      durationHours: 5,
      editAllowed: true,
    }).expect(201);
    expect(result.body).toMatchObject({ sector: 'Sector 46', inventoryCount: 3, granted: 3 });
    const grants = await db.inventorySectorDelegation.findMany({ where: { agentId: actors.agent.id }, include: { items: true } });
    expect(grants).toHaveLength(1);
    expect(grants[0].items).toHaveLength(3);
    expect(await db.inventoryDetailAccess.count({ where: { agentId: actors.agent.id } })).toBe(0);
    expect(grants.every((row) => row.editAllowed)).toBe(true);
    expect(grants[0].expiresAt!.getTime() - Date.now()).toBeGreaterThan(4.99 * 3600000);
    expect(grants[0].expiresAt!.getTime() - Date.now()).toBeLessThanOrEqual(5 * 3600000);
    const detail = (
      await api()
        .get('/api/inventory/' + aliasId)
        .set(h('agent'))
        .expect(200)
    ).body;
    expect(detail).toMatchObject({ canEdit: true, detailAccess: 'APPROVED', houseNo: 'PRIVATE-46' });
    await api()
      .patch('/api/inventory/' + aliasId)
      .set(h('agent'))
      .send({ notes: 'Calling details updated', expectedRevision: detail.revision, assignedToId: actors.admin.id })
      .expect(200);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: aliasId } })).assignedToId).toBe(actors.admin.id);
    await api()
      .patch('/api/inventory/' + aliasId)
      .set(h('agent'))
      .send({ assignedToId: actors.agent.id })
      .expect(403);
    await api()
      .delete('/api/inventory/' + aliasId)
      .set(h('agent'))
      .expect(404);
    expect(await db.inventoryDetailAccess.count({ where: { inventoryId: permanentId, agentId: actors.agent.id } })).toBe(0);
    await api().get('/api/inventory/export').set(h('agent')).expect(403);
  });
  it('keeps ten-hour read-only access distinct from detail editing', async () => {
    const snapshot = await preview();
    await grant({
      sector: 'Sector 46',
      selectionVersion: snapshot.selectionVersion,
      agentIds: [actors.reader.id],
      durationHours: 10,
      editAllowed: false,
    }).expect(201);
    const row = await db.inventorySectorDelegation.findFirstOrThrow({ where: { agentId: actors.reader.id } });
    expect(row.expiresAt!.getTime() - Date.now()).toBeGreaterThan(9.99 * 3600000);
    expect(row.editAllowed).toBe(false);
    expect(
      (
        await api()
          .get('/api/inventory/' + firstId)
          .set(h('reader'))
          .expect(200)
      ).body,
    ).toMatchObject({ detailAccess: 'APPROVED', canEdit: false });
    await api()
      .patch('/api/inventory/' + firstId)
      .set(h('reader'))
      .send({ notes: 'not allowed' })
      .expect(404);
    await api()
      .post('/api/inventory/' + firstId + '/access/grant')
      .set(h('admin'))
      .send({ agentIds: [actors.reader.id], durationHours: 5 })
      .expect(201);
    const shortened = await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: firstId, agentId: actors.reader.id } } });
    expect(shortened.expiresAt!.getTime() - Date.now()).toBeLessThanOrEqual(5 * 3600000);
    expect(shortened.expiresAt!.getTime() - Date.now()).toBeGreaterThan(4.99 * 3600000);
  });
  it('expires read, edit and explicit-export detail projection while retaining genuinely permanent assignments', async () => {
    const snapshot = await preview();
    await grant({
      sector: 'Sector 46',
      selectionVersion: snapshot.selectionVersion,
      agentIds: [actors.exporter.id],
      durationHours: 5,
      editAllowed: true,
    }).expect(201);
    expect((await api().get('/api/inventory/export').set(h('exporter')).expect(200)).text).toContain('PRIVATE-46');
    await db.inventorySectorDelegation.updateMany({
      where: { agentId: { in: [actors.agent.id, actors.exporter.id] } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    for (const actor of ['agent', 'exporter']) {
      expect(
        (
          await api()
            .get('/api/inventory/' + firstId)
            .set(h(actor))
            .expect(200)
        ).body,
      ).toMatchObject({ detailAccess: 'LOCKED', canEdit: false, houseNo: null });
      await api()
        .patch('/api/inventory/' + firstId)
        .set(h(actor))
        .send({ notes: 'expired edit' })
        .expect(404);
    }
    expect((await api().get('/api/inventory/export').set(h('exporter')).expect(200)).text).not.toContain('PRIVATE-46');
    expect(
      (
        await api()
          .get('/api/inventory/' + permanentId)
          .set(h('agent'))
          .expect(200)
      ).body,
    ).toMatchObject({ detailAccess: 'OWN', canEdit: true });
  });
  it('snapshots only Pending survey records and does not include future additions or drop changed statuses', async () => {
    const createPending = (extra = {}) =>
      db.inventoryItem.create({
        data: {
          organizationId: orgId,
          createdById: actors.admin.id,
          assignedToId: actors.admin.id,
          sector: 'Sector 46',
          sourceType: 'SURVEY',
          status: 'DRAFT',
          availability: 'UNKNOWN',
          ...extra,
        },
      });
    const pending = await createPending();
    await createPending({ surveyNoAnswerAt: new Date() });
    await createPending({ availability: 'AVAILABLE' });
    await createPending({ availability: 'RENTED' });
    const snapshot = (
      await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46', scope: 'SURVEY_PENDING' }).set(h('admin')).expect(200)
    ).body;
    expect(snapshot.inventoryCount).toBe(1);
    const body = { sector: 'Sector 46', scope: 'SURVEY_PENDING', selectionVersion: snapshot.selectionVersion, agentIds: [actors.reader.id], durationHours: 12 };
    await grant({ ...body, accessMode: 'HALF' }).expect(400);
    const result = (await grant(body).expect(201)).body;
    const delegation = await db.inventorySectorDelegation.findFirstOrThrow({ where: { batchId: result.batchId } });
    const future = await createPending();
    await db.inventoryItem.update({ where: { id: pending.id }, data: { status: 'ACTIVE', availability: 'AVAILABLE' } });
    expect(
      (
        await api()
          .get('/api/inventory/' + pending.id)
          .set(h('reader'))
          .expect(200)
      ).body.detailAccess,
    ).toBe('APPROVED');
    await api()
      .get('/api/inventory/' + future.id)
      .set(h('reader'))
      .expect(404);
    const linked = await db.inventorySectorAccessItem.findMany({ where: { delegationId: delegation.id } });
    expect(linked.map((item) => item.inventoryId)).toEqual([pending.id]);
    await api()
      .post(`/api/inventory/access/sector-delegations/${delegation.id}/review`)
      .set(h('outside'))
      .send({ action: 'revoke', expectedRevision: 1 })
      .expect(404);
    await api()
      .post(`/api/inventory/access/sector-delegations/${delegation.id}/review`)
      .set(h('admin'))
      .send({ action: 'extend', expectedRevision: 1, durationHours: 24 })
      .expect(201);
    await api()
      .post(`/api/inventory/access/sector-delegations/${delegation.id}/review`)
      .set(h('admin'))
      .send({ action: 'revoke', expectedRevision: 1 })
      .expect(409);
    await api()
      .post(`/api/inventory/access/sector-delegations/${delegation.id}/review`)
      .set(h('admin'))
      .send({ action: 'revoke', expectedRevision: 2 })
      .expect(201);
    await api()
      .get('/api/inventory/' + pending.id)
      .set(h('reader'))
      .expect(404);
  });
  it('restores valid individual grants independently and never revives expired individual access', async () => {
    await api()
      .post(`/api/inventory/${firstId}/access/grant`)
      .set(h('admin'))
      .send({ agentIds: [actors.agent.id], durationHours: 12 })
      .expect(201);
    const individual = await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: firstId, agentId: actors.agent.id } } });
    const snapshot = await preview();
    const result = (
      await grant({
        sector: 'Sector 46',
        selectionVersion: snapshot.selectionVersion,
        agentIds: [actors.agent.id],
        durationHours: 1,
        editAllowed: true,
      }).expect(201)
    ).body;
    expect(
      (
        await api()
          .get('/api/inventory/' + firstId)
          .set(h('agent'))
          .expect(200)
      ).body,
    ).toMatchObject({ canEdit: true, detailAccessOrigin: 'SECTOR' });
    expect(await db.inventoryDetailAccess.findUniqueOrThrow({ where: { id: individual.id } })).toEqual(individual);
    const delegation = await db.inventorySectorDelegation.findFirstOrThrow({ where: { batchId: result.batchId } });
    await api()
      .post(`/api/inventory/access/sector-delegations/${delegation.id}/review`)
      .set(h('admin'))
      .send({ action: 'revoke', expectedRevision: 1 })
      .expect(201);
    expect(
      (
        await api()
          .get('/api/inventory/' + firstId)
          .set(h('agent'))
          .expect(200)
      ).body,
    ).toMatchObject({ canEdit: false, detailAccessOrigin: 'PROPERTY', detailAccess: 'APPROVED' });
    await db.inventoryDetailAccess.update({ where: { id: individual.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(
      (
        await api()
          .get('/api/inventory/' + firstId)
          .set(h('agent'))
          .expect(200)
      ).body,
    ).toMatchObject({ detailAccess: 'EXPIRED', houseNo: null });
  });
  it('replays a confirmation without duplicate grants or notifications and never reactivates revoked access', async () => {
    const snapshot = await preview();
    const input = {
      sector: 'Sector 46',
      selectionVersion: snapshot.selectionVersion,
      requestId: snapshot.requestId,
      agentIds: [actors.agent.id],
      durationHours: 12,
    };
    const first = (await grant(input).expect(201)).body;
    const replay = (await grant(input).expect(201)).body;
    expect(replay).toEqual(first);
    expect(await db.inventorySectorDelegation.count({ where: { batchId: first.batchId } })).toBe(1);
    await grant({ ...input, durationHours: 24 }).expect(409);
    const row = await db.inventorySectorDelegation.findFirstOrThrow({ where: { batchId: first.batchId } });
    await api()
      .post(`/api/inventory/access/sector-delegations/${row.id}/review`)
      .set(h('admin'))
      .send({ action: 'revoke', expectedRevision: row.revision })
      .expect(201);
    await grant(input).expect(201);
    expect((await db.inventorySectorDelegation.findUniqueOrThrow({ where: { id: row.id } })).revokedAt).not.toBeNull();
    expect(
      await db.auditLog.count({ where: { organizationId: orgId, action: 'inventory.sector_access', meta: { path: ['batchId'], equals: first.batchId } } }),
    ).toBe(1);
  });
  it('does not remove an independent editing permission when adding a read-only sector grant', async () => {
    await api()
      .post(`/api/inventory/${firstId}/access/grant`)
      .set(h('admin'))
      .send({ agentIds: [actors.reader.id], durationHours: 12, editAllowed: true })
      .expect(201);
    const snapshot = await preview();
    await grant({
      sector: 'Sector 46',
      selectionVersion: snapshot.selectionVersion,
      agentIds: [actors.reader.id],
      durationHours: 1,
      editAllowed: false,
    }).expect(201);
    expect(
      (
        await api()
          .get('/api/inventory/' + firstId)
          .set(h('reader'))
          .expect(200)
      ).body,
    ).toMatchObject({ canEdit: true });
  });

  it('makes concurrent confirmations with the same request ID one grant batch', async () => {
    const snapshot = await preview();
    const input = {
      sector: 'Sector 46',
      selectionVersion: snapshot.selectionVersion,
      requestId: snapshot.requestId,
      agentIds: [actors.agent.id],
      durationHours: 12,
    };
    const [a, b] = await Promise.all([grant(input), grant(input)]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.body).toEqual(a.body);
    expect(await db.inventorySectorDelegation.count({ where: { batchId: a.body.batchId } })).toBe(1);
    expect(
      await db.auditLog.count({ where: { organizationId: orgId, action: 'inventory.sector_access', meta: { path: ['batchId'], equals: a.body.batchId } } }),
    ).toBe(1);
  });
  it('uses the exact reviewed server expiry and rejects changes to the signed review', async () => {
    const snapshot = (await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46', durationHours: '5' }).set(h('admin')).expect(200))
      .body;
    const input = {
      sector: 'Sector 46',
      durationHours: 5,
      agentIds: [actors.agent.id],
      selectionVersion: snapshot.selectionVersion,
      requestId: snapshot.requestId,
      previewToken: snapshot.previewToken,
    };
    await grant({ ...input, durationHours: 6 }).expect(409);
    await grant({ ...input, previewToken: snapshot.previewToken + '.altered' }).expect(400);
    const result = (await grant(input).expect(201)).body;
    expect(result.expiresAt).toBe(snapshot.expiresAt);
    expect((await grant(input).expect(201)).body).toEqual(result);
  });

  it('allows an Admin with approval/view grants to extend or revoke without requiring inventory creation', async () => {
    const snapshot = await preview('approver');
    const result = (
      await grant({ sector: 'Sector 46', selectionVersion: snapshot.selectionVersion, agentIds: [actors.agent.id], durationHours: 1 }, 'approver').expect(201)
    ).body;
    const row = await db.inventorySectorDelegation.findFirstOrThrow({ where: { batchId: result.batchId } });
    await api().get('/api/inventory/access/sector-delegations').query({ sector: 'Sector 46' }).set(h('approver')).expect(200);
    await api()
      .post(`/api/inventory/access/sector-delegations/${row.id}/review`)
      .set(h('approver'))
      .send({ action: 'extend', expectedRevision: 1, durationHours: 2 })
      .expect(201);
    await api()
      .post(`/api/inventory/access/sector-delegations/${row.id}/review`)
      .set(h('approver'))
      .send({ action: 'revoke', expectedRevision: 2 })
      .expect(201);
    await grant(
      { sector: 'Sector 46', selectionVersion: snapshot.selectionVersion, agentIds: [actors.agent.id], durationHours: 1, editAllowed: true },
      'approver',
    ).expect(403);
  });
});
