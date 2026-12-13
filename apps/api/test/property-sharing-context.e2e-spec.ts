import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID, randomBytes } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';

describe('Property sharing history and requirement context', () => {
  let app: INestApplication,
    db: PrismaService,
    admin: string,
    agent: string,
    foreign: string,
    firm: string,
    agentId: string,
    conversationId: string,
    propertyId: string,
    propertyCode: string;
  const uid = randomUUID(),
    h = (token = admin) => ({ Authorization: 'Bearer ' + token }),
    api = () => request(app.getHttpServer());
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    firm = (await db.organization.create({ data: { name: 'Isolated sharing-context verification', slug: 'share-context-' + uid } })).id;
    const other = (await db.organization.create({ data: { name: 'Isolated sharing-context boundary', slug: 'share-context-other-' + uid } })).id;
    for (const [role, organizationId] of [
      ['BROKER_ADMIN', firm],
      ['BROKER_AGENT', firm],
      ['BROKER_ADMIN', other],
    ] as const) {
      const user = await db.user.create({
        data: { role, name: role, organizationId, email: `${role}.${organizationId}.${uid}@e2e.test` },
        include: { organization: true },
      });
      const token = (await app.get(AuthService).issue(user)).accessToken;
      if (organizationId === other) foreign = token;
      else if (role === 'BROKER_AGENT') {
        agent = token;
        agentId = user.id;
      } else admin = token;
    }
    const lead = await db.lead.create({
      data: {
        organizationId: firm,
        name: 'Isolated client',
        phone: '+919999999999',
        source: 'HOUSING',
        assignedToId: agentId,
        requirement: { create: { purpose: 'RENT', bedrooms: [2], propertyTypes: [], localityIds: [], maxBudget: 50000, furnishing: 'FULLY_FURNISHED' } },
      },
    });
    conversationId = (
      await db.conversation.create({ data: { organizationId: firm, channel: 'WHATSAPP', contactKey: '919999999999', leadId: lead.id, unreadCount: 5 } })
    ).id;
    const p = (
      await api()
        .post('/api/inventory')
        .set(h())
        .send({ sector: 'Sector 45', purpose: 'RENT', bhk: 2, monthlyRent: 40000, furnishing: 'FULLY_FURNISHED', assignedToId: agentId })
        .expect(201)
    ).body;
    propertyId = p.id;
    propertyCode = p.propertyCode;
  });
  afterAll(async () => {
    await app?.close();
  });
  it('uses only successful outbound messages for this exact client and keeps unread count untouched', async () => {
    const when = new Date('2026-12-13T10:00:00Z');
    await db.message.create({
      data: { conversationId, direction: 'OUTBOUND', status: 'DELIVERED', body: `Property ID: ${propertyCode}\nPrivate caption not returned`, createdAt: when },
    });
    for (const [direction, status] of [
      ['OUTBOUND', 'FAILED'],
      ['OUTBOUND', 'QUEUED'],
      ['INBOUND', 'RECEIVED'],
    ] as const)
      await db.message.create({
        data: { conversationId, direction, status, body: `Property ID: ${propertyCode}`, createdAt: new Date('2026-12-13T11:00:00Z') },
      });
    const otherLead = await db.lead.create({ data: { organizationId: firm, name: 'Different client', phone: '+919999999998', source: 'HOUSING' } });
    const otherConv = await db.conversation.create({ data: { organizationId: firm, channel: 'WHATSAPP', contactKey: '919999999998', leadId: otherLead.id } });
    await db.message.create({
      data: {
        conversationId: otherConv.id,
        direction: 'OUTBOUND',
        status: 'READ',
        body: `Property ID: ${propertyCode}`,
        createdAt: new Date('2026-12-13T12:00:00Z'),
      },
    });
    const r = (await api().get('/api/inventory/sharing-context').query({ conversationId, ids: propertyId }).set(h(agent)).expect(200)).body;
    expect(r.items[0]).toMatchObject({
      id: propertyId,
      lastSharedAt: when.toISOString(),
      status: 'DELIVERED',
      channel: 'WHATSAPP',
      match: { score: 100, total: 4 },
    });
    expect(r.hasRequirement).toBe(true);
    expect(r.historyLimited).toBe(false);
    expect(JSON.stringify(r)).not.toContain('Private caption');
    expect((await db.conversation.findUniqueOrThrow({ where: { id: conversationId } })).unreadCount).toBe(5);
    await api().get('/api/inventory/sharing-context').query({ conversationId: otherConv.id, ids: propertyId }).set(h(agent)).expect(403);
  });
  it('covers an existing gallery-only message and the same linked client across channels, but never joins unrelated contacts by phone', async () => {
    const gallery = await db.inventoryPhotoGallery.create({
      data: {
        id: randomBytes(24).toString('hex'),
        inventoryId: propertyId,
        createdById: (await db.user.findFirstOrThrow({ where: { organizationId: firm, role: 'BROKER_ADMIN' } })).id,
      },
    });
    const leadId = (await db.conversation.findUniqueOrThrow({ where: { id: conversationId } })).leadId;
    const sms = await db.conversation.create({ data: { organizationId: firm, channel: 'SMS', contactKey: '919999999999', leadId } });
    await db.message.create({
      data: {
        conversationId: sms.id,
        direction: 'OUTBOUND',
        status: 'SENT',
        body: `https://brokeriq.mymultimeds.com/photos/${gallery.id}`,
        createdAt: new Date('2026-12-13T13:00:00Z'),
      },
    });
    // Test URL is configured for an isolated local environment, not a public token or real client send.
    const web = require('../src/config/env').env().PUBLIC_WEB_URL.replace(/\/$/, '');
    await db.message.updateMany({ where: { conversationId: sms.id }, data: { body: `${web}/photos/${gallery.id}` } });
    const r = (await api().get('/api/inventory/sharing-context').query({ conversationId, ids: propertyId }).set(h()).expect(200)).body;
    expect(r.items[0]).toMatchObject({ channel: 'SMS', status: 'SENT', lastSharedAt: '2026-12-13T13:00:00.000Z' });
    await api().get('/api/inventory/sharing-context').query({ conversationId, ids: propertyId }).set(h(foreign)).expect(404);
    await api()
      .get('/api/inventory/sharing-context')
      .query({ conversationId, ids: Array.from({ length: 101 }, (_, i) => 'property' + i).join(',') })
      .set(h())
      .expect(400);
  });
});
