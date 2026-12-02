import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Role } from '@prisma/client';
import request from 'supertest';
import { inventoryDate, inventoryMonth } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { JobsService } from '../src/core/jobs/jobs.service';
import { LeadsService } from '../src/modules/leads/leads.service';
import { NotificationsService } from '../src/core/notifications/notifications.service';

describe('Agent catalogue privacy, shared galleries and lead acceptance', () => {
  let app: INestApplication;
  let db: PrismaService;
  let orgId: string;
  let propertyId: string;
  const actors: Record<string, { id: string; token: string }> = {};
  const stamp = Date.now().toString(36);
  const api = () => request(app.getHttpServer());
  const h = (actor: string) => ({ Authorization: 'Bearer ' + actors[actor].token });
  const photo = 'https://brokeriq.example/api/media/f/listing/firm/property.jpg';
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    orgId = (await db.organization.create({ data: { name: 'Access verification', slug: 'access-' + stamp, onboarded: true } })).id;
    const other = (await db.organization.create({ data: { name: 'Isolated other firm', slug: 'other-access-' + stamp } })).id;
    const specs: [string, Role, string, string[]][] = [
      ['admin', 'BROKER_ADMIN', orgId, []],
      ['agent', 'BROKER_AGENT', orgId, []],
      ['second', 'BROKER_AGENT', orgId, []],
      ['outside', 'BROKER_ADMIN', other, []],
      ['delegate', 'SUB_BROKER_ADMIN', orgId, ['inventory:view', 'inventory:approve_details', 'leads:view', 'leads:assign']],
      ['editor', 'SUB_BROKER_ADMIN', orgId, ['inventory:view', 'inventory:edit']],
      ['limited', 'SUB_BROKER_ADMIN', orgId, ['inventory:view', 'inventory:approve', 'leads:view']],
      ['owner', 'PROPERTY_OWNER', orgId, []],
    ];
    for (const [label, role, organizationId, delegatedPermissions] of specs) {
      const user = await db.user.create({
        data: { name: label, role, organizationId, delegatedPermissions, email: label + '.access.' + stamp + '@e2e.test' },
        include: { organization: true },
      });
      actors[label] = { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    }
    const created = await api()
      .post('/api/inventory')
      .set(h('admin'))
      .send({
        sector: 'Sector 43, House PRIVATE-HOUSE-81',
        houseNo: 'PRIVATE-HOUSE-81',
        address: 'Private address 81',
        contacts: [{ name: 'Private owner', phone: '+919876543210', role: 'OWNER' }],
        purpose: 'RENT',
        monthlyRent: 40000,
        category: 'RESIDENTIAL',
        propertyType: 'BUILDER_FLOOR',
        floor: '1',
        roomKind: 'BHK',
        bhk: 2,
        furnishing: 'FULLY_FURNISHED',
        area: 1000,
        areaUnit: 'SQ_FT',
        photoUrls: [photo],
        notes: 'Private note 9876543210',
        directionsUrl: 'https://www.google.com/maps?q=28.45,77.07',
        directoryMonth: inventoryMonth(),
        availableSince: inventoryDate(new Date(Date.now() + 45 * 86400_000)),
        details: { availableFrom: '2027-01-01', sourceLayout: 'Private House 81', bathrooms: 2 },
      })
      .expect(201);
    propertyId = created.body.id;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('shows another team member’s future property while protecting detail, list and export paths', async () => {
    const detail = (
      await api()
        .get('/api/inventory/' + propertyId)
        .set(h('agent'))
        .expect(200)
    ).body;
    expect(detail).toMatchObject({
      detailAccess: 'LOCKED',
      canEdit: false,
      area: 1000,
      houseNo: null,
      photoUrls: [],
      contacts: [],
      sector: 'Sector 43',
      floor: '1st floor',
    });
    const serialized = JSON.stringify(detail);
    expect(serialized).not.toMatch(/PRIVATE-HOUSE|Private owner|9876543210|28\.45|sourceLayout|property\.jpg/);
    const rows = (await api().get('/api/inventory').query({ folderMode: 'AVAILABLE', currentInventory: 'true' }).set(h('agent')).expect(200)).body;
    expect(rows.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: propertyId, detailAccess: 'LOCKED' })]));
    const csv = await api().get('/api/inventory/export').set(h('agent')).expect(200);
    expect(csv.text).not.toMatch(/PRIVATE-HOUSE|Private owner|9876543210/);
    expect((await api().get('/api/inventory').query({ search: 'PRIVATE-HOUSE-81' }).set(h('agent')).expect(200)).body.items).toEqual([]);
    await api()
      .patch('/api/inventory/' + propertyId)
      .set(h('agent'))
      .send({ monthlyRent: 1 })
      .expect(404);
    await api()
      .post('/api/inventory/' + propertyId + '/photo-gallery')
      .set(h('agent'))
      .expect(400);
  });

  it('records one request on retries and enforces the separate approval permission', async () => {
    await Promise.all(
      [1, 2, 3].map(() =>
        api()
          .post('/api/inventory/' + propertyId + '/access/request')
          .set(h('agent'))
          .expect(201),
      ),
    );
    expect(await db.inventoryDetailAccess.count({ where: { inventoryId: propertyId, agentId: actors.agent.id } })).toBe(1);
    expect(
      await db.notification.count({
        where: { userId: actors.admin.id, kind: 'INVENTORY_ACCESS_REQUESTED', data: { path: ['inventoryId'], equals: propertyId } },
      }),
    ).toBe(1);
    const row = (
      await api()
        .get('/api/inventory/' + propertyId + '/access')
        .set(h('delegate'))
        .expect(200)
    ).body[0];
    await api()
      .post(`/api/inventory/${propertyId}/access/${actors.agent.id}/review`)
      .set(h('limited'))
      .send({ action: 'approve', expectedUpdatedAt: row.updatedAt })
      .expect(403);
    await api()
      .post(`/api/inventory/${propertyId}/access/${actors.agent.id}/review`)
      .set(h('outside'))
      .send({ action: 'approve', expectedUpdatedAt: row.updatedAt })
      .expect(404);
    await api()
      .post(`/api/inventory/${propertyId}/access/${actors.agent.id}/review`)
      .set(h('delegate'))
      .send({ action: 'approve', expectedUpdatedAt: row.updatedAt })
      .expect(201);
    expect(
      (
        await api()
          .get('/api/inventory/' + propertyId)
          .set(h('agent'))
          .expect(200)
      ).body,
    ).toMatchObject({ detailAccess: 'APPROVED', canEdit: false, houseNo: 'PRIVATE-HOUSE-81', photoUrls: [photo] });
    expect(
      (
        await api()
          .get('/api/inventory/' + propertyId)
          .set(h('second'))
          .expect(200)
      ).body.houseNo,
    ).toBeNull();
    await api()
      .patch('/api/inventory/' + propertyId)
      .set(h('agent'))
      .send({ houseNo: 'edited' })
      .expect(404);
  });

  it('shares one opaque gallery link, shows the public Property ID, and preserves the full photo collection', async () => {
    const results = await Promise.all(
      [1, 2].map(() =>
        api()
          .post('/api/inventory/' + propertyId + '/photo-gallery')
          .set(h('agent'))
          .expect(201),
      ),
    );
    expect(results[0].body.url).toBe(results[1].body.url);
    const token = new URL(results[0].body.url).pathname.split('/').pop();
    const publicGallery = (
      await api()
        .get('/api/public/photo-galleries/' + token)
        .expect(200)
    ).body;
    expect(publicGallery.photos).toEqual([photo]);
    expect(publicGallery.caption).toMatch(/^Property ID: BIQ-\d+\n📍 Location: Sector 43/);
    expect(publicGallery.caption).not.toMatch(/PRIVATE-HOUSE|9876543210|Managed by|Transaction|reconfirm|1000/);
    await api()
      .get('/api/public/photo-galleries/' + 'a'.repeat(48))
      .expect(404);
    await api()
      .post('/api/inventory/' + propertyId + '/photo-gallery')
      .set(h('outside'))
      .expect(404);
  });

  it('revokes one Agent without accepting stale approvals and supports a new request', async () => {
    const row = await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.agent.id } } });
    await api()
      .post(`/api/inventory/${propertyId}/access/${actors.agent.id}/review`)
      .set(h('admin'))
      .send({ action: 'revoke', expectedUpdatedAt: row.updatedAt.toISOString() })
      .expect(201);
    await api()
      .post(`/api/inventory/${propertyId}/access/${actors.agent.id}/review`)
      .set(h('delegate'))
      .send({ action: 'approve', expectedUpdatedAt: row.updatedAt.toISOString() })
      .expect(409);
    const locked = (
      await api()
        .get('/api/inventory/' + propertyId)
        .set(h('agent'))
        .expect(200)
    ).body;
    expect(locked).toMatchObject({ detailAccess: 'REVOKED', houseNo: null, contacts: [], photoUrls: [] });
    await api()
      .post('/api/inventory/' + propertyId + '/photo-gallery')
      .set(h('agent'))
      .expect(400);
    await api()
      .post('/api/inventory/' + propertyId + '/access/request')
      .set(h('agent'))
      .expect(201);
    expect((await db.inventoryDetailAccess.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('PENDING');
  });

  it('shows restricted Agents only the selected cover and removes it when the photo is deleted', async () => {
    const detailPath = '/api/inventory/' + propertyId;
    const coverPath = detailPath + '/agent-cover-photo';
    const cover = 'https://brokeriq.example/api/media/f/listing/firm/cover.jpg';
    const source = 'https://brokeriq.example/api/imports/batch/source';
    const get = async (actor: string) => (await api().get(detailPath).set(h(actor)).expect(200)).body;
    const set = (actor: string, url: string | null, expectedRevision: number) => api().patch(coverPath).set(h(actor)).send({ url, expectedRevision });
    const photos = [photo, cover, source];
    const saved = (await api().patch(detailPath).set(h('admin')).send({ photoUrls: photos }).expect(200)).body;
    expect((await get('second')).agentCoverPhotoUrl).toBeNull();
    await Promise.all(['agent', 'limited', 'delegate', 'owner'].map((actor) => set(actor, cover, saved.revision).expect(403)));
    await set('outside', cover, saved.revision).expect(404);
    await set('admin', source, saved.revision).expect(400);
    await set('admin', 'https://brokeriq.example/unattached.jpg', saved.revision).expect(400);
    const selected = (await set('editor', cover, saved.revision).expect(200)).body;
    expect(selected).toMatchObject({ agentCoverPhotoUrl: cover, photoUrls: photos, revision: saved.revision + 1 });
    expect((await set('editor', cover, saved.revision).expect(200)).body.revision).toBe(selected.revision);
    await set('admin', photo, saved.revision).expect(409);
    const restricted = await get('second');
    expect(restricted).toMatchObject({ detailAccess: 'LOCKED', agentCoverPhotoUrl: cover, photoUrls: [], videoUrls: [], contacts: [], houseNo: null });
    expect(JSON.stringify(restricted)).not.toContain(photo);
    expect(JSON.stringify(restricted)).not.toContain(source);
    const list = (await api().get('/api/inventory').query({ folderMode: 'AVAILABLE', currentInventory: 'true' }).set(h('second')).expect(200)).body.items;
    expect(list).toEqual(expect.arrayContaining([expect.objectContaining({ id: propertyId, agentCoverPhotoUrl: cover, photoUrls: [] })]));
    await api()
      .post(detailPath + '/photo-gallery')
      .set(h('second'))
      .expect(400);

    await api()
      .post(detailPath + '/access/grant')
      .set(h('admin'))
      .send({ agentIds: [actors.second.id] })
      .expect(201);
    expect(await get('second')).toMatchObject({ detailAccess: 'APPROVED', photoUrls: photos, houseNo: 'PRIVATE-HOUSE-81' });
    await db.inventoryDetailAccess.update({
      where: { inventoryId_agentId: { inventoryId: propertyId, agentId: actors.second.id } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await get('second')).toMatchObject({ detailAccess: 'EXPIRED', agentCoverPhotoUrl: cover, photoUrls: [] });

    const removed = (await set('admin', null, selected.revision).expect(200)).body;
    expect(removed.photoUrls).toEqual(photos);
    expect((await get('second')).agentCoverPhotoUrl).toBeNull();
    await set('admin', cover, removed.revision).expect(200);
    await api()
      .patch(detailPath)
      .set(h('admin'))
      .send({ photoUrls: [photo] })
      .expect(200);
    expect(await get('admin')).toMatchObject({ agentCoverPhotoUrl: null, photoUrls: [photo] });
    expect((await get('second')).agentCoverPhotoUrl).toBeNull();
  });

  it('keeps notifications and acceptance atomic across retries and reassignment', async () => {
    const lead = await db.lead.create({ data: { organizationId: orgId, name: 'Assignment verification', phone: '+919701188001' } });
    await Promise.all(
      [1, 2].map(() =>
        api()
          .patch('/api/leads/' + lead.id + '/assign')
          .set(h('admin'))
          .send({ assignedToId: actors.agent.id })
          .expect(200),
      ),
    );
    const first = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(first.assignmentId).toBeTruthy();
    expect(await db.notification.count({ where: { userId: actors.agent.id, kind: 'LEAD_ASSIGNED', data: { path: ['leadId'], equals: lead.id } } })).toBe(1);
    await api()
      .post('/api/leads/' + lead.id + '/assignment/accept')
      .set(h('admin'))
      .send({ assignmentId: first.assignmentId })
      .expect(403);
    await Promise.all(
      [1, 2].map(() =>
        api()
          .post('/api/leads/' + lead.id + '/assignment/accept')
          .set(h('agent'))
          .send({ assignmentId: first.assignmentId })
          .expect(201),
      ),
    );
    expect(await db.activity.count({ where: { leadId: lead.id, content: 'Assigned lead accepted' } })).toBe(1);
    expect(
      await db.notification.count({ where: { userId: actors.admin.id, kind: 'LEAD_ASSIGNMENT_ACCEPTED', data: { path: ['leadId'], equals: lead.id } } }),
    ).toBe(1);
    expect(
      await db.notification.findFirstOrThrow({
        where: { userId: actors.admin.id, kind: 'LEAD_ASSIGNMENT_ACCEPTED', data: { path: ['leadId'], equals: lead.id } },
      }),
    ).toMatchObject({ body: 'agent has accepted this lead.' });
    await api()
      .patch('/api/leads/' + lead.id + '/assign')
      .set(h('admin'))
      .send({ assignedToId: actors.delegate.id })
      .expect(200);
    const next = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(next.assignmentAcceptedAt).toBeNull();
    expect(next.assignmentId).not.toBe(first.assignmentId);
    await api()
      .post('/api/leads/' + lead.id + '/assignment/accept')
      .set(h('delegate'))
      .send({ assignmentId: first.assignmentId })
      .expect(409);
    await api()
      .post('/api/leads/' + lead.id + '/assignment/accept')
      .set(h('delegate'))
      .send({ assignmentId: next.assignmentId })
      .expect(201);
    const hidden = await app.get(NotificationsService).hiddenLeadNotifications(actors.delegate.id);
    const notification = await db.notification.findFirstOrThrow({
      where: { userId: actors.delegate.id, kind: 'LEAD_ASSIGNED', data: { path: ['leadId'], equals: lead.id } },
    });
    expect(hidden).not.toContain(notification.id);
  });

  it('grants limited-time inventory details to selected agents and protects all private fields after expiry', async () => {
    const path = '/api/inventory/' + propertyId;
    const body = { agentIds: [actors.agent.id, actors.second.id] };
    await api()
      .post(path + '/access/grant')
      .set(h('agent'))
      .send(body)
      .expect(403);
    await api()
      .post(path + '/access/grant')
      .set(h('limited'))
      .send(body)
      .expect(403);
    await api()
      .post(path + '/access/grant')
      .set(h('outside'))
      .send(body)
      .expect(404);
    await api()
      .post(path + '/access/grant')
      .set(h('delegate'))
      .send(body)
      .expect(201);
    expect(
      (
        await api()
          .post(path + '/access/grant')
          .set(h('admin'))
          .send(body)
          .expect(201)
      ).body.granted,
    ).toBe(0);
    for (const agent of ['agent', 'second']) {
      const item = (await api().get(path).set(h(agent)).expect(200)).body;
      expect(item).toMatchObject({ detailAccess: 'APPROVED', houseNo: 'PRIVATE-HOUSE-81', canEdit: false });
      const duration = new Date(item.detailAccessExpiresAt).getTime() - Date.now();
      expect(duration).toBeGreaterThan(11.9 * 3600_000);
      expect(duration).toBeLessThanOrEqual(12 * 3600_000);
    }
    const lead = await db.lead.create({
      data: { organizationId: orgId, assignedToId: actors.agent.id, name: 'Visit access verification', phone: '+919701188010' },
    });
    const visit = (
      await api()
        .post('/api/visits')
        .set(h('agent'))
        .send({ leadId: lead.id, inventoryId: propertyId, scheduledAt: new Date(Date.now() + 2 * 3600_000).toISOString() })
        .expect(201)
    ).body;
    expect(visit.address).toBe('Private address 81');
    await db.inventoryDetailAccess.updateMany({
      where: { inventoryId: propertyId, agentId: actors.agent.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const leadDetail = (
      await api()
        .get('/api/leads/' + lead.id)
        .set(h('agent'))
        .expect(200)
    ).body;
    expect(leadDetail.visits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: visit.id,
          address: null,
          propertySnapshot: expect.objectContaining({ address: null, directionsUrl: null, houseNo: null }),
        }),
      ]),
    );
    const expired = (await api().get(path).set(h('agent')).expect(200)).body;
    expect(expired).toMatchObject({ detailAccess: 'EXPIRED', houseNo: null, directionsUrl: null, contacts: [], photoUrls: [] });
    expect((await api().get(path).set(h('second')).expect(200)).body.detailAccess).toBe('APPROVED');
    expect((await api().get('/api/inventory').query({ search: 'PRIVATE-HOUSE-81' }).set(h('agent')).expect(200)).body.items).toEqual([]);
    await api()
      .post(path + '/photo-gallery')
      .set(h('agent'))
      .expect(400);
    expect(
      (
        await api()
          .post(path + '/access/request')
          .set(h('agent'))
          .expect(201)
      ).body.status,
    ).toBe('PENDING');
  });

  it('lets only the current assignee decline and returns the lead for reassignment', async () => {
    const lead = await db.lead.create({ data: { organizationId: orgId, name: 'Decline verification', phone: '+919701188009' } });
    const path = '/api/leads/' + lead.id;
    await api()
      .patch(path + '/assign')
      .set(h('admin'))
      .send({ assignedToId: actors.agent.id })
      .expect(200);
    const assigned = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
    const note = await db.notification.findFirstOrThrow({
      where: { userId: actors.agent.id, kind: 'LEAD_ASSIGNED', data: { path: ['leadId'], equals: lead.id } },
    });
    expect(await db.job.findUnique({ where: { key: 'assignment-mobile:' + note.id } })).toMatchObject({
      type: 'lead.assignment-mobile',
      payload: { notificationId: note.id, assignmentId: assigned.assignmentId },
    });
    await api()
      .post(path + '/assignment/decline')
      .set(h('admin'))
      .send({ assignmentId: assigned.assignmentId })
      .expect(403);
    await api()
      .post(path + '/assignment/decline')
      .set(h('agent'))
      .send({ assignmentId: assigned.assignmentId })
      .expect(201);
    expect(await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ assignedToId: null, assignmentId: null });
    await api().get(path).set(h('agent')).expect(404);
    expect(await app.get(NotificationsService).hiddenLeadNotifications(actors.agent.id)).toContain(note.id);
    expect(
      await db.notification.count({ where: { userId: actors.admin.id, kind: 'LEAD_ASSIGNMENT_DECLINED', data: { path: ['leadId'], equals: lead.id } } }),
    ).toBe(1);
    await api()
      .patch(path + '/assign')
      .set(h('admin'))
      .send({ assignedToId: actors.second.id })
      .expect(200);
    const reassigned = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
    await api()
      .post(path + '/assignment/accept')
      .set(h('second'))
      .send({ assignmentId: reassigned.assignmentId })
      .expect(201);
  });

  it('extracts explicit BHK and furnishing while keeping an existing reviewed requirement', async () => {
    const service = app.get(LeadsService);
    const phone = '+919701188002';
    const first = await service.ingest({ orgId, source: 'HOUSING', phone, message: 'Interested in 3 BHK fully furnished in Sector 43' });
    expect(await db.leadRequirement.findUnique({ where: { leadId: first.lead.id } })).toMatchObject({ bedrooms: [3], furnishing: 'FULLY_FURNISHED' });
    await db.leadRequirement.update({ where: { leadId: first.lead.id }, data: { bedrooms: [2], furnishing: 'SEMI_FURNISHED' } });
    await service.ingest({ orgId, source: 'HOUSING', phone, message: 'Interested in 3 BHK fully furnished' });
    expect(await db.leadRequirement.findUnique({ where: { leadId: first.lead.id } })).toMatchObject({ bedrooms: [2], furnishing: 'SEMI_FURNISHED' });
  });
  it('retries assignment push when registration is late and preserves the original in-app notification', async () => {
    const lead = await db.lead.create({ data: { organizationId: orgId, name: 'Push registration verification', phone: '+919701188011' } });
    await api()
      .patch('/api/leads/' + lead.id + '/assign')
      .set(h('admin'))
      .send({ assignedToId: actors.second.id })
      .expect(200);
    const note = await db.notification.findFirstOrThrow({
      where: { userId: actors.second.id, kind: 'LEAD_ASSIGNED', data: { path: ['leadId'], equals: lead.id } },
    });
    const jobs = app.get(JobsService);
    const job = await db.job.findUniqueOrThrow({ where: { key: 'assignment-mobile:' + note.id } });
    const run = async (attempts: number) => {
      const active = await db.job.update({ where: { id: job.id }, data: { status: 'RUNNING', attempts } });
      await (jobs as any).execute(active);
      return db.job.findUniqueOrThrow({ where: { id: job.id } });
    };
    expect(await run(job.maxAttempts)).toMatchObject({ status: 'FAILED', lastError: 'No registered mobile push token for this assignment' });
    const token = 'ExponentPushToken[local-test-' + stamp + ']';
    await api().post('/api/me/push-tokens').set(h('second')).send({ token, platform: 'android' }).expect(201);
    expect(await db.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ status: 'PENDING', attempts: 0, lastError: null });
    const push = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url) !== 'https://exp.host/--/api/v2/push/send') throw new Error('Unexpected external request');
      return new Response(JSON.stringify({ data: [{ status: 'ok', id: 'local-expo-ticket' }] }), { status: 200 });
    });
    try {
      expect(await run(1)).toMatchObject({ status: 'DONE', lastError: null });
      expect(JSON.parse(String(push.mock.calls[0][1]?.body))).toMatchObject([
        { to: token, channelId: 'default', data: { notificationId: note.id, recipientUserId: actors.second.id, leadId: lead.id } },
      ]);
      expect(await db.notification.count({ where: { userId: actors.second.id, kind: 'LEAD_ASSIGNED', data: { path: ['leadId'], equals: lead.id } } })).toBe(1);
      await api().post('/api/me/push-tokens').set(h('second')).send({ token, platform: 'android' }).expect(201);
      expect(await db.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ status: 'DONE', attempts: 1 });
    } finally {
      push.mockRestore();
    }
  });
  it('includes public video only after explicit opt-in, preserves old tokens and permits video-only galleries', async () => {
    const media = await db.inventoryItem.update({
      where: { id: propertyId },
      data: {
        videoUrls: [
          'https://res.cloudinary.com/brokeriq/video/upload/v1/property.mp4',
          'https://brokeriq.example/api/media/f/propertyvideo/private/202612/privatecapture',
        ],
      },
    });
    const old = (
      await api()
        .post('/api/inventory/' + propertyId + '/photo-gallery')
        .set(h('admin'))
        .send({})
        .expect(201)
    ).body;
    const token = new URL(old.url).pathname.split('/').pop();
    await db.inventoryPhotoGallery.update({ where: { inventoryId: propertyId }, data: { includeVideos: false } });
    const previous = (
      await api()
        .get('/api/public/photo-galleries/' + token)
        .expect(200)
    ).body;
    expect(previous.videos).toEqual([]);
    const enabled = (
      await api()
        .post('/api/inventory/' + propertyId + '/photo-gallery')
        .set(h('admin'))
        .send({ includeVideos: true })
        .expect(201)
    ).body;
    expect(enabled.url).toBe(old.url);
    const gallery = (
      await api()
        .get('/api/public/photo-galleries/' + token)
        .expect(200)
    ).body;
    expect(gallery.videos).toEqual([media.videoUrls[0]]);
    expect(JSON.stringify(gallery)).not.toMatch(/PRIVATE-HOUSE|9876543210|privatecapture|ownerPhone/);
    await api()
      .post('/api/inventory/' + propertyId + '/photo-gallery')
      .set(h('outside'))
      .send({ includeVideos: true })
      .expect(404);
    const videoOnly = await db.inventoryItem.create({
      data: { organizationId: orgId, createdById: actors.admin.id, purpose: 'RENT', videoUrls: [media.videoUrls[0]] },
    });
    await api()
      .post('/api/inventory/' + videoOnly.id + '/photo-gallery')
      .set(h('admin'))
      .send({})
      .expect(400);
    const created = (
      await api()
        .post('/api/inventory/' + videoOnly.id + '/photo-gallery')
        .set(h('admin'))
        .send({ includeVideos: true })
        .expect(201)
    ).body;
    const only = (
      await api()
        .get('/api/public/photo-galleries/' + new URL(created.url).pathname.split('/').pop())
        .expect(200)
    ).body;
    expect(only.photos).toEqual([]);
    expect(only.videos).toEqual([media.videoUrls[0]]);
  });

  it('media selections use separate immutable tokens and never broaden a photos-only link', async () => {
    const before = await db.inventoryItem.update({
      where: { id: propertyId },
      data: { photoUrls: ['https://example.test/property.jpg'], videoUrls: ['https://res.cloudinary.com/brokeriq/video/upload/v1/property.mp4'] },
    });
    const make = async (mediaMode: string) =>
      (
        await api()
          .post('/api/inventory/' + propertyId + '/photo-gallery')
          .set(h('admin'))
          .send({ mediaMode })
          .expect(201)
      ).body.url;
    const read = async (url: string) =>
      (
        await api()
          .get('/api/public/photo-galleries/' + new URL(url).pathname.split('/').pop())
          .expect(200)
      ).body;
    const photo = await make('PHOTOS'),
      video = await make('VIDEOS'),
      both = await make('BOTH');
    expect(new Set([photo, video, both]).size).toBe(3);
    expect((await read(photo)).videos).toEqual([]);
    expect((await read(video)).photos).toEqual([]);
    expect((await read(video)).videos).toEqual(before.videoUrls);
    expect((await read(both)).videos).toEqual(before.videoUrls);
    expect((await read(photo)).videos).toEqual([]);
    expect(await make('PHOTOS')).toBe(photo);
    await api()
      .post('/api/inventory/' + propertyId + '/photo-gallery')
      .set(h('outside'))
      .send({ mediaMode: 'BOTH' })
      .expect(404);
  });
  it('multi-sector and configuration filters compose with all existing firm and availability boundaries', async () => {
    const query = {
      selectedSectors: 'Sector 27,Sector 28',
      purposes: 'RENT,SALE',
      configurations: '2,3',
      furnishings: 'FULLY_FURNISHED,SEMI_FURNISHED',
      folderMode: 'AVAILABLE',
    };
    const result = (await api().get('/api/inventory').set(h('admin')).query(query).expect(200)).body;
    for (const item of result.items) {
      expect(['Sector 27', 'Sector 28', '27', '28']).toContain(item.sector);
      expect([2, 3]).toContain(item.bhk);
      expect(item.organizationId).toBe(orgId);
    }
    const raw = (app.get(InventoryService) as any).filterWhere(query, { id: actors.admin.id, role: 'BROKER_ADMIN', orgId });
    expect(JSON.stringify(raw)).toContain('Sector 27');
    expect(JSON.stringify(raw)).toContain('Sector 28');
    expect(JSON.stringify(raw)).toContain('FULLY_FURNISHED');
  });
});
