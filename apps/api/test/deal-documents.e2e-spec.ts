import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { defaultModulePolicies } from '@brokeriq/shared';
const mediaRoot = mkdtempSync(join(tmpdir(), 'brokeriq-deal-documents-'));
process.env.MEDIA_ROOT = mediaRoot;
const { AppModule } = require('../src/app.module');
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { ModulesService } from '../src/core/features/modules.service';
import { MailService } from '../src/core/mail/mail.service';
import { delegatedEndpoint } from '../src/common/guards/delegated-access';

/** Real HTTP authorization, PostgreSQL row locks, and encrypted immutable files; no provider sends. */
describe('Deal documents and inventory links (isolated PostgreSQL)', () => {
  let app: INestApplication,
    db: PrismaService,
    orgId: string,
    foreignId: string,
    leadId: string,
    propertyId: string,
    otherPropertyId: string,
    foreignPropertyId: string;
  let pdf: Buffer;
  const uid = randomUUID(),
    actors: Record<string, { id: string; token: string }> = {};
  const http = () => request(app.getHttpServer());
  const auth = (who = 'admin') => ({ Authorization: 'Bearer ' + actors[who].token });
  const path = (id: string) => '/api/deals/' + id + '/documents';
  const deal = async (inventoryId: string | null = propertyId) =>
    db.deal.create({ data: { organizationId: orgId, leadId, inventoryId, agentId: actors.agent.id, title: 'Document regression ' + uid, dealValue: 25000 } });
  async function grant(mode = 'FULL', expiresAt: Date | null = null) {
    await db.inventoryDetailAccess.upsert({
      where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } },
      create: { inventoryId: propertyId, agentId: actors.agent.id, status: 'APPROVED', accessMode: mode, expiresAt },
      update: { status: 'APPROVED', accessMode: mode, expiresAt },
    });
  }
  async function upload(id: string, who = 'admin', contentType = 'application/pdf', bytes = pdf) {
    const signed = (
      await http()
        .post(path(id) + '/upload')
        .set(auth(who))
        .send({ contentType })
        .expect(201)
    ).body;
    const token = new URL(signed.uploadUrl).pathname.split('/').pop();
    await http()
      .put('/api/media/upload/' + token)
      .set('Content-Type', contentType)
      .send(bytes)
      .expect(200);
    return { signed, token };
  }
  async function document(id: string, extra: Record<string, unknown> = {}) {
    const { signed } = await upload(id);
    return (
      await http()
        .post(path(id))
        .set(auth())
        .send({ title: 'Owner agreement', documentKey: signed.documentKey, idempotencyKey: randomUUID(), ...extra })
        .expect(201)
    ).body;
  }
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({ trySendTemplate: async () => false })
      .compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    jest
      .spyOn(app.get(ModulesService), 'all')
      .mockResolvedValue({ ...defaultModulePolicies(), deals: { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'] } });
    orgId = (await db.organization.create({ data: { name: 'Isolated document firm', slug: 'deal-docs-' + uid } })).id;
    foreignId = (await db.organization.create({ data: { name: 'Other isolated document firm', slug: 'foreign-deal-docs-' + uid } })).id;
    for (const [who, role, organizationId, grants] of [
      ['admin', 'BROKER_ADMIN', orgId, []],
      ['agent', 'BROKER_AGENT', orgId, []],
      ['peer', 'BROKER_AGENT', orgId, []],
      ['foreign', 'BROKER_ADMIN', foreignId, []],
      ['viewer', 'SUB_BROKER_ADMIN', orgId, ['deals:view']],
      ['editor', 'SUB_BROKER_ADMIN', orgId, ['deals:view', 'deals:edit']],
    ] as const) {
      const user = await db.user.create({
        data: { name: who, role, organizationId, delegatedPermissions: [...grants], email: who + '.deal-docs.' + uid + '@e2e.test' },
        include: { organization: true },
      });
      actors[who] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    leadId = (await db.lead.create({ data: { organizationId: orgId, name: 'Document client', phone: '+919123456780', assignedToId: actors.agent.id } })).id;
    const makeProperty = async (organizationId: string) =>
      db.inventoryItem.create({
        data: {
          organizationId,
          createdById: actors[organizationId === orgId ? 'admin' : 'foreign'].id,
          sector: '46',
          propertyType: 'APARTMENT',
          unitLabel: 'PRIVATE-813',
          houseNo: '813',
          ownerPhone: '+919123456781',
          ownerName: 'Private owner',
          floor: 'Private floor',
          status: 'ACTIVE',
          availability: 'AVAILABLE',
          verificationStatus: 'VERIFIED',
          directoryMonth: '2026-12',
        },
      });
    propertyId = (await makeProperty(orgId)).id;
    otherPropertyId = (await makeProperty(orgId)).id;
    foreignPropertyId = (await makeProperty(foreignId)).id;
    pdf = await new Promise<Buffer>((resolve) => {
      const doc = new PDFDocument();
      const chunks: Buffer[] = [];
      doc.on('data', (b: Buffer) => chunks.push(b));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.text('Isolated private agreement evidence');
      doc.addPage().text('Retained version page two');
      doc.end();
    });
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
    await rm(mediaRoot, { recursive: true, force: true });
  });
  it('maps document and inventory-picker routes to existing deals grants', () => {
    expect(delegatedEndpoint('/deals/property-options', 'GET')).toEqual({ module: 'deals', actions: ['view'] });
    expect(delegatedEndpoint('/deals/:id/documents/:documentid/preview', 'GET')).toEqual({ module: 'deals', actions: ['view'] });
    for (const endpoint of ['/deals/:id/documents', '/deals/:id/documents/upload'])
      expect(delegatedEndpoint(endpoint, 'POST')).toEqual({ module: 'deals', actions: ['view', 'edit'] });
  });
  it('links actual scoped inventory without creating a listing or changing its owner/status', async () => {
    const before = await db.inventoryItem.findUniqueOrThrow({ where: { id: propertyId } }),
      listings = await db.listing.count();
    const create = (inventoryId: string) =>
      http().post('/api/deals').set(auth()).send({ leadId, inventoryId, title: 'Inventory linked deal', dealValue: 25000 });
    await create(foreignPropertyId).expect(404);
    await create('missing-property').expect(404);
    const created = (await create(propertyId).expect(201)).body;
    expect(created.inventoryId).toBe(propertyId);
    expect(await db.listing.count()).toBe(listings);
    expect(await db.inventoryItem.findUniqueOrThrow({ where: { id: propertyId } })).toEqual(before);
    const rows = (await http().get('/api/deals').set(auth()).expect(200)).body;
    expect(rows.find((d: any) => d.id === created.id).inventory).toMatchObject({ id: propertyId, unitLabel: 'PRIVATE-813' });
    await http()
      .patch('/api/deals/' + created.id)
      .set(auth())
      .send({ inventoryId: otherPropertyId })
      .expect(200);
    await http()
      .patch('/api/deals/' + created.id)
      .set(auth())
      .send({ inventoryId: null })
      .expect(200);
  });
  it('rejects listing-only relinks that would mismatch an existing inventory link, allowing explicit unlink', async () => {
    const locality = await db.locality.create({ data: { name: 'Isolated document locality', slug: 'doc-locality-' + uid, latitude: 28.4, longitude: 77.1 } });
    const listing = async (label: string) =>
      db.listing.create({
        data: {
          organizationId: orgId,
          localityId: locality.id,
          postedById: actors.admin.id,
          slug: 'doc-' + label + '-' + uid,
          title: 'Document property ' + label,
          purpose: 'RENT',
          category: 'RESIDENTIAL',
          propertyType: 'APARTMENT',
          price: 25000,
          postedByType: 'BROKER',
        },
      });
    const a = await listing('a'),
      b = await listing('b');
    await db.inventoryItem.update({ where: { id: propertyId }, data: { publishedListingId: a.id } });
    const d = await deal();
    await db.deal.update({ where: { id: d.id }, data: { listingId: a.id } });
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth())
      .send({ listingId: b.id })
      .expect(400);
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth())
      .send({ listingId: b.id, status: 'CANCELLED' })
      .expect(400);
    expect(await db.deal.findUniqueOrThrow({ where: { id: d.id } })).toMatchObject({ inventoryId: propertyId, listingId: a.id, status: 'OPEN' });
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth())
      .send({ inventoryId: null, listingId: b.id })
      .expect(200);
    await db.inventoryItem.update({ where: { id: propertyId }, data: { publishedListingId: null } });
    // Publication links share one propertyCode; restore this isolated test's earlier listing before reusing the property.
    await db.listing.update({ where: { id: a.id }, data: { propertyCode: a.propertyCode } });
  });
  it('masks Half inventory options and never searches or exposes private address/contact fields', async () => {
    await grant('HALF');
    const result = (await http().get('/api/deals/property-options?pageSize=1').set(auth('agent')).expect(200)).body;
    expect(result.items).toHaveLength(1);
    expect(result).toMatchObject({ page: 1, total: 2, totalPages: 2 });
    for (const item of result.items) {
      expect(item.unitLabel).toBeNull();
      expect(item.floor).toBeNull();
      expect(item.ownerPhone).toBeUndefined();
      expect(item.houseNo).toBeUndefined();
    }
    const search = (await http().get('/api/deals/property-options?search=PRIVATE-813').set(auth('agent')).expect(200)).body;
    expect(search.total).toBe(0);
    await http().get('/api/deals/property-options').set(auth('viewer')).expect(403);
  });
  it('keeps immutable, private originals and all versions with scoped PDF-page previews', async () => {
    await grant();
    const d = await deal(),
      first = await document(d.id);
    const { signed, token } = await upload(d.id);
    const input = { title: 'Reviewed agreement', documentKey: signed.documentKey, replacesId: first.id, idempotencyKey: randomUUID() };
    const [a, b] = await Promise.all([http().post(path(d.id)).set(auth()).send(input), http().post(path(d.id)).set(auth()).send(input)]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.id).toBe(b.body.id);
    expect(a.body).toMatchObject({ version: 2, documentId: first.documentId, supersedesId: first.id });
    const history = (await http().get(path(d.id)).set(auth('agent')).expect(200)).body;
    expect(history.items.map((r: any) => r.version)).toEqual([2, 1]);
    const raw = await http()
      .get('/api' + first.previewUrl)
      .set(auth('agent'))
      .expect(200);
    expect(raw.headers['cache-control']).toBe('private, no-store');
    expect(raw.body.equals(pdf)).toBe(true);
    const page = (
      await http()
        .get('/api' + a.body.previewUrl + '?render=page&page=2')
        .set(auth('agent'))
        .expect(200)
    ).body;
    expect(page).toMatchObject({ page: 2, pages: 2, contentType: 'image/png' });
    await http()
      .put('/api/media/upload/' + token)
      .set('Content-Type', 'application/pdf')
      .send(Buffer.from('%PDF-1.4 replacement'))
      .expect(409);
    await http()
      .get('/api/media/f/' + signed.documentKey)
      .expect(404);
    await http()
      .get('/api' + first.previewUrl)
      .expect(401);
    for (const who of ['peer', 'foreign']) {
      await http().get(path(d.id)).set(auth(who)).expect(404);
      await http()
        .get('/api' + first.previewUrl)
        .set(auth(who))
        .expect(404);
    }
    await http()
      .post(path(d.id) + '/upload')
      .set(auth('viewer'))
      .send({ contentType: 'application/pdf' })
      .expect(403);
    expect(await db.auditLog.count({ where: { entityId: d.id, action: 'deal.document.version' } })).toBe(2);
    await http()
      .delete('/api/deals/' + d.id)
      .set(auth())
      .expect(409);
  });
  it('preserves exact original PNG evidence, accepts identical PUT retry, and rejects replacement bytes', async () => {
    const d = await deal(),
      png = await sharp({ create: { width: 24, height: 18, channels: 3, background: '#31a467' } })
        .png()
        .toBuffer();
    const { signed, token } = await upload(d.id, 'admin', 'image/png', png);
    await http()
      .put('/api/media/upload/' + token)
      .set('Content-Type', 'image/png')
      .send(png)
      .expect(200);
    const saved = (
      await http()
        .post(path(d.id))
        .set(auth())
        .send({ title: 'Original image evidence', documentKey: signed.documentKey, idempotencyKey: randomUUID() })
        .expect(201)
    ).body;
    expect(saved).toMatchObject({ contentType: 'image/png', bytes: png.length });
    const preview = await http()
      .get('/api' + saved.previewUrl)
      .set(auth())
      .expect(200);
    expect(preview.headers['content-type']).toContain('image/png');
    expect(preview.body.equals(png)).toBe(true);
    const different = await sharp({ create: { width: 24, height: 18, channels: 3, background: '#b4519d' } })
      .png()
      .toBuffer();
    await http()
      .put('/api/media/upload/' + token)
      .set('Content-Type', 'image/png')
      .send(different)
      .expect(409);
    const after = await http()
      .get('/api' + saved.previewUrl)
      .set(auth())
      .expect(200);
    expect(after.body.equals(png)).toBe(true);
  });
  it('blocks Half, expired and revoked access for metadata, new uploads and saved bytes even when assigned', async () => {
    await grant();
    const d = await deal(),
      doc = await document(d.id);
    await db.inventoryItem.update({ where: { id: propertyId }, data: { assignedToId: actors.agent.id } });
    await grant('HALF');
    for (const endpoint of [path(d.id), '/api' + doc.previewUrl]) await http().get(endpoint).set(auth('agent')).expect(403);
    await http()
      .post(path(d.id) + '/upload')
      .set(auth('agent'))
      .send({ contentType: 'application/pdf' })
      .expect(403);
    await db.inventoryItem.update({ where: { id: propertyId }, data: { assignedToId: null } });
    await grant('FULL', new Date(Date.now() - 60000));
    await http()
      .get('/api' + doc.previewUrl)
      .set(auth('agent'))
      .expect(403);
    await grant('FULL');
    await http()
      .get('/api' + doc.previewUrl)
      .set(auth('agent'))
      .expect(200);
    await db.inventoryDetailAccess.update({
      where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } },
      data: { status: 'REVOKED' },
    });
    await http()
      .get('/api' + doc.previewUrl)
      .set(auth('agent'))
      .expect(403);
  });
  it('retains original property privacy after clearing/relinking the deal and replacing the document', async () => {
    await grant();
    const d = await deal(),
      first = await document(d.id);
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth())
      .send({ inventoryId: null })
      .expect(200);
    await grant('HALF');
    await http().get(path(d.id)).set(auth('agent')).expect(403);
    await http()
      .get('/api' + first.previewUrl)
      .set(auth('agent'))
      .expect(403);
    // An admin replacement retains the original scope even after clearing the current link.
    const replacement = await document(d.id, { replacesId: first.id });
    expect(replacement.version).toBe(2);
    expect((await db.dealDocument.findUniqueOrThrow({ where: { id: replacement.id } })).inventoryScopeIds).toContain(propertyId);
    await http()
      .get('/api' + replacement.previewUrl)
      .set(auth('agent'))
      .expect(403);
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth())
      .send({ inventoryId: otherPropertyId })
      .expect(200);
    await http()
      .get('/api' + replacement.previewUrl)
      .set(auth('agent'))
      .expect(403);
  });
  it('masks linked free text and preserves originals across legacy echoes, unlink and relink without blocking collections', async () => {
    await grant('HALF');
    const d = await deal();
    const title = 'Owner house 813 phone +919123456781',
      notes = 'Private owner WhatsApp +919123456781, unit 813';
    await db.deal.update({ where: { id: d.id }, data: { title, notes } });
    const find = async () => {
      const rows = (await http().get('/api/deals').set(auth('agent')).expect(200)).body;
      return rows.find((row: any) => row.id === d.id);
    };
    const masked = await find();
    expect(masked).toMatchObject({ notes: null, privacyRestricted: true, maskedFields: ['title', 'notes'] });
    expect(masked.privacyInventoryIds).toBeUndefined();
    expect(JSON.stringify(masked)).not.toContain('+919123456781');
    expect(masked.title).not.toBe(title);
    const echo = (
      await http()
        .patch('/api/deals/' + d.id)
        .set(auth('agent'))
        .send({ title: masked.title, notes: null, commissionReceived: 321 })
        .expect(200)
    ).body;
    expect(echo).toMatchObject({ notes: null, commissionReceived: 321, privacyRestricted: true });
    expect(await db.deal.findUniqueOrThrow({ where: { id: d.id } })).toMatchObject({ title, notes, commissionReceived: 321 });
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth('agent'))
      .send({ inventoryId: null, listingId: null })
      .expect(200);
    expect(await find()).toMatchObject({ notes: null, privacyRestricted: true });
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).privacyInventoryIds).toContain(propertyId);
    // A new Full property never replaces the original property's privacy provenance.
    await db.inventoryDetailAccess.upsert({
      where: { inventoryId_agentId: { inventoryId: otherPropertyId, agentId: actors.agent.id } },
      create: { inventoryId: otherPropertyId, agentId: actors.agent.id, status: 'APPROVED', accessMode: 'FULL' },
      update: { status: 'APPROVED', accessMode: 'FULL' },
    });
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth('agent'))
      .send({ inventoryId: otherPropertyId, notes: 'Would overwrite private original' })
      .expect(200);
    expect(await find()).toMatchObject({ notes: null, privacyRestricted: true });
    expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).notes).toBe(notes);
    await grant('FULL');
    expect(await find()).toMatchObject({ title, notes, commissionReceived: 321 });
  });
  it('also masks legacy Listing-linked text and slug and retains its scope when the listing is cleared', async () => {
    const locality = await db.locality.create({
      data: { name: 'Legacy document locality', slug: 'doc-legacy-locality-' + uid, latitude: 28.4, longitude: 77.1 },
    });
    const listing = await db.listing.create({
      data: {
        organizationId: orgId,
        localityId: locality.id,
        postedById: actors.admin.id,
        slug: 'private-house-813-' + uid,
        title: 'House 813 owner +919123456781',
        purpose: 'RENT',
        category: 'RESIDENTIAL',
        propertyType: 'APARTMENT',
        price: 25000,
        postedByType: 'BROKER',
      },
    });
    await db.inventoryItem.update({ where: { id: propertyId }, data: { publishedListingId: listing.id } });
    await grant('HALF');
    const d = await deal(null);
    await db.deal.update({ where: { id: d.id }, data: { listingId: listing.id, notes: 'Owner +919123456781' } });
    const rows = (await http().get('/api/deals').set(auth('agent')).expect(200)).body,
      masked = rows.find((row: any) => row.id === d.id);
    expect(masked.listing.slug).toBeNull();
    expect(masked.listing.title).not.toContain('813');
    expect(masked.notes).toBeNull();
    expect(JSON.stringify(masked)).not.toContain('+919123456781');
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth('agent'))
      .send({ listingId: null, notes: null })
      .expect(200);
    const saved = await db.deal.findUniqueOrThrow({ where: { id: d.id } });
    expect(saved.privacyInventoryIds).toContain(propertyId);
    expect(saved.notes).toBe('Owner +919123456781');
    await db.inventoryItem.update({ where: { id: propertyId }, data: { publishedListingId: null } });
  });
  it('rejects stale, cross-deal, conflicting retry and competing replacement writes without losing versions', async () => {
    await grant();
    const d = await deal(),
      first = await document(d.id),
      other = await deal(null);
    const one = await upload(d.id),
      two = await upload(d.id);
    const history = (await http().get(path(d.id)).set(auth()).expect(200)).body;
    await http()
      .patch('/api/deals/' + d.id)
      .set(auth())
      .send({ notes: 'Newer server edit' })
      .expect(200);
    await http()
      .post(path(d.id))
      .set(auth())
      .send({ title: 'Stale attachment', documentKey: one.signed.documentKey, idempotencyKey: randomUUID(), expectedDealUpdatedAt: history.dealUpdatedAt })
      .expect(409);
    await http()
      .post(path(other.id))
      .set(auth())
      .send({ title: 'Wrong deal attachment', documentKey: one.signed.documentKey, idempotencyKey: randomUUID() })
      .expect(400);
    const results = await Promise.all(
      [one, two].map(({ signed }) =>
        http().post(path(d.id)).set(auth()).send({ title: 'Replacement', documentKey: signed.documentKey, replacesId: first.id, idempotencyKey: randomUUID() }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.dealDocument.count({ where: { dealId: d.id } })).toBe(2);
    const saved = results.find((r) => r.status === 201)!.body;
    const row = await db.dealDocument.findUniqueOrThrow({ where: { id: saved.id } });
    await http()
      .post(path(d.id))
      .set(auth())
      .send({ title: 'Changed retry title', documentKey: row.documentKey, replacesId: first.id, idempotencyKey: row.idempotencyKey })
      .expect(409);
  });
  it('rolls back document metadata and deal revision if audit persistence fails, keeping the uploaded original', async () => {
    const d = await deal(),
      { signed } = await upload(d.id),
      before = await db.deal.findUniqueOrThrow({ where: { id: d.id } }),
      trigger = 'doc_failure_' + uid.replaceAll('-', '');
    try {
      await db.$executeRawUnsafe(
        `CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."entityId"='${d.id}' AND NEW.action='deal.document.version' THEN RAISE EXCEPTION 'Isolated document audit failure'; END IF; RETURN NEW; END; $$`,
      );
      await db.$executeRawUnsafe(`CREATE TRIGGER "${trigger}" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`);
      await http().post(path(d.id)).set(auth()).send({ title: 'Atomic attachment', documentKey: signed.documentKey, idempotencyKey: randomUUID() }).expect(500);
      expect(await db.dealDocument.count({ where: { dealId: d.id } })).toBe(0);
      expect((await db.deal.findUniqueOrThrow({ where: { id: d.id } })).updatedAt).toEqual(before.updatedAt);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON "AuditLog"`);
      await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${trigger}"()`);
    }
    // The immutable original remains available for a deliberate retry.
    await http().post(path(d.id)).set(auth()).send({ title: 'Atomic attachment', documentKey: signed.documentKey, idempotencyKey: randomUUID() }).expect(201);
  });
});
