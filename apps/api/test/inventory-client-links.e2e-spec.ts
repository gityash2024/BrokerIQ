import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { LocalStorageService } from '../src/core/media/local-storage.service';
import { InventoryHalfMediaService } from '../src/modules/inventory/inventory-half-media.service';

/** Isolated fixtures only; never run against connected business records. */
describe('Selected Inventory client links (real PostgreSQL)', () => {
  let app: INestApplication, db: PrismaService;
  let org: string,
    foreignOrg: string,
    admin: { id: string; token: string },
    agent: { id: string; token: string },
    peer: { id: string; token: string },
    foreign: { id: string; token: string },
    delegated: { id: string; token: string };
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  let fixtureRequest = 0;
  const req = () => {
    const http = request(app.getHttpServer());
    const ip = '2001:db8:' + (++fixtureRequest).toString(16) + '::1';
    return { get: (path: string) => http.get(path).set('X-Forwarded-For', ip), post: (path: string) => http.post(path).set('X-Forwarded-For', ip) };
  };
  const h = (actor = admin) => ({ Authorization: 'Bearer ' + actor.token });
  const property = async (assignedToId = agent.id, organizationId = org) =>
    db.inventoryItem.create({
      data: {
        organizationId,
        createdById: organizationId === org ? admin.id : foreign.id,
        assignedToId,
        status: 'ACTIVE',
        availability: 'AVAILABLE',
        sector: 'Sector 43',
        houseNo: 'PRIVATE-HOUSE-721',
        unitLabel: 'PRIVATE-UNIT-8',
        floor: '2nd',
        ownerName: 'PRIVATE-OWNER-NAME',
        ownerPhone: '+919755000721',
        address: 'PRIVATE-EXACT-ADDRESS',
        notes: 'PRIVATE-NOTE',
        tenantPreference: 'Bachelor only',
        purpose: 'RENT',
        monthlyRent: 45000,
        bhk: 2,
        photoUrls: [],
        videoUrls: [],
        details: { propertyGrade: 'A+—Ultra Luxury', tenantType: 'FAMILY', tenantTypes: ['FAMILY'], lift: true },
      },
    });
  const input = (rows: { id: string; revision: number }[], extra: object = {}) => ({
    properties: rows.map((row) => ({ id: row.id, expectedRevision: row.revision })),
    mediaMode: 'DETAILS',
    validityDays: 7,
    clientMutationId: randomUUID(),
    ...extra,
  });
  const create = async (rows: { id: string; revision: number }[], actor = admin, extra: object = {}) =>
    (
      await req()
        .post('/api/inventory/client-links')
        .set(h(actor))
        .send(input(rows, extra))
        .expect((r) => {
          if (r.status !== 201) throw new Error(JSON.stringify(r.body));
        })
    ).body;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    org = (await db.organization.create({ data: { name: 'Client link isolation', slug: 'client-link-' + stamp, onboarded: true } })).id;
    foreignOrg = (await db.organization.create({ data: { name: 'Other client link isolation', slug: 'client-link-other-' + stamp } })).id;
    const actor = async (name: string, role: 'BROKER_ADMIN' | 'BROKER_AGENT' | 'SUB_BROKER_ADMIN', organizationId = org) => {
      const user = await db.user.create({
        data: {
          name,
          role,
          organizationId,
          email: name + stamp + '@e2e.test',
          ...(role === 'SUB_BROKER_ADMIN' ? { delegatedPermissions: ['inventory:view'] } : {}),
        },
        include: { organization: true },
      });
      return { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    };
    admin = await actor('linkadmin', 'BROKER_ADMIN');
    agent = await actor('linkagent', 'BROKER_AGENT');
    peer = await actor('linkpeer', 'BROKER_AGENT');
    foreign = await actor('linkforeign', 'BROKER_ADMIN', foreignOrg);
    delegated = await actor('linkdelegate', 'SUB_BROKER_ADMIN');
  });
  afterAll(async () => {
    await app?.close();
  });

  it('previews without writes, creates once on retries, returns current safe captions and preserves records', async () => {
    const a = await property(),
      b = await property();
    const body = input([b, a]);
    const before = await db.inventoryClientLink.count();
    const preview = (await req().post('/api/inventory/client-links/preview').set(h()).send(body).expect(201)).body;
    expect(preview.properties.map((p: { propertyCode: string }) => p.propertyCode)).toEqual([b.propertyCode, a.propertyCode]);
    expect(await db.inventoryClientLink.count()).toBe(before);
    const results = await Promise.all([1, 2, 3].map(() => req().post('/api/inventory/client-links').set(h()).send(body).expect(201)));
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    const link = results[0].body;
    expect(new Date(link.expiresAt).getTime() - Date.now()).toBeGreaterThan(7 * 86400000 - 10000);
    const view = (
      await req()
        .get('/api/public/inventory-client-links/' + link.id)
        .expect(200)
    ).body;
    expect(view.properties.map((p: { propertyCode: string }) => p.propertyCode)).toEqual([b.propertyCode, a.propertyCode]);
    const text = JSON.stringify(view);
    for (const secret of [
      'PRIVATE-',
      '+919755000721',
      'A+',
      'Bachelor',
      'Family',
      'ownerName',
      'ownerPhone',
      'houseNo',
      'unitLabel',
      'address',
      'latitude',
      'longitude',
      'createdById',
      org,
      admin.id,
    ])
      expect(text).not.toContain(secret);
    await db.inventoryItem.update({ where: { id: a.id }, data: { monthlyRent: 47000, revision: { increment: 1 } } });
    expect(
      JSON.stringify(
        (
          await req()
            .get('/api/public/inventory-client-links/' + link.id)
            .expect(200)
        ).body,
      ),
    ).toContain('47,000');
    await req()
      .post('/api/inventory/client-links')
      .set(h())
      .send({ ...body, validityDays: 8 })
      .expect(409);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: a.id } })).ownerName).toBe('PRIVATE-OWNER-NAME');
    expect(await db.auditLog.count({ where: { entityId: link.id, action: 'inventory.client_link.create' } })).toBe(1);
  });

  it('enforces own firm, current assignment, delegated view, stale revisions and strict selection bounds', async () => {
    const own = await property(),
      unrelated = await property(peer.id),
      other = await property(foreign.id, foreignOrg);
    await req()
      .post('/api/inventory/client-links')
      .set(h(agent))
      .send(input([unrelated]))
      .expect(404);
    await req()
      .post('/api/inventory/client-links')
      .set(h())
      .send(input([other]))
      .expect(404);
    await req()
      .post('/api/inventory/client-links')
      .set(h())
      .send(input([own], { properties: [{ id: own.id, expectedRevision: own.revision + 1 }] }))
      .expect(409);
    for (const extra of [
      { validityDays: 0 },
      { validityDays: 31 },
      { properties: [] },
      { properties: Array(21).fill({ id: own.id, expectedRevision: own.revision }) },
      { ownerPhone: 'leak' },
    ])
      await req()
        .post('/api/inventory/client-links')
        .set(h())
        .send(input([own], extra))
        .expect(400);
    const link = await create([own], agent);
    await req()
      .post('/api/inventory/client-links/' + link.id + '/revoke')
      .set(h(peer))
      .expect(404);
    await req()
      .post('/api/inventory/client-links/' + link.id + '/revoke')
      .set(h(foreign))
      .expect(404);
    expect((await req().get('/api/inventory/client-links').set(h(peer)).expect(200)).body).toEqual([]);
    await db.inventoryItem.update({ where: { id: own.id }, data: { assignedToId: peer.id } });
    expect(
      (
        await req()
          .get('/api/public/inventory-client-links/' + link.id)
          .expect(200)
      ).body.properties,
    ).toEqual([]);
    const delegatedLink = await create([unrelated], delegated);
    await db.user.update({ where: { id: delegated.id }, data: { delegatedPermissions: [] } });
    await req()
      .get('/api/public/inventory-client-links/' + delegatedLink.id)
      .expect(404);
    await db.user.update({ where: { id: delegated.id }, data: { delegatedPermissions: ['inventory:view'] } });
  });

  it('expires and revokes immediately; hides withdrawn/deleted records without changing old galleries', async () => {
    const item = await property(),
      link = await create([item]);
    const old = await db.inventoryPhotoGallery.create({ data: { id: randomBytes(24).toString('hex'), inventoryId: item.id, createdById: admin.id } });
    await db.inventoryItem.update({ where: { id: item.id }, data: { availability: 'RENTED' } });
    expect(
      (
        await req()
          .get('/api/public/inventory-client-links/' + link.id)
          .expect(200)
      ).body.properties,
    ).toEqual([]);
    await db.inventoryItem.update({ where: { id: item.id }, data: { availability: 'AVAILABLE', deletedAt: new Date() } });
    expect(
      (
        await req()
          .get('/api/public/inventory-client-links/' + link.id)
          .expect(200)
      ).body.properties,
    ).toEqual([]);
    await db.inventoryItem.update({ where: { id: item.id }, data: { deletedAt: null } });
    await db.inventoryClientLink.update({ where: { id: link.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await req()
      .get('/api/public/inventory-client-links/' + link.id)
      .expect(404);
    const active = await create([item]);
    await req()
      .post('/api/inventory/client-links/' + active.id + '/revoke')
      .set(h())
      .expect(201);
    await req()
      .get('/api/public/inventory-client-links/' + active.id)
      .expect(404);
    expect(await db.inventoryPhotoGallery.findUnique({ where: { id: old.id } })).not.toBeNull();
  });

  it('uses only frozen reviewed media and rechecks token, privacy revision, kind, source and actor on bytes/ranges', async () => {
    let item = await property();
    const source = 'https://media.e2e.test/original-private-owner.jpg';
    item = await db.inventoryItem.update({ where: { id: item.id }, data: { photoUrls: [source] } });
    const preview = (
      await req()
        .post('/api/inventory/client-links/preview')
        .set(h())
        .send(input([item], { mediaMode: 'BOTH' }))
        .expect(201)
    ).body;
    expect(preview.reviewRequired).toHaveLength(1);
    await req()
      .post('/api/inventory/client-links')
      .set(h())
      .send(input([item], { mediaMode: 'BOTH' }))
      .expect(400);
    const id = randomUUID(),
      body = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#7755cc' } })
        .webp()
        .toBuffer();
    await db.inventoryHalfMedia.create({
      data: { id, inventoryId: item.id, sourceUrl: source, kind: 'PHOTO', privacyRevision: item.privacyRevision, approvedById: admin.id },
    });
    await app.get(LocalStorageService).store(
      'rendition/halfmedia/200001/' +
        createHash('sha256')
          .update('v1:' + id)
          .digest('hex')
          .slice(0, 20),
      'image/webp',
      body,
      true,
    );
    const link = await create([item], agent, { mediaMode: 'BOTH' });
    const view = (
      await req()
        .get('/api/public/inventory-client-links/' + link.id)
        .expect(200)
    ).body;
    expect(JSON.stringify(view)).not.toContain(source);
    const path = new URL(view.properties[0].photos[0]).pathname;
    await req()
      .get(path)
      .expect(200)
      .expect('Content-Type', /image\/webp/)
      .expect('Cache-Control', 'private, no-store');
    // Re-review may invalidate an approval while its frozen bytes are being read.
    const media = app.get(InventoryHalfMediaService),
      read = media.readReviewedRendition.bind(media);
    const pendingRead = jest.spyOn(media, 'readReviewedRendition').mockImplementationOnce(async (...args) => {
      const bytes = await read(...args);
      await db.inventoryItem.update({ where: { id: item.id }, data: { privacyRevision: { increment: 1 } } });
      return bytes;
    });
    try {
      await req().get(path).expect(404);
    } finally {
      pendingRead.mockRestore();
      await db.inventoryItem.update({ where: { id: item.id }, data: { privacyRevision: item.privacyRevision } });
    }
    await req().get(path.replace('.webp', '.mp4')).expect(404);
    const unrelated = await create([await property()]);
    await req().get(path.replace(link.id, unrelated.id)).expect(404);
    await db.inventoryItem.update({ where: { id: item.id }, data: { privacyRevision: { increment: 1 } } });
    await req().get(path).expect(404);
    await db.inventoryItem.update({ where: { id: item.id }, data: { privacyRevision: item.privacyRevision } });
    await db.user.update({ where: { id: agent.id }, data: { status: 'SUSPENDED' } });
    await req().get(path).expect(404);
    await db.user.update({ where: { id: agent.id }, data: { status: 'ACTIVE' } });
    await req()
      .post('/api/inventory/client-links/' + link.id + '/revoke')
      .set(h())
      .expect(201);
    await req().get(path).expect(404);
  });
  it('keeps Half and timed property grants current without role promotion or access revival', async () => {
    const item = await property(peer.id);
    const grant = await db.inventoryDetailAccess.create({
      data: {
        inventoryId: item.id,
        agentId: agent.id,
        status: 'APPROVED',
        accessMode: 'HALF',
        expiresAt: new Date(Date.now() + 3600000),
        reviewedById: admin.id,
      },
    });
    const link = await create([item], agent);
    const publicPath = '/api/public/inventory-client-links/' + link.id;
    expect((await req().get(publicPath).expect(200)).body.properties).toHaveLength(1);
    await db.inventoryDetailAccess.update({ where: { id: grant.id }, data: { status: 'REJECTED' } });
    expect((await req().get(publicPath).expect(200)).body.properties).toEqual([]);
    await db.inventoryDetailAccess.update({ where: { id: grant.id }, data: { status: 'APPROVED', expiresAt: new Date(Date.now() - 1000) } });
    expect((await req().get(publicPath).expect(200)).body.properties).toEqual([]);
    expect((await db.user.findUniqueOrThrow({ where: { id: agent.id } })).role).toBe('BROKER_AGENT');
    const own = await property();
    const firmLink = await create([own]);
    await db.organization.update({ where: { id: org }, data: { status: 'SUSPENDED' } });
    await req()
      .get('/api/public/inventory-client-links/' + firmLink.id)
      .expect(404);
    await db.organization.update({ where: { id: org }, data: { status: 'ACTIVE' } });
  });

  it('checks video range requests through the same current collection and approval scope', async () => {
    let item = await property();
    const source = 'https://media.e2e.test/reviewed-video.mp4';
    item = await db.inventoryItem.update({ where: { id: item.id }, data: { videoUrls: [source] } });
    const id = randomUUID(),
      videoBytes = Buffer.from('isolated approved rendition byte-range fixture');
    await db.inventoryHalfMedia.create({
      data: { id, inventoryId: item.id, sourceUrl: source, kind: 'VIDEO', privacyRevision: item.privacyRevision, approvedById: admin.id },
    });
    await app.get(LocalStorageService).store(
      'rendition/halfmedia/200001/' +
        createHash('sha256')
          .update('v1:' + id)
          .digest('hex')
          .slice(0, 20),
      'video/mp4',
      videoBytes,
      true,
    );
    const link = await create([item], agent, { mediaMode: 'VIDEOS' });
    const path = '/api/public/inventory-client-links/' + link.id + '/media/' + id + '.mp4';
    await req()
      .get(path)
      .set('Range', 'bytes=0-9')
      .expect(206)
      .expect('Content-Range', 'bytes 0-9/' + videoBytes.length);
    await req().get(path).set('Range', 'bytes=99999-').expect(416);
    await db.inventoryHalfMedia.update({ where: { id }, data: { revokedAt: new Date() } });
    await req().get(path).set('Range', 'bytes=0-9').expect(404);
  });
});
