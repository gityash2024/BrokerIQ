import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { defaultRoleModuleGrants, inventoryMonth, ROLE_PERMISSIONS_MARKER } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { LocalStorageService } from '../src/core/media/local-storage.service';

/** Old Web/APK requests against the retained privacy-aware API and migrated real database.
 * This is an API compatibility rehearsal, not evidence that an old UI was rendered or deployed.
 */
describe('Sharing degraded recovery retains API entitlements for old clients', () => {
  let app: INestApplication, db: PrismaService, org: string, batch: string, creator: string, assigned: string, legacy: string;
  const actors: Record<string, { id: string; token: string }> = {};
  const marker = 'RECOVERY-PRIVATE-HOUSE-OWNER-9812340987';
  const api = () => request(app.getHttpServer());
  const h = (who = 'agent') => ({ Authorization: 'Bearer ' + actors[who].token });
  const detail = async (id: string, who = 'agent') =>
    (
      await api()
        .get('/api/inventory/' + id)
        .set(h(who))
        .expect(200)
    ).body;
  beforeAll(async () => {
    if (!/^brokeriq_(?:release_test|test)/.test(new URL(process.env.DATABASE_URL!).pathname.slice(1))) throw new Error('Isolated test database required');
    if (!process.env.MEDIA_ROOT) throw new Error('An owned temporary MEDIA_ROOT is required for recovery rehearsal');
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    const stamp = randomUUID();
    org = (await db.organization.create({ data: { name: 'Isolated old-client recovery', slug: 'sharing-recovery-' + stamp, onboarded: true } })).id;
    for (const [name, role] of [
      ['admin', 'BROKER_ADMIN'],
      ['agent', 'BROKER_AGENT'],
    ] as const) {
      const user = await db.user.create({
        data: {
          name,
          role,
          email: `${name}.recovery.${stamp}@e2e.test`,
          organizationId: org,
          ...(role === 'BROKER_AGENT'
            ? { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, ...defaultRoleModuleGrants(undefined, role), 'inventory:export'] }
            : {}),
        },
        include: { organization: true },
      });
      actors[name] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    const source = await app.get(LocalStorageService).putSource(Buffer.from(marker), 'text/plain', org);
    batch = (
      await db.importBatch.create({
        data: {
          organizationId: org,
          createdById: actors.agent.id,
          sourceType: 'TEXT',
          sourceHash: stamp,
          rawText: marker,
          mediaRef: source,
          status: 'COMPLETE',
        },
      })
    ).id;
    const entry = await db.sourceEntry.create({ data: { organizationId: org, batchId: batch, entryKey: 'source', rawText: marker, extracted: [] } });
    const make = async (createdById: string, assignedToId: string | null, sourceEntryId?: string) =>
      (
        await db.inventoryItem.create({
          data: {
            organizationId: org,
            createdById,
            assignedToId,
            sourceEntryId,
            sourceUnitKey: sourceEntryId ? 'unit' : null,
            sector: 'Sector 46',
            houseNo: marker,
            unitLabel: marker,
            address: marker,
            notes: marker,
            ownerName: marker,
            ownerPhone: '+919812340987',
            directionsUrl: 'https://maps.google.com/?q=' + marker,
            photoUrls: ['https://example.test/' + marker + '.jpg'],
            status: 'ACTIVE',
            availability: 'AVAILABLE',
            verificationStatus: 'VERIFIED',
            directoryMonth: inventoryMonth(),
            purpose: 'RENT',
            monthlyRent: 30000,
            contacts: { create: { role: 'OWNER', name: marker, phone: '+919812340987' } },
          },
        })
      ).id;
    creator = await make(actors.agent.id, null, entry.id);
    assigned = await make(actors.admin.id, actors.agent.id);
    legacy = await make(actors.admin.id, null);
    // A row created by the previous API omits accessMode and still defaults to FULL.
    await db.inventoryDetailAccess.create({
      data: { inventoryId: legacy, agentId: actors.agent.id, status: 'APPROVED', expiresAt: new Date(Date.now() + 3600000) },
    });
    for (const id of [creator, assigned])
      await api()
        .post('/api/inventory/' + id + '/access/grant')
        .set(h('admin'))
        .send({ agentIds: [actors.agent.id], accessMode: 'HALF', editAllowed: true, durationHours: 12 })
        .expect(201);
  });
  afterAll(async () => {
    if (db && org) {
      await db.organization.delete({ where: { id: org } });
      await db.user.deleteMany({ where: { id: { in: Object.values(actors).map(({ id }) => id) } } });
    }
    await app?.close();
  });
  it('advertises authenticated versioned Half support with private cache policy', async () => {
    await api().get('/api/inventory/access/capabilities').expect(401);
    const result = await api().get('/api/inventory/access/capabilities').set(h('admin')).expect(200);
    expect(result.headers['cache-control']).toContain('no-store');
    expect(result.body).toEqual({ version: 1, accessModes: ['FULL', 'HALF'], sectorMode: 'FULL', halfMediaReview: true });
  });
  it('keeps creator/assignment Half masked while old Full grants and authorized Admin still work', async () => {
    for (const id of [creator, assigned]) {
      const row = await detail(id);
      expect(row.detailAccessMode).toBe('HALF');
      expect(JSON.stringify(row)).not.toContain(marker);
      expect(row.photoUrls).toEqual([]); // Old clients never receive unapproved original fallback URLs.
      expect((await detail(id, 'admin')).houseNo).toBe(marker);
    }
    expect((await detail(legacy)).houseNo).toBe(marker);
  });
  it('retains hidden values when an old full-record editor submits blanks; safe sparse edits remain usable', async () => {
    const before = await db.inventoryItem.findUniqueOrThrow({ where: { id: creator }, include: { contacts: true } });
    await api()
      .patch('/api/inventory/' + creator)
      .set(h())
      .send({
        expectedRevision: before.revision,
        houseNo: null,
        unitLabel: null,
        address: null,
        ownerName: null,
        ownerPhone: null,
        notes: null,
        contacts: [],
        photoUrls: [],
        videoUrls: [],
      })
      .expect(403);
    const after = await db.inventoryItem.findUniqueOrThrow({ where: { id: creator }, include: { contacts: true } });
    expect(after).toEqual(before);
    const saved = await api()
      .patch('/api/inventory/' + creator)
      .set(h())
      .send({ expectedRevision: before.revision, monthlyRent: 31000 })
      .expect(200);
    expect(saved.body.monthlyRent).toBe(31000);
    expect(JSON.stringify(saved.body)).not.toContain(marker);
  });
  it('masks exports/source and blocks old Full galleries without rewriting grants or deleting history', async () => {
    const csv = await api()
      .get('/api/inventory/export')
      .query({ ids: [creator, assigned].join(',') })
      .set(h())
      .expect(200);
    expect(csv.text).not.toContain(marker);
    expect(csv.text).not.toContain('9812340987');
    await api()
      .get('/api/imports/' + batch)
      .set(h())
      .expect(404);
    await api()
      .get('/api/imports/' + batch + '/source')
      .set(h())
      .expect(404);
    const token = 'b'.repeat(48);
    await db.inventoryPhotoGallery.create({ data: { id: token, inventoryId: creator, createdById: actors.agent.id } });
    await api()
      .get('/api/public/photo-galleries/' + token)
      .expect(404);
    expect(await db.inventoryPhotoGallery.count({ where: { id: token } })).toBe(1);
    expect(await db.inventoryDetailAccess.count({ where: { inventoryId: { in: [creator, assigned] }, status: 'APPROVED', accessMode: 'HALF' } })).toBe(2);
    expect(await db.importBatch.count({ where: { id: batch } })).toBe(1);
  });
  it('keeps sector Full temporary and restores the still-valid Half after expiry, including the old client response', async () => {
    const sector = await db.inventorySectorDelegation.create({
      data: {
        organizationId: org,
        agentId: actors.agent.id,
        reviewedById: actors.admin.id,
        batchId: randomUUID(),
        selectionVersion: randomUUID(),
        sector: 'Sector 46',
        expiresAt: new Date(Date.now() + 3600000),
        items: { create: { inventoryId: assigned, inventoryRevision: 1 } },
      },
    });
    expect((await detail(assigned)).houseNo).toBe(marker);
    await db.inventorySectorDelegation.update({ where: { id: sector.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const restored = await detail(assigned);
    expect(restored.detailAccessMode).toBe('HALF');
    expect(JSON.stringify(restored)).not.toContain(marker);
    expect(
      (await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: assigned, agentId: actors.agent.id } } })).status,
    ).toBe('APPROVED');
  });
});
