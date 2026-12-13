import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { inventoryMonth } from '@brokeriq/shared';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';

describe('Internal manual property grades', () => {
  let app: INestApplication, db: PrismaService, agentId: string;
  const tokens: Record<string, string> = {};
  const uid = randomUUID();
  const h = (actor = 'admin') => ({ Authorization: 'Bearer ' + tokens[actor] });
  const api = () => request(app.getHttpServer());
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    const firm = await db.organization.create({ data: { name: 'Isolated grade verification', slug: 'grade-' + uid } });
    const other = await db.organization.create({ data: { name: 'Isolated grade boundary', slug: 'grade-other-' + uid } });
    for (const [name, role, organizationId, grants] of [
      ['admin', 'BROKER_ADMIN', firm.id, []],
      ['agent', 'BROKER_AGENT', firm.id, []],
      ['owner', 'PROPERTY_OWNER', firm.id, []],
      ['editor', 'SUB_BROKER_ADMIN', firm.id, ['inventory:view', 'inventory:edit']],
      ['reader', 'SUB_BROKER_ADMIN', firm.id, ['inventory:view']],
      ['foreign', 'BROKER_ADMIN', other.id, []],
    ] as const) {
      const user = await db.user.create({
        data: { name, role, organizationId, delegatedPermissions: [...grants], email: `${name}.grade.${uid}@e2e.test` },
        include: { organization: true },
      });
      tokens[name] = (await app.get(AuthService).issue(user)).accessToken;
      if (name === 'agent') agentId = user.id;
    }
  });
  afterAll(async () => {
    await app?.close();
  });

  it('maps old records on read and filters without modifying them or grading ungraded records', async () => {
    const created = (
      await api()
        .post('/api/inventory')
        .set(h())
        .send({ sector: 'Sector 45', notes: 'Original grade facts', details: { propertyAge: 2 } })
        .expect(201)
    ).body;
    await db.inventoryItem.update({ where: { id: created.id }, data: { details: { propertyGrade: 'Grade 1—Luxury', propertyAge: 2 } } });
    const read = (
      await api()
        .get('/api/inventory/' + created.id)
        .set(h())
        .expect(200)
    ).body;
    expect(read.details).toMatchObject({ propertyGrade: 'A—Luxury', propertyAge: 2 });
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: created.id } })).details).toMatchObject({ propertyGrade: 'Grade 1—Luxury' });
    for (const grade of ['A—Luxury', 'Grade 1—Luxury']) {
      const found = (
        await api()
          .get('/api/inventory')
          .query({ search: 'Original grade facts', detailFilters: JSON.stringify({ propertyGrade: grade }) })
          .set(h())
          .expect(200)
      ).body;
      expect(found.items.some((item: any) => item.id === created.id)).toBe(true);
    }
    const ungraded = (await api().post('/api/inventory').set(h()).send({ sector: 'Sector 45' }).expect(201)).body;
    expect(ungraded.details?.propertyGrade).toBeUndefined();
  });

  it('edits only grade, preserves private fields and rejects stale, foreign and unassigned permissions', async () => {
    const original = (
      await api()
        .post('/api/inventory')
        .set(h())
        .send({
          sector: 'Sector 45',
          houseNo: 'Private grade property',
          ownerPhone: '9999999999',
          notes: 'Keep note',
          assignedToId: agentId,
          details: { propertyAge: 2, tenantTypes: ['FAMILY'] },
        })
        .expect(201)
    ).body;
    const updated = (
      await api()
        .patch('/api/inventory/' + original.id + '/grade')
        .set(h('editor'))
        .send({ grade: 'A+—Ultra Luxury', expectedRevision: original.revision })
        .expect(200)
    ).body;
    expect(updated).toMatchObject({ houseNo: original.houseNo, ownerPhone: original.ownerPhone, notes: original.notes });
    expect(updated.details).toMatchObject({ propertyGrade: 'A+—Ultra Luxury', propertyAge: 2, tenantTypes: ['FAMILY'] });
    expect(updated.revision).toBe(original.revision + 1);
    await api()
      .patch('/api/inventory/' + original.id + '/grade')
      .set(h())
      .send({ grade: 'D—Economy', expectedRevision: original.revision })
      .expect(409);
    for (const actor of ['agent', 'reader'])
      await api()
        .patch('/api/inventory/' + original.id + '/grade')
        .set(h(actor))
        .send({ grade: 'D—Economy', expectedRevision: updated.revision })
        .expect(403);
    await api()
      .patch('/api/inventory/' + original.id + '/grade')
      .set(h('foreign'))
      .send({ grade: 'D—Economy', expectedRevision: updated.revision })
      .expect(404);
    await api()
      .patch('/api/inventory/' + original.id + '/grade')
      .set(h())
      .send({ grade: 'D—Economy', expectedRevision: updated.revision, notes: 'Injected' })
      .expect(400);
    await api()
      .patch('/api/inventory/' + original.id)
      .set(h('agent'))
      .send({ details: { propertyGrade: 'D—Economy' }, expectedRevision: updated.revision })
      .expect(403);
    const agentEdit = (
      await api()
        .patch('/api/inventory/' + original.id)
        .set(h('agent'))
        .send({ notes: 'Existing allowed Agent edit', details: { propertyGrade: 'A+—Ultra Luxury' }, expectedRevision: updated.revision })
        .expect(200)
    ).body;
    expect(agentEdit.details.propertyGrade).toBe('A+—Ultra Luxury');
    const client = (
      await api()
        .get('/api/inventory/' + original.id)
        .set(h('agent'))
        .expect(200)
    ).body;
    expect(client.details.propertyGrade).toBe('A+—Ultra Luxury');
    const legacyEcho = (
      await api()
        .patch('/api/inventory/' + original.id)
        .set(h())
        .send({ notes: 'Old client unrelated edit', details: { propertyGrade: null }, expectedRevision: client.revision })
        .expect(200)
    ).body;
    expect(legacyEcho.details.propertyGrade).toBe('A+—Ultra Luxury');
    const cleared = (
      await api()
        .patch('/api/inventory/' + original.id + '/grade')
        .set(h())
        .send({ grade: null, expectedRevision: legacyEcho.revision })
        .expect(200)
    ).body;
    expect(cleared.details.propertyGrade).toBeNull();
    expect(cleared.notes).toBe('Old client unrelated edit');
  });

  it('keeps a linked public listing active for internal grade edits and hides grades from the linked Owner', async () => {
    const actor = await db.user.findFirstOrThrow({ where: { email: `admin.grade.${uid}@e2e.test` } });
    const owner = await db.user.findFirstOrThrow({ where: { email: `owner.grade.${uid}@e2e.test` } });
    const item = (
      await api()
        .post('/api/inventory')
        .set(h())
        .send({
          houseNo: 'Grade publication',
          sector: 'Sector 45',
          purpose: 'RENT',
          category: 'RESIDENTIAL',
          propertyType: 'APARTMENT',
          floor: '2nd',
          roomKind: 'BHK',
          bhk: 2,
          area: 1200,
          areaUnit: 'SQ_FT',
          furnishing: 'FULLY_FURNISHED',
          monthlyRent: 40000,
          directoryMonth: inventoryMonth(),
        })
        .expect(201)
    ).body;
    const locality = await db.locality.findFirstOrThrow({ where: { isActive: true } });
    const listing = await db.listing.create({
      data: {
        title: 'Isolated published grade verification',
        slug: 'grade-publication-' + uid,
        purpose: 'RENT',
        category: 'RESIDENTIAL',
        propertyType: 'APARTMENT',
        price: 40000,
        status: 'ACTIVE',
        localityId: locality.id,
        postedByType: 'BROKER',
        postedById: actor.id,
        organizationId: actor.organizationId,
      },
    });
    await db.inventoryItem.update({ where: { id: item.id }, data: { publishedListingId: listing.id, isPublished: true, ownerUserId: owner.id } });
    const graded = (
      await api()
        .patch('/api/inventory/' + item.id + '/grade')
        .set(h())
        .send({ grade: 'A—Luxury', expectedRevision: item.revision })
        .expect(200)
    ).body;
    expect((await db.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('ACTIVE');
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).isPublished).toBe(true);
    const ownerView = (
      await api()
        .get('/api/owner/properties/' + item.id)
        .set(h('owner'))
        .expect(200)
    ).body;
    expect(JSON.stringify(ownerView)).not.toContain('propertyGrade');
    await api()
      .patch('/api/inventory/' + item.id + '/grade')
      .set(h())
      .send({ grade: null, expectedRevision: graded.revision })
      .expect(200);
    expect((await db.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('ACTIVE');
  });
  it('prevents Agent assignment of a grade through create and batched Survey imports', async () => {
    await api()
      .post('/api/inventory')
      .set(h('agent'))
      .send({ sector: 'Sector 45', details: { propertyGrade: 'D—Economy' } })
      .expect(403);
    await api()
      .post('/api/inventory')
      .set(h('agent'))
      .send({ survey: true, incompleteConfirmed: true, details: { propertyGrade: 'Grade 1—Luxury' } })
      .expect(403);
    await api()
      .post('/api/inventory/bulk')
      .set(h('agent'))
      .send({ items: [{ survey: true, incompleteConfirmed: true, details: { propertyGrade: 'D—Economy' } }] })
      .expect(403);
    await api()
      .post('/api/inventory')
      .set(h())
      .send({ sector: 'Sector 45', details: { propertyGrade: 'unknown' } })
      .expect(400);
  });
});
