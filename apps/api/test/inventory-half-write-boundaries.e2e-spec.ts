import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { defaultRoleModuleGrants, ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';

describe('Half privacy on unit-append retries and survey no-answer writes', () => {
  let app: INestApplication;
  let db: PrismaService;
  let orgId: string;
  const actors: Record<string, { id: string; token: string }> = {};
  const api = () => request(app.getHttpServer());
  const h = (who = 'agent') => ({ Authorization: 'Bearer ' + actors[who].token });
  const privateChild = 'CHILD-PRIVATE-HOUSE-597';
  const privateNotes = 'PRIVATE-OWNER-NOTES-9812340987';
  const grant = (inventoryId: string, accessMode: 'HALF' | 'FULL') =>
    db.inventoryDetailAccess.upsert({
      where: { inventoryId_agentId: { inventoryId, agentId: actors.agent.id } },
      create: { inventoryId, agentId: actors.agent.id, status: 'APPROVED', accessMode, editAllowed: true, expiresAt: new Date(Date.now() + 3600000) },
      update: { accessMode, status: 'APPROVED', editAllowed: true, expiresAt: new Date(Date.now() + 3600000) },
    });
  const sector = async (inventoryId: string) =>
    db.inventorySectorDelegation.create({
      data: {
        organizationId: orgId,
        agentId: actors.agent.id,
        sector: 'Sector 46',
        selectionVersion: randomUUID(),
        batchId: randomUUID(),
        reviewedById: actors.admin.id,
        editAllowed: true,
        expiresAt: new Date(Date.now() + 3600000),
        items: { create: { inventoryId, inventoryRevision: 1 } },
      },
    });
  const survey = () =>
    db.inventoryItem.create({
      data: {
        organizationId: orgId,
        createdById: actors.admin.id,
        assignedToId: actors.agent.id,
        sector: 'Sector 46',
        houseNo: 'Survey boundary',
        notes: privateNotes,
        sourceType: 'SURVEY',
        status: 'DRAFT',
        verificationStatus: 'NEEDS_REVIEW',
        purpose: 'RENT',
      },
    });
  beforeAll(async () => {
    if (!/^brokeriq_(?:release_test|test)/.test(new URL(process.env.DATABASE_URL!).pathname.slice(1))) throw new Error('Isolated test database required');
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    const stamp = randomUUID();
    orgId = (await db.organization.create({ data: { name: 'Half write boundary regression', slug: 'half-write-' + stamp, onboarded: true } })).id;
    for (const [name, role] of [
      ['admin', 'BROKER_ADMIN'],
      ['agent', 'BROKER_AGENT'],
      ['other', 'BROKER_AGENT'],
    ] as const) {
      const actor = await db.user.create({
        data: {
          name,
          role,
          organizationId: orgId,
          email: `${name}.half-write.${stamp}@e2e.test`,
          ...(role === 'BROKER_AGENT' ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, role)] } : {}),
        },
        include: { organization: true },
      });
      actors[name] = { id: actor.id, token: (await app.get(AuthService).issue(actor)).accessToken };
    }
  });
  afterAll(async () => {
    if (db) {
      await db.organization.deleteMany({ where: { id: orgId } });
      await db.user.deleteMany({ where: { id: { in: Object.values(actors).map(({ id }) => id) } } });
    }
    await app?.close();
  });
  it('reprojects every appended child after a Full-to-Half downgrade on an identical successful retry', async () => {
    const base = (
      await api()
        .post('/api/inventory')
        .set(h())
        .send({
          sector: 'Sector 46',
          houseNo: 'BASE-FULL-HOUSE',
          address: 'BASE-FULL-ADDRESS',
          purpose: 'RENT',
          propertyType: 'APARTMENT',
          category: 'RESIDENTIAL',
          roomKind: 'BHK',
          bhk: 2,
          floor: '1',
          monthlyRent: 30000,
          contacts: [{ name: 'Recorded owner', phone: '+919812340987', role: 'OWNER' }],
        })
        .expect(201)
    ).body;
    const input = {
      clientMutationId: randomUUID(),
      property: { expectedRevision: base.revision },
      units: [{ configuration: '3_BHK', floor: '2', monthlyRent: 35000 }],
    };
    const append = () => api().post(`/api/inventory/${base.id}/units`).set(h()).send(input);
    const created = (await append().expect(201)).body.items;
    expect(created).toHaveLength(2);
    expect(created.every((row: any) => row.detailAccessMode === 'FULL')).toBe(true);
    const childId = created[1].id;
    await db.inventoryItem.update({
      where: { id: childId },
      data: {
        houseNo: privateChild,
        unitLabel: privateChild,
        address: privateChild,
        notes: privateNotes,
        ownerName: privateChild,
        ownerPhone: '+919812340987',
        photoUrls: ['https://media.example.test/' + privateChild + '.jpg'],
        videoUrls: ['https://media.example.test/' + privateChild + '.mp4'],
      },
    });
    await grant(childId, 'HALF');
    const retried = (await append().expect(201)).body.items;
    expect(retried.map(({ id }: any) => id)).toEqual(created.map(({ id }: any) => id));
    expect(retried[0]).toMatchObject({ id: base.id, houseNo: 'BASE-FULL-HOUSE', detailAccessMode: 'FULL' });
    expect(retried[1]).toMatchObject({
      id: childId,
      detailAccessMode: 'HALF',
      houseNo: null,
      unitLabel: null,
      address: null,
      ownerName: null,
      ownerPhone: null,
      notes: null,
      contacts: [],
      photoUrls: [],
      videoUrls: [],
    });
    expect(JSON.stringify(retried[1])).not.toContain(privateChild);
    expect(JSON.stringify(retried[1])).not.toContain(privateNotes);
    expect(JSON.stringify(retried[1])).not.toContain('9812340987');
    expect(await db.inventoryItem.count({ where: { organizationId: orgId, id: { in: created.map(({ id }: any) => id) } } })).toBe(2);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: childId } })).notes).toBe(privateNotes);
    await grant(childId, 'FULL');
    expect((await append().expect(201)).body.items[1].notes).toBe(privateNotes);
    await grant(childId, 'HALF');
    const sectorGrant = await sector(childId);
    expect((await append().expect(201)).body.items[1].houseNo).toBe(privateChild);
    await db.inventorySectorDelegation.update({ where: { id: sectorGrant.id }, data: { revokedAt: new Date() } });
    expect((await append().expect(201)).body.items[1].notes).toBeNull();
    await api()
      .post(`/api/inventory/${base.id}/units`)
      .set(h())
      .send({ ...input, units: [{ ...input.units[0], floor: '3' }] })
      .expect(409);
  });
  it('rejects Half survey-call note appends atomically while preserving ordinary safe edits', async () => {
    const item = await survey();
    await grant(item.id, 'HALF');
    const original = await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
    await api().patch(`/api/inventory/${item.id}/survey-call`).set(h()).send({ expectedRevision: original.revision, note: 'Try tomorrow' }).expect(403);
    const after = await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(after.notes).toBe(privateNotes);
    expect(after.revision).toBe(original.revision);
    expect(after.surveyNoAnswerAt).toBeNull();
    expect(after.privacyRevision).toBe(original.privacyRevision);
    expect(await db.auditLog.count({ where: { entityId: item.id, action: 'inventory.survey.no_answer' } })).toBe(0);
    const safe = await api().patch(`/api/inventory/${item.id}`).set(h()).send({ monthlyRent: 32000, expectedRevision: original.revision }).expect(200);
    expect(safe.body).toMatchObject({ detailAccessMode: 'HALF', monthlyRent: 32000, notes: null });
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).notes).toBe(privateNotes);
  });
  it('preserves valid Full, Admin and Sector Full survey calls plus existing conflict/not-found errors', async () => {
    const item = await survey();
    const path = `/api/inventory/${item.id}/survey-call`;
    await api().patch(path).set(h('other')).send({ expectedRevision: item.revision }).expect(404);
    await grant(item.id, 'FULL');
    const full = (await api().patch(path).set(h()).send({ expectedRevision: item.revision, note: 'Full call' }).expect(200)).body;
    expect(full.notes).toContain(privateNotes);
    expect(full.notes).toContain('Full call');
    await api().patch(path).set(h()).send({ expectedRevision: item.revision }).expect(409);
    await grant(item.id, 'HALF');
    const sectorGrant = await sector(item.id);
    const approved = (await api().patch(path).set(h()).send({ expectedRevision: full.revision, note: 'Sector call' }).expect(200)).body;
    expect(approved.notes).toContain('Sector call');
    await db.inventorySectorDelegation.update({ where: { id: sectorGrant.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await api().patch(path).set(h()).send({ expectedRevision: approved.revision }).expect(403);
    const admin = (await api().patch(path).set(h('admin')).send({ expectedRevision: approved.revision, note: 'Admin call' }).expect(200)).body;
    expect(admin.notes).toContain('Admin call');
    await db.inventoryItem.update({ where: { id: item.id }, data: { sourceType: 'DIRECT', status: 'ACTIVE' } });
    await api().patch(path).set(h()).send({ expectedRevision: admin.revision }).expect(404);
  });
});
