import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { inventoryDate, inventoryMonth, inventoryMonthLabel } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { JobsService } from '../src/core/jobs/jobs.service';

describe('Inventory directories, reviewed capture and visit directions', () => {
  let app: INestApplication;
  let db: PrismaService;
  let firmId: string;
  let agentId: string;
  let admin: string;
  let agent: string;
  let delegate: string;
  let outsider: string;
  let otherAgent: string;
  const stamp = Date.now().toString(36);
  const headers = (token = admin) => ({ Authorization: 'Bearer ' + token });
  const api = () => request(app.getHttpServer());
  const unit = {
    sector: 'Sector 45',
    houseNo: '384',
    purpose: 'RENT',
    category: 'RESIDENTIAL',
    propertyType: 'APARTMENT',
    bhk: 2,
    roomKind: 'BHK',
    furnishing: 'SEMI_FURNISHED',
    area: 1000,
    areaUnit: 'SQ_FT',
    monthlyRent: 32000,
  };
  const directionsUrl = 'https://www.google.com/maps/dir/?api=1&destination=28.45%2C77.07';

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    firmId = (await db.organization.create({ data: { name: 'Inventory e2e firm', slug: 'inventory-folders-' + stamp } })).id;
    const secondFirm = await db.organization.create({ data: { name: 'External e2e firm', slug: 'outside-folders-' + stamp } });
    const actors = [
      { name: 'admin', role: 'BROKER_ADMIN', organizationId: firmId },
      { name: 'agent', role: 'BROKER_AGENT', organizationId: firmId },
      { name: 'other-agent', role: 'BROKER_AGENT', organizationId: firmId },
      {
        name: 'delegate',
        role: 'SUB_BROKER_ADMIN',
        organizationId: firmId,
        delegatedPermissions: ['today:view', 'inventory:view', 'inventory:edit', 'inventory:create', 'inbox:view', 'inbox:approve', 'leads:view'],
      },
      { name: 'outside', role: 'BROKER_ADMIN', organizationId: secondFirm.id },
    ] as const;
    for (const { name, ...actor } of actors) {
      const user = await db.user.create({
        data: {
          ...actor,
          name,
          email: `${name}.folders.${stamp}@e2e.test`,
          delegatedPermissions: 'delegatedPermissions' in actor ? [...actor.delegatedPermissions] : [],
        },
        include: { organization: true },
      });
      const token = (await app.get(AuthService).issue(user)).accessToken;
      if (name === 'admin') admin = token;
      else if (name === 'agent') {
        agent = token;
        agentId = user.id;
      } else if (name === 'other-agent') otherAgent = token;
      else if (name === 'delegate') delegate = token;
      else outsider = token;
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it('exposes firm-only available aggregates even without inventory grants and preserves detail restrictions', async () => {
    const body = { ...unit, houseNo: 'Overview fixture', directoryMonth: inventoryMonth(), photoUrls: ['https://media.example/overview.jpg'] };
    const item = (await api().post('/api/inventory').set(headers()).send(body).expect(201)).body;
    const limited = await db.user.create({
      data: {
        name: 'Limited overview member',
        email: `overview.${stamp}@e2e.test`,
        role: 'SUB_BROKER_ADMIN',
        organizationId: firmId,
        delegatedPermissions: [],
      },
      include: { organization: true },
    });
    const token = (await app.get(AuthService).issue(limited)).accessToken;
    for (const actor of [admin, agent, token]) {
      const response = await api().get('/api/broker/inventory-overview').set(headers(actor)).expect(200);
      expect(response.body.cells.find((c: any) => c.sector === 'Sector 45').count).toBeGreaterThanOrEqual(1);
      const encoded = JSON.stringify(response.body);
      for (const field of ['houseNo', 'ownerPhone', 'photoUrls', 'assignedToId', 'address', 'contacts']) expect(encoded).not.toContain(field);
      expect(encoded).not.toContain(item.id);
      // A supplied organization parameter cannot select another firm's stock.
      const ignored = await api().get('/api/broker/inventory-overview?organizationId=other-firm').set(headers(actor)).expect(200);
      expect(ignored.body.cells).toEqual(response.body.cells);
    }
    await api()
      .get('/api/inventory/' + item.id)
      .set(headers(token))
      .expect(403);
    const affordable = await api().get('/api/broker/inventory-overview?minBudget=31000&maxBudget=33000').set(headers(token)).expect(200);
    expect(affordable.body.cells.reduce((sum: number, cell: any) => sum + cell.count, 0)).toBe(1);
    const physicallyFiltered = await api()
      .get('/api/broker/inventory-overview?propertyType=APARTMENT&furnishing=SEMI_FURNISHED&minArea=900&maxArea=1100&areaUnit=SQ_FT')
      .set(headers(token))
      .expect(200);
    expect(physicallyFiltered.body.cells.reduce((sum: number, cell: any) => sum + cell.count, 0)).toBe(1);
    const wrongFurnishing = await api().get('/api/broker/inventory-overview?furnishing=UNFURNISHED').set(headers(token)).expect(200);
    expect(wrongFurnishing.body.cells).toEqual([]);
    const excluded = await api().get('/api/broker/inventory-overview?maxBudget=31000').set(headers(token)).expect(200);
    expect(excluded.body.cells).toEqual([]);
    await api().get('/api/broker/inventory-overview?minBudget=invalid').set(headers(token)).expect(400);
    await api().get('/api/broker/inventory-overview').expect(401);
    const external = await api().get('/api/broker/inventory-overview').set(headers(outsider)).expect(200);
    expect(external.body.cells).toEqual([]);
    await api()
      .patch('/api/inventory/' + item.id)
      .set(headers())
      .send({ expectedRevision: item.revision, purpose: 'SALE', category: 'COMMERCIAL', totalSalePrice: 5000000, monthlyRent: null, rent: null })
      .expect(200);
    const moved = (
      await api()
        .get('/api/inventory/' + item.id)
        .set(headers())
        .expect(200)
    ).body;
    expect(moved.id).toBe(item.id);
    expect(moved.photoUrls.length).toBe(1);
    expect(moved.sector).toBe(item.sector);
    expect(moved.purpose).toBe('SALE');
    expect(moved.category).toBe('COMMERCIAL');
    await api()
      .patch('/api/inventory/' + item.id)
      .set(headers())
      .send({ expectedRevision: item.revision, purpose: 'RENT' })
      .expect(409);
    await db.inventoryItem.delete({ where: { id: item.id } });
  });

  it('browses non-overlapping transaction folders and commercial rent/sale by sector with firm isolation', async () => {
    const make = async (houseNo: string, purpose: 'RENT' | 'SALE', category: 'RESIDENTIAL' | 'COMMERCIAL', token = admin, furnishing = unit.furnishing) =>
      (
        await api()
          .post('/api/inventory')
          .set(headers(token))
          .send({
            ...unit,
            houseNo,
            purpose,
            category,
            furnishing,
            propertyType: category === 'COMMERCIAL' ? 'OFFICE' : 'APARTMENT',
            directoryMonth: inventoryMonth(),
            ...(purpose === 'SALE' ? { monthlyRent: null, totalSalePrice: 10000000 } : {}),
          })
          .expect(201)
      ).body;
    const rent = await make('rent bucket', 'RENT', 'RESIDENTIAL');
    const furnishedRent = await make('furnished rent bucket', 'RENT', 'RESIDENTIAL', admin, 'FULLY_FURNISHED');
    const sale = await make('sale bucket', 'SALE', 'RESIDENTIAL');
    const commercialRent = await make('commercial rent bucket', 'RENT', 'COMMERCIAL');
    const commercialSale = await make('commercial sale bucket', 'SALE', 'COMMERCIAL');
    const outsideRecord = await make('outside bucket', 'RENT', 'RESIDENTIAL', outsider);
    const view = { folderMode: 'AVAILABLE', currentInventory: 'true', availableView: 'TRANSACTION_SECTOR' };
    const root = (await api().get('/api/inventory/folders').set(headers()).query(view).expect(200)).body;
    expect(root.folders.map((f: any) => [f.key, f.count])).toEqual([
      ['RENT', 2],
      ['SALE', 1],
      ['COMMERCIAL', 2],
    ]);
    for (const [group, ids] of [
      ['RENT', [rent.id, furnishedRent.id]],
      ['SALE', [sale.id]],
      ['COMMERCIAL', [commercialRent.id, commercialSale.id]],
    ] as const) {
      const sectors = (
        await api()
          .get('/api/inventory/folders')
          .set(headers())
          .query({ ...view, availableGroup: group })
          .expect(200)
      ).body;
      expect(sectors.folders).toEqual([{ key: 'Sector 45', label: 'Sector 45', count: ids.length }]);
      const sectorQuery = { ...view, availableGroup: group, folderSector: 'Sector 45' };
      const furnishings = (await api().get('/api/inventory/folders').set(headers()).query(sectorQuery).expect(200)).body;
      expect(furnishings.folders).toEqual(
        group === 'RENT'
          ? [
              { key: 'FULLY_FURNISHED', label: 'Fully Furnished', count: 1 },
              { key: 'SEMI_FURNISHED', label: 'Semi Furnished', count: 1 },
            ]
          : [{ key: 'SEMI_FURNISHED', label: 'Semi Furnished', count: ids.length }],
      );
      for (const folder of furnishings.folders) {
        const selected = { ...sectorQuery, folderFurnishing: folder.key };
        const leaf = (await api().get('/api/inventory').set(headers()).query(selected).expect(200)).body;
        expect(leaf.total).toBe(folder.count);
        expect(leaf.items.every((item: any) => item.furnishing === folder.key)).toBe(true);
        expect(leaf.items.every((item: any) => ids.includes(item.id))).toBe(true);
        expect((await api().get('/api/inventory/folders').set(headers()).query(selected).expect(200)).body.folders).toEqual([]);
      }
      const excluded = (
        await api()
          .get('/api/inventory/folders')
          .set(headers())
          .query({ ...sectorQuery, minBudget: 20000000 })
          .expect(200)
      ).body;
      expect(excluded.folders).toEqual([]);
      expect((await api().get('/api/inventory/folders').set(headers(outsider)).query(sectorQuery).expect(200)).body.folders).toEqual(
        group === 'RENT' ? [{ key: 'SEMI_FURNISHED', label: 'Semi Furnished', count: 1 }] : [],
      );
      const records = (
        await api()
          .get('/api/inventory')
          .set(headers())
          .query({ ...view, availableGroup: group, folderSector: 'Sector 45' })
          .expect(200)
      ).body;
      expect(records.items.map((item: any) => item.id).sort()).toEqual([...ids].sort());
      expect(records.total).toBe(ids.length);
    }
    const legacy = (await api().get('/api/inventory/folders').set(headers()).query({ folderMode: 'AVAILABLE', currentInventory: 'true' }).expect(200)).body;
    expect(legacy.folders.some((folder: any) => folder.key === inventoryMonth())).toBe(true);
    await api()
      .get('/api/inventory/folders')
      .set(headers())
      .query({ ...view, availableGroup: 'INVALID' })
      .expect(400);
    await db.inventoryItem.deleteMany({ where: { id: { in: [rent.id, furnishedRent.id, sale.id, commercialRent.id, commercialSale.id, outsideRecord.id] } } });
  });

  it('merges legacy numeric sector aliases in folders, drilldowns, filters and exports without changing stored properties', async () => {
    const make = async (name: string, token = admin) =>
      (
        await api()
          .post('/api/inventory')
          .set(headers(token))
          .send({ ...unit, sector: 'Sector 46', houseNo: name, directoryMonth: inventoryMonth() })
          .expect(201)
      ).body;
    const canonical = await make('Canonical sector unit');
    const legacy = await make('Legacy repeated-prefix unit');
    const repeated = await make('Legacy padded sector unit');
    const outside = await make('Other firm repeated-prefix unit', outsider);
    const ids = [canonical.id, legacy.id, repeated.id];
    const definition = await db.inventoryFolderDefinition.create({
      data: { organizationId: firmId, kind: 'SECTOR', key: 'sector sector 46', label: 'Sector sector 46' },
    });
    // Only the isolated regression database receives legacy fixtures; application reads never rewrite these values.
    await db.inventoryItem.update({ where: { id: legacy.id }, data: { sector: 'Sector sector 46' } });
    await db.inventoryItem.update({ where: { id: repeated.id }, data: { sector: 'Sec. Sector 0046' } });
    await db.inventoryItem.update({ where: { id: outside.id }, data: { sector: 'Sector sector 46' } });
    const before = await db.inventoryItem.findMany({ where: { id: { in: [...ids, outside.id] } }, orderBy: { id: 'asc' } });
    try {
      const view = { folderMode: 'AVAILABLE', currentInventory: 'true', availableView: 'TRANSACTION_SECTOR', availableGroup: 'RENT' };
      const folders = (await api().get('/api/inventory/folders').set(headers()).query(view).expect(200)).body.folders;
      expect(folders.filter((folder: any) => folder.key === 'Sector 46')).toEqual([{ key: 'Sector 46', label: 'Sector 46', count: 3 }]);
      expect(folders.some((folder: any) => /sector sector/i.test(folder.key))).toBe(false);
      for (const selection of [
        { folderSector: 'Sector 46' },
        { folderSector: 'Sector sector 46' },
        { sector: 'Sector 46' },
        { sector: 'Sec. Sector 0046' },
        { selectedSectors: 'Sector 46' },
      ]) {
        const query = { ...view, ...selection };
        const rows = (await api().get('/api/inventory').set(headers()).query(query).expect(200)).body;
        expect(rows.total).toBe(3);
        expect(rows.items.map((row: any) => row.id).sort()).toEqual([...ids].sort());
        const furnishings = (await api().get('/api/inventory/folders').set(headers()).query(query).expect(200)).body.folders;
        if ('folderSector' in selection) expect(furnishings).toEqual([{ key: 'SEMI_FURNISHED', label: 'Semi Furnished', count: 3 }]);
      }
      const sectors = (await api().get('/api/inventory/sectors').set(headers()).expect(200)).body;
      expect(sectors.filter((row: any) => row.sector === 'Sector 46')).toEqual([{ sector: 'Sector 46', count: 3 }]);
      const matches = await api()
        .get('/api/inventory/survey-property-matches')
        .set(headers())
        .query({ sector: 'Sector 46', houseNo: 'Legacy repeated-prefix unit' })
        .expect(200);
      expect(matches.body.map((row: any) => row.id)).toEqual([legacy.id]);
      const exported = await api()
        .get('/api/inventory/export')
        .set(headers())
        .query({ ...view, folderSector: 'Sector 46' })
        .expect(200);
      expect(exported.text).toContain('Legacy repeated-prefix unit');
      expect(exported.text).toContain('Legacy padded sector unit');
      expect(exported.text).not.toContain('Other firm repeated-prefix unit');
      const preview = await api()
        .post('/api/inventory/bulk/preview')
        .set(headers())
        .send({
          action: 'inactive',
          selection: { mode: 'filtered', filters: { ...view, folderSector: 'Sector 46' } },
        })
        .expect(201);
      expect(preview.body.selected).toBe(3);
      const normalized = await api().post('/api/inventory/folder-definitions').set(headers()).send({ kind: 'SECTOR', label: 'Sector 46' }).expect(201);
      expect(normalized.body).toMatchObject({ id: definition.id, kind: 'SECTOR', label: 'Sector 46' });
      expect(await db.inventoryFolderDefinition.count({ where: { organizationId: firmId, kind: 'SECTOR' } })).toBe(1);
      expect(await db.inventoryItem.findMany({ where: { id: { in: [...ids, outside.id] } }, orderBy: { id: 'asc' } })).toEqual(before);
      expect(await db.inventoryFolderDefinition.findUnique({ where: { id: definition.id } })).toMatchObject({ label: 'Sector sector 46' });
    } finally {
      await db.inventoryItem.deleteMany({ where: { id: { in: [...ids, outside.id] } } });
      await db.inventoryFolderDefinition.delete({ where: { id: definition.id } });
    }
  });

  it('finds matching units in each inventory view and queues the same eligible record for a repeat Survey', async () => {
    const houseNo = 'Revisit 40';
    const address = { ...unit, houseNo, sector: 'Sector 64' };
    const photoUrls = ['https://inventory.example/revisit.jpg'];
    const existing = (
      await api()
        .post('/api/inventory')
        .set(headers())
        .send({
          ...address,
          floor: 'Ground',
          availability: 'UNAVAILABLE',
          status: 'INACTIVE',
          photoUrls,
          assignedToId: agentId,
          date: '2020-01-01T00:00:00.000Z',
        })
        .expect(201)
    ).body;
    const available = (
      await api()
        .post('/api/inventory')
        .set(headers())
        .send({
          ...address,
          floor: 'First',
          directoryMonth: inventoryMonth(),
        })
        .expect(201)
    ).body;
    const pending = (
      await api()
        .post('/api/inventory')
        .set(headers())
        .send({
          ...address,
          floor: 'Second',
          survey: true,
          details: { possessionDate: inventoryDate() },
        })
        .expect(201)
    ).body;
    await api().post('/api/inventory').set(headers(outsider)).send(address).expect(201);
    const lookup = (token = admin, number = houseNo) =>
      api().get('/api/inventory/survey-property-matches').query({ sector: 'Sec-64', houseNo: number }).set(headers(token)).expect(200);
    expect((await lookup(admin, '# ' + houseNo)).body).toHaveLength(3);
    expect((await lookup()).body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: existing.id, view: 'ALL', canReturnToSurvey: true }),
        expect.objectContaining({ id: available.id, view: 'AVAILABLE', canReturnToSurvey: false }),
        expect.objectContaining({ id: pending.id, view: 'SURVEY', canReturnToSurvey: false }),
      ]),
    );
    expect((await lookup(otherAgent)).body).toEqual([]);
    expect((await lookup(agent)).body).toEqual([expect.objectContaining({ id: existing.id, canReturnToSurvey: true })]);
    const notice = (token: string, excludeId?: string) =>
      api()
        .get('/api/inventory/survey-property-matches')
        .query({ sector: 'Sec. 64', houseNo, includeRestrictedNotice: 'true', ...(excludeId ? { excludeId } : {}) })
        .set(headers(token))
        .expect(200);
    expect((await notice(otherAgent)).body).toEqual({ items: [], hasRestrictedMatches: true });
    expect((await notice(admin, pending.id)).body.items.map(({ id }: { id: string }) => id).sort()).toEqual([existing.id, available.id].sort());
    expect(
      (
        await api()
          .get('/api/inventory/survey-property-matches')
          .set(headers(outsider))
          .query({ sector: 'Sector 64', houseNo, excludeId: (await lookup(outsider)).body[0].id, includeRestrictedNotice: 'true' })
          .expect(200)
      ).body,
    ).toEqual({ items: [], hasRestrictedMatches: false });
    const reopen = (item: { id: string; revision: number }, token = admin) =>
      api().patch(`/api/inventory/${item.id}/reopen-survey`).set(headers(token)).send({ expectedRevision: item.revision });
    await reopen(available).expect(409);
    await reopen(existing, outsider).expect(404);
    await reopen(existing, otherAgent).expect(404);
    const attempts = await Promise.all([reopen(existing, delegate).expect(200), reopen(existing, agent).expect(200)]);
    expect(attempts.map(({ body }) => body.revision)).toEqual([existing.revision + 1, existing.revision + 1]);
    expect(await db.auditLog.count({ where: { entityId: existing.id, action: 'inventory.survey.reopen' } })).toBe(1);
    const queue = '/api/inventory?folderMode=SURVEY&folderSector=Sector%2064';
    const since = new Date(Date.now() - 30000).toISOString();
    expect((await api().get(queue).query({ dateFrom: since }).set(headers()).expect(200)).body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: existing.id,
          propertyCode: existing.propertyCode,
          sourceType: existing.sourceType,
          status: 'INACTIVE',
          availability: 'UNAVAILABLE',
          photoUrls,
        }),
      ]),
    );
    const logged = (
      await api()
        .patch(`/api/inventory/${existing.id}/survey-call`)
        .set(headers())
        .send({ expectedRevision: existing.revision + 1 })
        .expect(200)
    ).body;
    await api()
      .patch(`/api/inventory/${existing.id}`)
      .set(headers())
      .send({
        directoryMonth: inventoryMonth(),
        expectedRevision: logged.revision,
      })
      .expect(200);
    expect((await lookup()).body.find(({ id }: { id: string }) => id === existing.id)).toMatchObject({ view: 'AVAILABLE', canReturnToSurvey: false });
    expect((await api().get(queue).set(headers()).expect(200)).body.items.some(({ id }: { id: string }) => id === existing.id)).toBe(false);
    expect(await db.inventoryItem.count({ where: { organizationId: firmId, houseNo } })).toBe(3);
  });

  it('matches formatted legacy house numbers without matching a different unit number', async () => {
    const address = { ...unit, sector: 'Sec-64' };
    const stored = (
      await api()
        .post('/api/inventory')
        .set(headers())
        .send({ ...address, houseNo: 'House No. 764 / B' })
        .expect(201)
    ).body;
    await api()
      .post('/api/inventory')
      .set(headers())
      .send({ ...address, houseNo: '764/B2' })
      .expect(201);
    const matches = await api().get('/api/inventory/survey-property-matches').set(headers()).query({ sector: 'Sector 64', houseNo: '#764/b' }).expect(200);
    expect(matches.body.map(({ id }: { id: string }) => id)).toEqual([stored.id]);
  });

  it('separates PDF property access from private contact and source text access', async () => {
    const batch = await db.importBatch.create({ data: { organizationId: firmId, sourceType: 'PDF', sourceHash: randomUUID(), status: 'COMPLETE' } });
    const row = await db.pdfInventoryRow.create({
      data: {
        organizationId: firmId,
        batchId: batch.id,
        pageNo: 4,
        rowNo: 1,
        address: 'Sample property',
        rawText: 'Sample private contact text',
        ownerName: 'Private owner',
        contacts: ['+919700000112'],
        notes: 'Private remarks',
        monthlyRent: 24000,
      },
    });
    const scoped = '/api/inventory-pdf?batchId=' + batch.id;
    await api()
      .get(scoped)
      .set(headers())
      .expect(200)
      .expect(({ body }) =>
        expect(body.items[0]).toMatchObject({
          id: row.id,
          ownerName: row.ownerName,
          rawText: row.rawText,
          contacts: row.contacts,
        }),
      );
    await api()
      .get(scoped)
      .set(headers(delegate))
      .expect(200)
      .expect(({ body }) =>
        expect(body.items[0]).toMatchObject({
          id: row.id,
          ownerName: null,
          rawText: '',
          contacts: [],
          notes: null,
          monthlyRent: 24000,
        }),
      );
    await api()
      .get(scoped + '&search=9700000112')
      .set(headers(delegate))
      .expect(200)
      .expect(({ body }) => expect(body.total).toBe(0));
    const patch = '/api/inventory-pdf/' + row.id;
    await api().patch(patch).set(headers(delegate)).send({ ownerName: 'Changed owner', expectedUpdatedAt: row.updatedAt }).expect(403);
    await api().patch(patch).set(headers(delegate)).send({ monthlyRent: 25000, expectedUpdatedAt: row.updatedAt }).expect(200);
    await api()
      .get(scoped)
      .set(headers(outsider))
      .expect(200)
      .expect(({ body }) => expect(body.total).toBe(0));
  });

  it('previews a filtered PDF bulk update and resumes once without overwriting new edits or leaking the firm scope', async () => {
    const batch = await db.importBatch.create({ data: { organizationId: firmId, sourceType: 'PDF', sourceHash: randomUUID(), status: 'COMPLETE' } });
    const row = (rowNo: number, availability: 'AVAILABLE' | 'UNKNOWN') =>
      db.pdfInventoryRow.create({
        data: {
          organizationId: firmId,
          batchId: batch.id,
          pageNo: 4,
          rowNo,
          address: 'Regression only',
          locality: 'Sector 30',
          rawText: 'Preserved source evidence',
          availability,
        },
      });
    const [first, second, unchanged] = await Promise.all([row(1, 'UNKNOWN'), row(2, 'UNKNOWN'), row(3, 'AVAILABLE')]);
    const preview = '/api/inventory-pdf/bulk/preview';
    const apply = '/api/inventory-pdf/bulk/apply';
    const change = { field: 'availability', value: 'AVAILABLE' };
    await api()
      .post(preview)
      .set(headers(outsider))
      .send({ selection: { mode: 'ids', ids: [first.id] }, change })
      .expect(404);
    await api()
      .post(preview)
      .set(headers(delegate))
      .send({ selection: { mode: 'ids', ids: [first.id] }, change: { field: 'review', value: 'SAVED' } })
      .expect(403);
    const result = (
      await api()
        .post(preview)
        .set(headers(delegate))
        .send({ selection: { mode: 'filtered', filters: { batchId: batch.id } }, change })
        .expect(201)
    ).body;
    expect(result).toMatchObject({ selected: 3, eligible: 2, skipped: 1 });
    await api().post(apply).set(headers(outsider)).send({ token: result.token }).expect(400);
    await db.pdfInventoryRow.update({ where: { id: second.id }, data: { monthlyRent: 32100, updatedAt: new Date(Date.now() + 1000) } });
    const send = () => api().post(apply).set(headers(delegate)).send({ token: result.token }).expect(201);
    const queued = (await send()).body;
    expect((await send()).body.id).toBe(queued.id);
    const retry = '/api/inventory-pdf/bulk/' + queued.id + '/retry';
    await api().post(retry).set(headers(delegate)).expect(409);
    await db.job.update({ where: { id: queued.id }, data: { status: 'FAILED', attempts: 5 } });
    await api().post(retry).set(headers(outsider)).expect(404);
    await api()
      .post(retry)
      .set(headers(delegate))
      .expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ status: 'PENDING', processed: 0 }));
    const job = await db.job.update({ where: { id: queued.id }, data: { status: 'RUNNING', attempts: 1, lockedAt: new Date() } });
    await (app.get(JobsService) as any).execute(job);
    await api()
      .get('/api/inventory-pdf/bulk/' + queued.id)
      .set(headers(delegate))
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ status: 'DONE', total: 2, updated: 1, skipped: 1, processed: 2 }));
    await api()
      .get('/api/inventory-pdf/bulk/' + queued.id)
      .set(headers(outsider))
      .expect(404);
    expect(await db.pdfInventoryRow.findUnique({ where: { id: first.id } })).toMatchObject({ availability: 'AVAILABLE', rawText: 'Preserved source evidence' });
    expect(await db.pdfInventoryRow.findUnique({ where: { id: second.id } })).toMatchObject({ availability: 'UNKNOWN', monthlyRent: 32100 });
    expect(await db.pdfInventoryRow.findUnique({ where: { id: unchanged.id } })).toMatchObject({ availability: 'AVAILABLE', updatedAt: unchanged.updatedAt });
  });

  it('opens a new sector before any property exists and scopes custom folders to their firm', async () => {
    const create = (kind: 'SECTOR' | 'CUSTOM', label: string, token = admin) =>
      api().post('/api/inventory/folder-definitions').set(headers(token)).send({ kind, label }).expect(201);
    const first = (await create('SECTOR', 'Sec-30', delegate)).body;
    expect((await create('SECTOR', 'Sector 30')).body).toEqual(first);
    const empty = (await api().get('/api/inventory/folders?folderMode=SURVEY').set(headers()).expect(200)).body;
    expect(empty.folders).toEqual(expect.arrayContaining([{ key: 'Sector 30', label: 'Sector 30', count: 0 }]));

    const folder = (await create('CUSTOM', 'Site captures')).body;
    const emptyFiltered = (await api().get('/api/inventory/folders?folderMode=SURVEY&surveyShelf=PENDING&hideEmptyFolders=true').set(headers()).expect(200))
      .body;
    expect(emptyFiltered.folders.every(({ count }: { count: number }) => count > 0)).toBe(true);
    expect(emptyFiltered.folders.some(({ key }: { key: string }) => key === 'Sector 30')).toBe(false);
    expect(emptyFiltered.extraFolders ?? []).not.toEqual(expect.arrayContaining([expect.objectContaining({ key: folder.id })]));
    const draft = { sector: 'Sec-30', photoUrl: 'https://inventory.example/survey-photo.jpg', customFolderId: folder.id };
    await api()
      .post('/api/inventory/survey-photo')
      .set(headers(outsider))
      .send({ ...draft, clientMutationId: randomUUID() })
      .expect(400);
    const saved = (
      await api()
        .post('/api/inventory/survey-photo')
        .set(headers(agent))
        .send({ ...draft, clientMutationId: randomUUID() })
        .expect(201)
    ).body;
    expect(saved).toMatchObject({ sector: 'Sector 30', customFolderId: folder.id });
    const populatedFiltered = (await api().get('/api/inventory/folders?folderMode=SURVEY&surveyShelf=PENDING&hideEmptyFolders=true').set(headers()).expect(200))
      .body;
    expect(populatedFiltered.folders).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'Sector 30', count: 1 })]));
    expect(populatedFiltered.extraFolders).toEqual(expect.arrayContaining([expect.objectContaining({ key: folder.id, count: 1 })]));
    const query = '/api/inventory?folderMode=SURVEY&customFolderId=' + folder.id;
    expect((await api().get(query).set(headers()).expect(200)).body.items.map(({ id }: { id: string }) => id)).toEqual([saved.id]);
    expect((await api().get(query).set(headers(outsider)).expect(200)).body.items).toEqual([]);
    await api()
      .delete('/api/inventory/' + saved.id)
      .set(headers(delegate))
      .expect(403);
    await api()
      .delete('/api/inventory/' + saved.id)
      .set(headers())
      .expect(200);
  });

  it('captures a photo-only Survey draft for office review and treats a retry as the same record', async () => {
    const photoUrl = 'https://inventory.example/office-review.jpg';
    const capture = { clientMutationId: randomUUID(), photoUrl };
    const create = () => api().post('/api/inventory/survey-photo').set(headers(agent)).send(capture).expect(201);
    const created = (await create()).body;
    expect((await create()).body.id).toBe(created.id);
    expect(created).toMatchObject({
      sourceType: 'SURVEY',
      status: 'DRAFT',
      availability: 'UNKNOWN',
      verificationStatus: 'NEEDS_REVIEW',
      sector: null,
      houseNo: null,
      assignedToId: agentId,
      photoUrls: [photoUrl],
    });
    const draftUrl = '/api/inventory/' + created.id;
    const office = await api().get('/api/inventory?folderMode=SURVEY&folderSector=__unset__').set(headers(admin)).expect(200);
    expect(office.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: created.id })]));
    const available = await api().get('/api/inventory?folderMode=AVAILABLE').set(headers(admin)).expect(200);
    expect(available.body.items).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: created.id })]));
    await api().get(draftUrl).set(headers(outsider)).expect(404);
    await api().patch(draftUrl).set(headers(admin)).send({ directoryMonth: '2027-01' }).expect(400);
    const reviewed = await api()
      .patch(draftUrl)
      .set(headers(admin))
      .send({ sector: 'Sector 57', houseNo: 'Photo review', details: { possessionDate: '2027-01-05' } })
      .expect(200);
    expect(reviewed.body).toMatchObject({ id: created.id, sector: 'Sector 57', photoUrls: [photoUrl] });
  });

  it('counts a phone-only survey for the creator and office until the same record is made available', async () => {
    const pending = async (token: string) => (await api().get('/api/broker/today').set(headers(token)).expect(200)).body.surveyPending;
    const [officeBefore, agentBefore, delegateBefore, otherBefore] = await Promise.all([admin, agent, delegate, otherAgent].map(pending));
    const endpoint = '/api/inventory/survey-phone';
    const payload = { phone: '9701188902', directionsUrl, clientMutationId: randomUUID() };
    await api()
      .post(endpoint)
      .set(headers(agent))
      .send({ ...payload, phone: '97011' })
      .expect(400);
    const post = () => api().post(endpoint).set(headers(agent)).send(payload).expect(201);
    const { body: draft } = await post();
    expect(draft).toMatchObject({ status: 'DRAFT', sourceType: 'SURVEY', sector: null, assignedToId: agentId });
    expect(draft.contacts).toEqual([expect.objectContaining({ phone: '+919701188902', role: 'OWNER' })]);
    expect((await post()).body.id).toBe(draft.id);
    expect(await Promise.all([admin, agent, delegate, otherAgent].map(pending))).toEqual([officeBefore + 1, agentBefore + 1, delegateBefore + 1, otherBefore]);
    const path = '/api/inventory/' + draft.id;
    await api().get(path).set(headers(otherAgent)).expect(404);
    const { body: available } = await api()
      .patch(path)
      .set(headers(admin))
      .send({
        ...unit,
        houseNo: 'Phone review ' + stamp,
        directoryMonth: inventoryMonth(),
        details: { possessionDate: inventoryDate() },
      })
      .expect(200);
    expect(available).toMatchObject({ id: draft.id, availability: 'AVAILABLE', directionsUrl });
    expect(available.contacts).toEqual(draft.contacts);
    expect(await Promise.all([admin, agent, delegate, otherAgent].map(pending))).toEqual([officeBefore, agentBefore, delegateBefore, otherBefore]);
    await api().delete(path).set(headers(admin)).expect(200);
  });

  it('saves each named owner and phone together in a quick Survey draft', async () => {
    const endpoint = '/api/inventory/survey-phone';
    const payload = {
      clientMutationId: randomUUID(),
      sector: 'Sector 46',
      directionsUrl,
      contacts: [
        { name: 'First owner', phone: '9701188964', role: 'OWNER' },
        { name: 'Second owner', phone: '+91 9701188965', role: 'OWNER' },
        { phone: '9701188966', role: 'OWNER' },
      ],
    };
    await api()
      .post(endpoint)
      .set(headers(agent))
      .send({ ...payload, directionsUrl: 'https://example.com/invalid' })
      .expect(400);
    const { body } = await api().post(endpoint).set(headers(agent)).send(payload).expect(201);
    expect(body.directionsUrl).toBe(directionsUrl);
    const reloaded = await api()
      .get('/api/inventory/' + body.id)
      .set(headers(admin))
      .expect(200);
    expect(reloaded.body.directionsUrl).toBe(directionsUrl);
    expect(body.contacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'First owner', phone: '+919701188964', role: 'OWNER' }),
        expect.objectContaining({ name: 'Second owner', phone: '+919701188965', role: 'OWNER' }),
        expect.objectContaining({ name: null, phone: '+919701188966', role: 'OWNER' }),
      ]),
    );
    expect((await api().post(endpoint).set(headers(agent)).send(payload).expect(201)).body.id).toBe(body.id);
    await api()
      .get('/api/inventory/' + body.id)
      .set(headers(otherAgent))
      .expect(404);
    await api()
      .delete('/api/inventory/' + body.id)
      .set(headers(admin))
      .expect(200);
  });

  it('saves each quick Survey unit once and moves a no-answer call to the end of the pending Survey queue', async () => {
    const url = '/api/inventory/survey-units';
    const payload = {
      houseNo: 'Units ' + stamp,
      sector: 'Sector 27',
      directionsUrl,
      contacts: [{ phone: '9701188933', role: 'OWNER' }],
      units: [
        { configuration: '1_RK', furnishing: 'SEMI_FURNISHED', photoUrls: ['https://inventory.example/survey-rk.jpg'] },
        { configuration: '2_BHK', furnishing: 'FULLY_FURNISHED', photoUrls: ['https://inventory.example/survey-2bhk.jpg'] },
      ],
      clientMutationId: randomUUID(),
    };
    await api()
      .post(url)
      .set(headers(agent))
      .send({ ...payload, units: [payload.units[0], payload.units[0]] })
      .expect(400);
    expect(await db.inventoryItem.count({ where: { organizationId: firmId, houseNo: payload.houseNo } })).toBe(0);
    const saved = await api().post(url).set(headers(agent)).send(payload).expect(201);
    const [rk, bhk] = saved.body.items;
    expect(rk).toMatchObject({ houseNo: payload.houseNo, sector: 'Sector 27', directionsUrl, bhk: 1, roomKind: 'RK', status: 'DRAFT' });
    expect(bhk).toMatchObject({ bhk: 2, roomKind: 'BHK', furnishing: 'FULLY_FURNISHED', availability: 'UNKNOWN' });
    expect([rk.photoUrls, bhk.photoUrls]).toEqual(payload.units.map((row) => row.photoUrls));
    expect((await api().post(url).set(headers(agent)).send(payload).expect(201)).body.items.map((item: { id: string }) => item.id)).toEqual([rk.id, bhk.id]);
    const noAnswer = '/api/inventory/' + rk.id + '/survey-call';
    const call = { expectedRevision: rk.revision, note: 'Try in the evening' };
    await api().patch(noAnswer).set(headers(otherAgent)).send(call).expect(404);
    const logged = await api().patch(noAnswer).set(headers(delegate)).send(call).expect(200);
    expect(logged.body).toMatchObject({ id: rk.id, status: 'DRAFT', availability: 'UNKNOWN', sector: 'Sector 27' });
    expect(logged.body.notes).toMatch(/Survey call: No answer.*Try in the evening/);
    await api().patch(noAnswer).set(headers(agent)).send(call).expect(409);
    const listing = '/api/inventory?folderMode=SURVEY&folderSector=Sector%2027&search=' + encodeURIComponent(payload.houseNo);
    const page1 = await api()
      .get(listing + '&page=1&pageSize=1')
      .set(headers(agent))
      .expect(200);
    const page2 = await api()
      .get(listing + '&page=2&pageSize=1')
      .set(headers(agent))
      .expect(200);
    expect(page1.body.items.map(({ id }: { id: string }) => id)).toEqual([bhk.id]);
    expect(page2.body.items.map(({ id }: { id: string }) => id)).toEqual([rk.id]);
    await api()
      .patch('/api/inventory/' + bhk.id + '/survey-call')
      .set(headers(agent))
      .send({ expectedRevision: bhk.revision })
      .expect(200);
    expect((await api().get(listing).set(headers(agent)).expect(200)).body.items.map(({ id }: { id: string }) => id)).toEqual([rk.id, bhk.id]);
    const folders = (await api().get('/api/inventory/folders?folderMode=SURVEY').set(headers()).expect(200)).body.folders;
    expect(folders).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'Sector 27', count: 2 })]));
    for (const id of [rk.id, bhk.id])
      await api()
        .delete('/api/inventory/' + id)
        .set(headers(admin))
        .expect(200);
  });

  it('keeps Survey private, then promotes and rents the same property without losing possession or photos', async () => {
    const sparse = { survey: true, sector: 'Sector 57', houseNo: 'S-552', contacts: [{ phone: '9701188901', role: 'OWNER' }] };
    const withoutPossession = await api().post('/api/inventory').set(headers(agent)).send(sparse).expect(201);
    expect(withoutPossession.body).toMatchObject({ sourceType: 'SURVEY', status: 'DRAFT', availability: 'UNKNOWN' });
    expect(withoutPossession.body.details?.possessionDate).toBeUndefined();
    await api()
      .delete('/api/inventory/' + withoutPossession.body.id)
      .set(headers(admin))
      .expect(200);
    const details = { possessionDate: '2027-01-05', petFriendly: false, foodPreference: 'VEGETARIAN_ONLY' };
    const photoUrls = ['https://inventory.example/property.jpg'];
    const create = await api()
      .post('/api/inventory')
      .set(headers(agent))
      .send({ ...sparse, details, photoUrls, clientMutationId: stamp + '-survey' })
      .expect(201);
    const id = create.body.id;
    expect(create.body).toMatchObject({ sourceType: 'SURVEY', status: 'DRAFT', availability: 'UNKNOWN', details });
    const list = (suffix: string, token = agent) =>
      api()
        .get('/api/inventory?houseNo=S-552' + suffix)
        .set(headers(token))
        .expect(200);
    expect((await list('&folderMode=SURVEY')).body.items.map((row: { id: string }) => row.id)).toEqual([id]);
    expect((await list('')).body.total).toBe(0);
    expect((await list('&folderMode=SURVEY', outsider)).body.total).toBe(0);
    await api()
      .patch('/api/inventory/' + id)
      .set(headers(agent))
      .send({ directoryMonth: '2027-01' })
      .expect(400);
    const placed = await api()
      .patch('/api/inventory/' + id)
      .set(headers(agent))
      .send({ ...unit, ...{ sector: sparse.sector, houseNo: sparse.houseNo }, directoryMonth: '2027-01' })
      .expect(200);
    expect(placed.body).toMatchObject({ id, availability: 'AVAILABLE', details, photoUrls });
    expect((await list('&folderMode=SURVEY')).body.total).toBe(0);
    expect((await list('&folderMode=AVAILABLE&folderMonth=2027-01')).body.total).toBe(1);
    const rented = await api()
      .patch('/api/inventory/' + id)
      .set(headers(agent))
      .send({ status: 'RENTED', availability: 'RENTED', expectedRevision: placed.body.revision })
      .expect(200);
    expect(rented.body).toMatchObject({ id, availability: 'RENTED', details, photoUrls, sector: sparse.sector, directoryMonth: null });
    expect((await list('&folderMode=RENTED&folderSector=Sector%2057')).body.total).toBe(1);
    expect((await list('&folderMode=AVAILABLE')).body.total).toBe(0);
    expect((await list('&sector=Sector%2057')).body.items.map((row: { id: string }) => row.id)).toEqual([id]);
    await api()
      .delete('/api/inventory/' + id)
      .set(headers())
      .expect(200);
  });

  it('keeps unknowns in verification and moves complete property records between folders and sectors', async () => {
    const houseNo = 'folder-scope-' + stamp;
    const draft = await api().post('/api/inventory').set(headers(agent)).send({ sector: unit.sector }).expect(201);
    const path = '/api/inventory/' + draft.body.id;
    const review = await api().get('/api/inventory?folderMode=REVIEW').set(headers(agent)).expect(200);
    expect(review.body.items.map((item: { id: string }) => item.id)).toContain(draft.body.id);
    await api().patch(path).set(headers(agent)).send({ directoryMonth: '2026-12', expectedRevision: draft.body.revision }).expect(400);
    await api().patch(path).set(headers(agent)).send({ status: 'RENTED', availability: 'RENTED', expectedRevision: draft.body.revision }).expect(400);
    const legacy = await db.inventoryItem.create({
      data: { organizationId: firmId, sector: unit.sector, verificationStatus: 'VERIFIED', status: 'RENTED', availability: 'RENTED' },
    });
    const allData = await api().get('/api/inventory').set(headers()).expect(200);
    expect(allData.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: legacy.id })]));

    const available = await api()
      .patch(path)
      .set(headers(agent))
      .send({ ...unit, houseNo, directoryMonth: '2026-12', expectedRevision: draft.body.revision })
      .expect(200);
    expect(available.body).toMatchObject({ directoryMonth: '2026-12', availability: 'AVAILABLE', status: 'ACTIVE', verificationStatus: 'VERIFIED' });

    for (const token of [admin, agent, delegate]) {
      const months = await api()
        .get('/api/inventory/folders?folderMode=AVAILABLE&folderYear=2026&search=' + houseNo)
        .set(headers(token))
        .expect(200);
      expect(months.body.folders).toHaveLength(12);
      expect(months.body.folders.at(-1)).toMatchObject({ key: '2026-12', count: 1 });
      const room = await api()
        .get('/api/inventory/folders?folderMode=AVAILABLE&folderMonth=2026-12&search=' + houseNo)
        .set(headers(token))
        .expect(200);
      expect(room.body.folders).toEqual([{ key: 'TYPE:APARTMENT', label: 'Flat / apartment', count: 1 }]);
      const leaf = await api()
        .get('/api/inventory?folderMode=AVAILABLE&folderMonth=2026-12&folderRoom=BHK%3A2&folderFurnishing=SEMI_FURNISHED&minBudget=31000&search=' + houseNo)
        .set(headers(token))
        .expect(200);
      expect(leaf.body.total).toBe(1);
      expect(leaf.body.items[0].id).toBe(draft.body.id);
    }
    const forbidden = await api().get('/api/inventory?folderMode=AVAILABLE').set(headers(outsider)).expect(200);
    expect(forbidden.body.total).toBe(0);
    await api().patch(path).set(headers(delegate)).send({ monthlyRent: null, expectedRevision: available.body.revision }).expect(400);
    const rented = await api()
      .patch(path)
      .set(headers(delegate))
      .send({ availability: 'RENTED', status: 'RENTED', expectedRevision: available.body.revision })
      .expect(200);
    expect(rented.body.directoryMonth).toBeNull();
    const sectors = await api().get('/api/inventory/folders?folderMode=RENTED').set(headers()).expect(200);
    expect(sectors.body.folders).toEqual([{ key: unit.sector, label: unit.sector, count: 1 }]);
  });

  it('previews eligible Survey transitions and preserves concurrent changes during bulk moves', async () => {
    const group = 'bulk-' + randomUUID();
    const complete = (
      await api()
        .post('/api/inventory')
        .set(headers(agent))
        .send({ ...unit, houseNo: group, survey: true, details: { possessionDate: '2027-01-01' } })
        .expect(201)
    ).body;
    const incomplete = (
      await api()
        .post('/api/inventory')
        .set(headers(agent))
        .send({ sector: unit.sector, houseNo: group + '-incomplete', survey: true, details: { possessionDate: '2027-01-01' } })
        .expect(201)
    ).body;
    const preview = '/api/inventory/bulk/preview';
    const apply = '/api/inventory/bulk/apply';
    const find = () =>
      api()
        .post(preview)
        .set(headers(delegate))
        .send({
          selection: { mode: 'filtered', filters: { folderMode: 'SURVEY', search: group } },
          action: 'available',
        })
        .expect(201);
    const before = (await find()).body;
    expect(before).toMatchObject({ selected: 2, skipped: 1, withdrawals: 0, rows: [{ id: complete.id, revision: complete.revision }] });
    await api().patch(apply).set(headers(outsider)).send({ action: 'available', rows: before.rows }).expect(403);
    await db.inventoryItem.update({ where: { id: complete.id }, data: { notes: 'Concurrent change', revision: { increment: 1 } } });
    await api()
      .patch(apply)
      .set(headers(delegate))
      .send({ action: 'available', rows: before.rows })
      .expect(200)
      .expect(({ body }) => expect(body).toEqual({ count: 0, skipped: 1 }));
    await api()
      .patch(apply)
      .set(headers(delegate))
      .send({ action: 'available', rows: (await find()).body.rows })
      .expect(200)
      .expect(({ body }) => expect(body).toEqual({ count: 1, skipped: 0 }));
    expect(await db.inventoryItem.findUnique({ where: { id: complete.id } })).toMatchObject({
      status: 'ACTIVE',
      availability: 'AVAILABLE',
      notes: 'Concurrent change',
    });
    expect(await db.inventoryItem.findUnique({ where: { id: incomplete.id } })).toMatchObject({ status: 'DRAFT', availability: 'UNKNOWN' });
    await api()
      .delete('/api/inventory/' + complete.id)
      .set(headers())
      .expect(200);
    await api()
      .delete('/api/inventory/' + incomplete.id)
      .set(headers())
      .expect(200);
  });

  it('rejects partial capture approval atomically and saves one inventory record per reviewed unit across retries', async () => {
    const batch = await db.importBatch.create({
      data: {
        organizationId: firmId,
        createdById: agentId,
        sourceType: 'WHATSAPP',
        sourceHash: stamp,
        status: 'NEEDS_REVIEW',
        metadata: { requestedTarget: 'INVENTORY', directoryMonth: '2027-01' },
      },
    });
    const entry = await db.sourceEntry.create({
      data: { organizationId: firmId, batchId: batch.id, entryKey: 'one', rawText: 'Two source units', extracted: [] },
    });
    const path = '/api/imports/entries/' + entry.id + '/approve';
    const entities = [unit, { ...unit, houseNo: '385', floor: '2', propertyType: 'BUILDER_FLOOR' }].map((inventory) => ({
      kind: 'INVENTORY',
      inventory,
      warnings: [],
    }));
    const submission = { destination: 'INVENTORY', expectedUpdatedAt: entry.updatedAt.toISOString(), entities };
    await api()
      .post(path)
      .set(headers(delegate))
      .send({ ...submission, entities: [entities[0], { ...entities[1], inventory: { sector: unit.sector } }] })
      .expect(400);
    expect(await db.inventoryItem.count({ where: { sourceEntryId: entry.id } })).toBe(0);
    const results = await Promise.all([1, 2].map(() => api().post(path).set(headers(delegate)).send(submission).expect(201)));
    expect(results.map(({ body }) => body.duplicate).sort()).toEqual([false, true]);
    const records = await db.inventoryItem.findMany({ where: { sourceEntryId: entry.id }, orderBy: { sourceUnitKey: 'asc' } });
    expect(records.map((record) => [record.houseNo, record.directoryMonth, record.sourceType])).toEqual([
      ['384', '2027-01', 'WHATSAPP'],
      ['385', '2027-01', 'WHATSAPP'],
    ]);
    expect(await db.brokerRequirement.count({ where: { sourceEntryId: entry.id } })).toBe(0);
  });

  it('makes exact directions available for an already scheduled visit without crossing firm boundaries', async () => {
    const item = await db.inventoryItem.create({ data: { organizationId: firmId, createdById: agentId, assignedToId: agentId, directionsUrl } });
    const lead = await db.lead.create({ data: { name: 'Visit route e2e', phone: '+919700000111', organizationId: firmId, assignedToId: agentId } });
    const visit = await db.siteVisit.create({
      data: {
        organizationId: firmId,
        leadId: lead.id,
        assignedToId: agentId,
        scheduledAt: new Date(Date.now() + 3600000),
        propertySnapshot: { kind: 'INVENTORY', id: item.id, title: 'Property entrance' },
      },
    });
    for (const token of [admin, agent, delegate]) {
      const results = await api().get('/api/visits?paginated=true&upcoming=true&directions=true').set(headers(token)).expect(200);
      expect(results.body.items.find(({ id }: { id: string }) => id === visit.id).propertySnapshot.directionsUrl).toBe(directionsUrl);
    }
    const denied = await api().get('/api/visits?paginated=true&upcoming=true&directions=true').set(headers(outsider)).expect(200);
    expect(denied.body.items.find(({ id }: { id: string }) => id === visit.id)).toBeUndefined();
  });

  it('shows only the current month and carries complete active stock forward without changing its original availability date', async () => {
    const now = new Date();
    const current = inventoryMonth(now);
    const past = inventoryMonth(new Date(now.getTime() - 45 * 86400_000));
    const future = inventoryMonth(new Date(now.getTime() + 45 * 86400_000));
    const houseNo = 'carry-forward-' + stamp;
    const date = `${past}-01`;
    const available = (
      await api()
        .post('/api/inventory')
        .set(headers(agent))
        .send({ ...unit, houseNo, directoryMonth: past, availableSince: date })
        .expect(201)
    ).body;
    const upcoming = (
      await api()
        .post('/api/inventory')
        .set(headers(agent))
        .send({ ...unit, houseNo: houseNo + '-future', directoryMonth: future })
        .expect(201)
    ).body;
    expect(upcoming.availableSince).toBe(`${future}-01`);
    const query = { folderMode: 'AVAILABLE', currentInventory: 'true', search: houseNo };
    for (const token of [admin, agent, delegate]) {
      const folders = (await api().get('/api/inventory/folders').query(query).set(headers(token)).expect(200)).body;
      expect(folders.folders).toEqual([{ key: current, label: inventoryMonthLabel(current), count: 1 }]);
      const nested = (
        await api()
          .get('/api/inventory/folders')
          .query({ ...query, folderMonth: current })
          .set(headers(token))
          .expect(200)
      ).body;
      expect(nested.folders).toEqual([{ key: 'TYPE:APARTMENT', label: 'Flat / apartment', count: 1 }]);
      const leaf = (
        await api()
          .get('/api/inventory')
          .query({ ...query, folderMonth: current, folderRoom: 'BHK:2', folderFurnishing: 'SEMI_FURNISHED' })
          .set(headers(token))
          .expect(200)
      ).body;
      expect(leaf.items).toEqual([expect.objectContaining({ id: available.id, directoryMonth: past, availableSince: date, revision: available.revision })]);
    }
    await api()
      .patch('/api/inventory/' + available.id)
      .set(headers(delegate))
      .send({ availability: 'AVAILABLE', expectedRevision: available.revision })
      .expect(200)
      .expect(({ body }) => expect(body.availableSince).toBe(date));
    const original = await db.inventoryItem.findUniqueOrThrow({ where: { id: available.id } });
    for (const availableSince of [null, `${current}-01`]) {
      await api()
        .patch('/api/inventory/' + available.id)
        .set(headers(delegate))
        .send({ availableSince, expectedRevision: original.revision })
        .expect(400);
    }
    await api()
      .patch('/api/inventory/' + available.id)
      .set(headers(delegate))
      .send({ availability: 'RENTED', status: 'RENTED', expectedRevision: original.revision })
      .expect(200)
      .expect(({ body }) => expect(body.availableSince).toBe(date));
    const empty = (await api().get('/api/inventory/folders').query(query).set(headers(agent)).expect(200)).body;
    expect(empty.folders).toEqual([{ key: current, label: inventoryMonthLabel(current), count: 0 }]);
    const reactivated = (
      await api()
        .patch('/api/inventory/' + available.id)
        .set(headers(agent))
        .send({ directoryMonth: current })
        .expect(200)
    ).body;
    expect(reactivated.availableSince).toBe(inventoryDate());
    await api()
      .patch('/api/inventory/' + available.id)
      .set(headers(delegate))
      .send({ availability: 'RENTED', status: 'RENTED', expectedRevision: reactivated.revision })
      .expect(200);
    await api()
      .patch('/api/inventory/' + available.id)
      .set(headers(delegate))
      .send({ directoryMonth: current, availableSince: `${current}-01`, monthlyRent: 33000 })
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ availableSince: `${current}-01`, monthlyRent: 33000 }));
  });

  it('creates and shares separate same-address units, with role-scoped photo counts across pages', async () => {
    const houseNo = 'separate-units-' + stamp;
    const directoryMonth = inventoryMonth();
    const rkPhoto = 'https://inventory.example/rk.jpg';
    const bhkPhoto = 'https://inventory.example/3bhk.jpg';
    const payload = {
      clientMutationId: randomUUID(),
      property: { ...unit, propertyType: 'BUILDER_FLOOR', floor: '1st Floor', houseNo, directoryMonth, bhk: 1, roomKind: 'RK', photoUrls: [rkPhoto] },
      units: [
        { configuration: '3_BHK', floor: '2nd Floor', monthlyRent: 55000, furnishing: 'SEMI_FURNISHED', area: 1400, areaUnit: 'SQ_FT', photoUrls: [bhkPhoto] },
        { configuration: '2_BHK', floor: '3rd Floor', monthlyRent: 43000, furnishing: 'FULLY_FURNISHED', area: 1200, areaUnit: 'SQ_FT' },
      ],
    };
    const create = (body: unknown = payload) =>
      api()
        .post('/api/inventory/units')
        .set(headers(delegate))
        .send(body as object);
    await create({ ...payload, units: [payload.units[0], { ...payload.units[1], area: null }] }).expect(400);
    expect(await db.inventoryItem.count({ where: { organizationId: firmId, houseNo } })).toBe(0);
    const [rk, bhk, noPhoto] = (await create().expect(201)).body.items;
    expect([rk.photoUrls, bhk.photoUrls, noPhoto.photoUrls]).toEqual([[rkPhoto], [bhkPhoto], []]);
    expect((await create().expect(201)).body.items.map((row: { id: string }) => row.id)).toEqual([rk.id, bhk.id, noPhoto.id]);
    for (const [record, photo, configuration] of [
      [rk, rkPhoto, '1 RK'],
      [bhk, bhkPhoto, '3 BHK'],
    ]) {
      const share = await api().post(`/api/inventory/${record.id}/photo-gallery`).set(headers()).expect(201);
      const token = share.body.url.split('/').pop();
      const gallery = await api()
        .get('/api/public/photo-galleries/' + token)
        .expect(200);
      expect(gallery.body.photos).toEqual([photo]);
      expect(gallery.body.caption).toContain('Config: ' + configuration);
    }
    const filters = { folderMode: 'AVAILABLE', currentInventory: 'true', search: houseNo };
    for (const path of ['/api/inventory', '/api/inventory/folders']) {
      expect(
        (
          await api()
            .get(path)
            .query({ ...filters, pageSize: 1 })
            .set(headers())
            .expect(200)
        ).body.photoCounts,
      ).toEqual({ withPhotos: 2, withoutPhotos: 1 });
      expect((await api().get(path).query(filters).set(headers(agent)).expect(200)).body.photoCounts).toBeUndefined();
      expect((await api().get(path).query(filters).set(headers(outsider)).expect(200)).body.photoCounts).toEqual({ withPhotos: 0, withoutPhotos: 0 });
    }
  });
  it('atomically edits an existing property and appends units without replacing its media or identity', async () => {
    const original = (
      await api()
        .post('/api/inventory')
        .set(headers())
        .send({
          ...unit,
          houseNo: 'append-' + stamp,
          directoryMonth: inventoryMonth(),
          photoUrls: ['https://inventory.example/base.jpg'],
          videoUrls: ['https://inventory.example/base.mp4'],
          details: { possessionDate: '2026-12-06' },
          contacts: [{ name: 'Recorded owner', role: 'OWNER' }],
        })
        .expect(201)
    ).body;
    const payload = {
      clientMutationId: randomUUID(),
      property: { expectedRevision: original.revision, notes: 'Saved with another unit' },
      units: [{ configuration: '3_BHK', furnishing: 'SEMI_FURNISHED', floor: '2', area: 1200, areaUnit: 'SQ_FT', monthlyRent: 45000 }],
    };
    const append = (body = payload, token = admin) => api().post(`/api/inventory/${original.id}/units`).set(headers(token)).send(body);
    await append(payload, outsider).expect(404);
    await append(payload, otherAgent).expect(404);
    await append({ ...payload, units: [{ ...payload.units[0], area: null }] } as any).expect(400);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: original.id } })).revision).toBe(original.revision);
    const [base, added] = (await append().expect(201)).body.items;
    expect(base).toMatchObject({
      id: original.id,
      createdAt: original.createdAt,
      notes: payload.property.notes,
      revision: original.revision + 1,
      photoUrls: original.photoUrls,
      videoUrls: original.videoUrls,
      details: original.details,
    });
    expect(added).toMatchObject({ houseNo: original.houseNo, bhk: 3, floor: '2', monthlyRent: 45000, photoUrls: [], videoUrls: [] });
    expect(added.contacts.map(({ name }: any) => name)).toEqual(['Recorded owner']);
    const retries = await Promise.all([append().expect(201), append().expect(201)]);
    for (const retry of retries) expect(retry.body.items.map(({ id }: any) => id)).toEqual([base.id, added.id]);
    await append({ ...payload, units: [{ ...payload.units[0], floor: '3' }] }).expect(409);
    await append({ ...payload, clientMutationId: randomUUID() }).expect(409);
    expect(await db.inventoryItem.count({ where: { organizationId: firmId, houseNo: original.houseNo } })).toBe(2);
  });

  it('requires both edit and create grants for append and assignment grants for nested edits', async () => {
    const original = (
      await api()
        .post('/api/inventory')
        .set(headers())
        .send({ ...unit, houseNo: 'append-permissions-' + stamp })
        .expect(201)
    ).body;
    const actor = await db.user.create({
      data: {
        name: 'Unit permissions',
        role: 'SUB_BROKER_ADMIN',
        organizationId: firmId,
        email: `unit-permissions.${stamp}@e2e.test`,
        delegatedPermissions: ['inventory:view', 'inventory:edit'],
      },
      include: { organization: true },
    });
    const login = async () =>
      (await app.get(AuthService).issue(await db.user.findUniqueOrThrow({ where: { id: actor.id }, include: { organization: true } }))).accessToken;
    const payload = { clientMutationId: randomUUID(), property: { expectedRevision: original.revision }, units: [{ configuration: '3_BHK', floor: '9' }] };
    await api()
      .post(`/api/inventory/${original.id}/units`)
      .set(headers(await login()))
      .send(payload)
      .expect(403);
    await db.user.update({ where: { id: actor.id }, data: { delegatedPermissions: ['inventory:view', 'inventory:edit', 'inventory:create'] } });
    await api()
      .post(`/api/inventory/${original.id}/units`)
      .set(headers(await login()))
      .send({ ...payload, property: { ...payload.property, assignedToId: agentId } })
      .expect(403);
    await api()
      .post(`/api/inventory/${original.id}/units`)
      .set(headers(await login()))
      .send(payload)
      .expect(201);
  });
});
