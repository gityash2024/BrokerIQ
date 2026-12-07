import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { inventoryMonth, ROLE_PERMISSIONS_MARKER, defaultRoleModuleGrants } from '@brokeriq/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { RemindersService } from '../src/modules/automation/reminders.service';
import { NotificationsService } from '../src/core/notifications/notifications.service';

describe('Half access on secondary read routes and reminder outbox', () => {
  let app: INestApplication, db: PrismaService, org: string, item: string, lead: string;
  const actors: Record<string, { id: string; token: string }> = {};
  const stamp = Date.now().toString(36);
  const secret = 'PRIVATE-HOUSE-SECONDARY';
  const api = () => request(app.getHttpServer());
  const h = (who = 'agent') => ({ Authorization: 'Bearer ' + actors[who].token });
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(PrismaService);
    org = (await db.organization.create({ data: { name: 'Isolated secondary privacy', slug: 'secondary-half-' + stamp, onboarded: true } })).id;
    for (const [name, role] of [
      ['admin', 'BROKER_ADMIN'],
      ['agent', 'BROKER_AGENT'],
      ['leadOnly', 'BROKER_AGENT'],
    ] as const) {
      const member = await db.user.create({
        data: {
          name,
          role,
          organizationId: org,
          email: `${name}.secondary.${stamp}@e2e.test`,
          ...(role === 'BROKER_AGENT'
            ? {
                delegatedPermissions: [
                  ROLE_PERMISSIONS_MARKER,
                  ...defaultRoleModuleGrants(undefined, role).filter((grant) => name !== 'leadOnly' || !grant.startsWith('inventory:')),
                ],
              }
            : {}),
        },
        include: { organization: true },
      });
      actors[name] = { id: member.id, token: (await app.get(AuthService).issue(member)).accessToken };
    }
    lead = (await db.lead.create({ data: { organizationId: org, assignedToId: actors.agent.id, name: 'Secondary privacy client', phone: '+919744440001' } }))
      .id;
    item = (
      await db.inventoryItem.create({
        data: {
          organizationId: org,
          createdById: actors.admin.id,
          assignedToId: actors.agent.id,
          sector: 'Sector 46',
          houseNo: secret,
          address: secret,
          status: 'ACTIVE',
          availability: 'AVAILABLE',
          verificationStatus: 'VERIFIED',
          directoryMonth: inventoryMonth(),
        },
      })
    ).id;
    await db.inventoryDetailAccess.create({ data: { inventoryId: item, agentId: actors.agent.id, status: 'APPROVED', accessMode: 'HALF' } });
    await db.siteVisit.create({
      data: {
        organizationId: org,
        leadId: lead,
        assignedToId: actors.agent.id,
        inventoryId: item,
        scheduledAt: new Date(),
        address: secret,
        propertySnapshot: {
          kind: 'INVENTORY',
          id: item,
          title: secret,
          address: secret,
          directionsUrl: 'https://maps.google.com/?q=' + secret,
          unknownHistoricalField: secret,
          shortlistedPropertyIds: [item],
          stops: [{ id: item, title: secret, unitLabel: secret, rawNotes: secret }],
        },
      },
    });
    await db.siteVisit.create({
      data: { organizationId: org, leadId: lead, assignedToId: actors.agent.id, inventoryId: item, scheduledAt: new Date(), address: secret },
    });
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    if (db && org) {
      await db.organization.delete({ where: { id: org } });
      await db.user.deleteMany({ where: { id: { in: Object.values(actors).map(({ id }) => id) } } });
    }
    await app?.close();
  });
  it.each(['/api/broker/today', '/api/broker/dashboard'])('projects historical snapshots and legacy linked addresses on %s', async (path) => {
    const response = await api().get(path).set(h()).expect(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    const visits = response.body.visits ?? response.body.todayVisits;
    expect(visits).toHaveLength(2);
    expect(JSON.stringify(visits)).not.toContain(secret);
    expect(visits.every((visit: any) => visit.address === null && visit.inventoryDetailsRestricted)).toBe(true);
    expect(visits.find((visit: any) => visit.propertySnapshot)?.propertySnapshot.shortlistedPropertyIds).toEqual([item]);
    const full = await api().get(path).set(h('admin')).expect(200);
    expect(JSON.stringify(full.body.visits ?? full.body.todayVisits)).toContain(secret);
  });
  it.each([
    ['availability', 'AVAILABLE'],
    ['localities', 'Sector 46'],
  ])('keeps %s counts while masking row labels and hrefs', async (chart, value) => {
    const response = await api().get('/api/broker/dashboard/records').query({ chart, value }).set(h()).expect(200);
    expect(response.body.total).toBe(1);
    expect(response.body.items[0]).toMatchObject({ id: item, label: 'Sector 46', href: '/broker/inventory/' + item });
    expect(JSON.stringify(response.body)).not.toContain(secret);
    const admin = await api().get('/api/broker/dashboard/records').query({ chart, value }).set(h('admin')).expect(200);
    expect(admin.body.items[0].label).toContain(secret);
  });
  it('rechecks Full access and sector precedence instead of permanently masking an assigned agent', async () => {
    await db.inventoryDetailAccess.update({ where: { inventoryId_agentId: { inventoryId: item, agentId: actors.agent.id } }, data: { accessMode: 'FULL' } });
    expect(JSON.stringify((await api().get('/api/broker/today').set(h()).expect(200)).body.visits)).toContain(secret);
    await db.inventoryDetailAccess.update({ where: { inventoryId_agentId: { inventoryId: item, agentId: actors.agent.id } }, data: { accessMode: 'HALF' } });
    const preview = (await api().get('/api/inventory/access/sector-preview').query({ sector: 'Sector 46' }).set(h('admin')).expect(200)).body;
    const grant = (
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
    expect(JSON.stringify((await api().get('/api/broker/dashboard').set(h()).expect(200)).body.todayVisits)).toContain(secret);
    await db.inventorySectorDelegation.updateMany({ where: { batchId: grant.batchId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(JSON.stringify((await api().get('/api/broker/dashboard').set(h()).expect(200)).body.todayVisits)).not.toContain(secret);
  });
  it('masks linked property facts for a lead-only agent even when the property is assigned to them', async () => {
    const member = actors.leadOnly.id;
    const property = await db.inventoryItem.create({
      data: { organizationId: org, createdById: actors.admin.id, assignedToId: member, sector: 'Sector 47', houseNo: secret },
    });
    const assignedLead = await db.lead.create({ data: { organizationId: org, assignedToId: member, name: 'Lead-only client', phone: '+919744440002' } });
    await db.siteVisit.create({
      data: {
        organizationId: org,
        leadId: assignedLead.id,
        assignedToId: member,
        inventoryId: property.id,
        scheduledAt: new Date(),
        address: secret,
        propertySnapshot: { kind: 'INVENTORY', id: property.id, title: secret, address: secret },
      },
    });
    for (const path of ['/api/broker/today', '/api/broker/dashboard']) {
      const response = await api().get(path).set(h('leadOnly')).expect(200);
      const visits = response.body.visits ?? response.body.todayVisits;
      expect(visits).toHaveLength(1);
      expect(visits[0].inventoryDetailsRestricted).toBe(true);
      expect(JSON.stringify(visits)).not.toContain(secret);
    }
  });
  it('projects idempotent create retries, updates and cancellations after a Full to Half downgrade', async () => {
    const where = { inventoryId_agentId: { inventoryId: item, agentId: actors.agent.id } };
    await db.inventoryDetailAccess.update({ where, data: { accessMode: 'FULL' } });
    const body = { leadId: lead, inventoryId: item, clientMutationId: 'retry-privacy-' + stamp, scheduledAt: new Date(Date.now() + 1200000).toISOString() };
    const created = (await api().post('/api/visits').set(h()).send(body).expect(201)).body;
    expect(JSON.stringify(created)).toContain(secret);
    await db.inventoryDetailAccess.update({ where, data: { accessMode: 'HALF' } });
    const retried = (await api().post('/api/visits').set(h()).send(body).expect(201)).body;
    expect(retried.id).toBe(created.id);
    expect(retried.inventoryDetailsRestricted).toBe(true);
    expect(JSON.stringify(retried)).not.toContain(secret);
    const updated = (
      await api()
        .patch('/api/visits/' + created.id)
        .set(h())
        .send({ rating: 5 })
        .expect(200)
    ).body;
    expect(updated.rating).toBe(5);
    expect(updated.inventoryDetailsRestricted).toBe(true);
    expect(JSON.stringify(updated)).not.toContain(secret);
    const cancelled = (
      await api()
        .delete('/api/visits/' + created.id)
        .set(h())
        .expect(200)
    ).body;
    expect(cancelled.status).toBe('CANCELLED');
    expect(JSON.stringify(cancelled)).not.toContain(secret);
    const persisted = await db.siteVisit.findUniqueOrThrow({ where: { id: created.id } });
    expect(JSON.stringify(persisted.propertySnapshot)).toContain(secret);
    expect(await db.siteVisit.count({ where: { organizationId: org, clientMutationId: body.clientMutationId } })).toBe(1);
  });
  it.each(['IN_PERSON', 'VIDEO'])('claims and delivers %s reminders without private address/join URL, including an old queued body', async (mode) => {
    const visit = await db.siteVisit.create({
      data: {
        organizationId: org,
        leadId: lead,
        assignedToId: actors.agent.id,
        inventoryId: item,
        scheduledAt: new Date(Date.now() + 600_000),
        mode,
        address: secret,
        meetingUrl: 'https://meet.example.test/' + secret,
      },
    });
    const reminders = app.get(RemindersService);
    await Promise.all([reminders.enqueueOne('VISIT', visit.id), reminders.enqueueOne('VISIT', visit.id)]);
    const queued = await db.job.findMany({ where: { type: 'automation.reminder-push', payload: { path: ['recordId'], equals: visit.id } } });
    expect(queued).toHaveLength(1);
    const payload = queued[0].payload as any;
    const note = await db.notification.findUniqueOrThrow({ where: { id: payload.notificationId } });
    expect(note.body).toBe('Open the visit for property details');
    expect(JSON.stringify(queued)).not.toContain(secret);
    await db.notification.update({ where: { id: note.id }, data: { body: secret } });
    const dispatch = jest.spyOn(app.get(NotificationsService), 'dispatchSaved').mockResolvedValue();
    await reminders.deliver(payload);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ id: note.id, body: 'Open the visit for property details' }));
    expect((await db.notification.findUniqueOrThrow({ where: { id: note.id } })).body).toBe(secret);
    dispatch.mockRestore();
  });
});
