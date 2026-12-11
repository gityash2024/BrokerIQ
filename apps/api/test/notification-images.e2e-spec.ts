import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { pushDevicePlatform, pushDeviceCapabilities, defaultModulePolicies } from '@brokeriq/shared';
import { ModulesService } from '../src/core/features/modules.service';
import { AuditService } from '../src/core/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationImageService } from '../src/core/notifications/notification-image.service';
import { InventoryAccessService } from '../src/modules/inventory/inventory-access.service';
import { InventoryHalfMediaService } from '../src/modules/inventory/inventory-half-media.service';
import { env } from '../src/config/env';

describe('Notification image effective grants and sessions (real PostgreSQL)', () => {
  const db = new PrismaService();
  const suffix = randomUUID();
  let service: NotificationImageService,
    organizationId: string,
    agentId: string,
    adminId: string,
    itemId: string,
    noteId: string,
    token: any,
    sessionId: string;
  let approvedId: string, fullPhoto: Buffer, halfPhoto: Buffer;
  let app: any;
  const sourceUrl = env().PUBLIC_API_URL.replace(/\/$/, '') + '/api/media/f/listing/notificationqa/202612/abcdefghijklmnopqrst';
  const raw = (url: string) => new URL(url).pathname.split('/').at(-1)!;
  beforeAll(async () => {
    const policies = defaultModulePolicies();
    await db.systemSetting.upsert({ where: { key: 'platform.modules' }, create: { key: 'platform.modules', value: policies }, update: { value: policies } });
    organizationId = (await db.organization.create({ data: { name: 'Notification media isolated acceptance', slug: 'notification-media-' + suffix } })).id;
    adminId = (await db.user.create({ data: { name: 'Notification Admin', email: 'admin.' + suffix + '@e2e.test', role: 'BROKER_ADMIN', organizationId } })).id;
    agentId = (await db.user.create({ data: { name: 'Notification Agent', email: 'agent.' + suffix + '@e2e.test', role: 'BROKER_AGENT', organizationId } })).id;
    sessionId = (await db.refreshToken.create({ data: { userId: agentId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) } })).id;
    token = await db.pushToken.create({
      data: {
        userId: agentId,
        token: 'ExpoPushToken[' + suffix + ']',
        platform: pushDevicePlatform('android', { richImages: true, propertyAccessSound: true }, sessionId),
      },
    });
    const item = await db.inventoryItem.create({
      data: { organizationId, createdById: adminId, assignedToId: agentId, photoUrls: [sourceUrl], availability: 'AVAILABLE', privacyRevision: 1 },
    });
    itemId = item.id;
    noteId = (
      await db.notification.create({
        data: {
          userId: agentId,
          kind: 'INVENTORY_ACCESS_APPROVED',
          title: 'Property access',
          link: '/broker/inventory/' + itemId,
          data: { inventoryId: itemId },
        },
      })
    ).id;
    fullPhoto = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#a22' } })
      .png()
      .toBuffer();
    halfPhoto = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#22a' } })
      .webp()
      .toBuffer();
    const storage = {
      read: async (key: string) => ({
        contentType: key.startsWith('rendition/halfmedia/') ? 'image/webp' : 'image/png',
        body: key.startsWith('rendition/halfmedia/') ? halfPhoto : fullPhoto,
      }),
    };
    // Actual canonical grant projection and Half rendition authorization; bytes are
    // in-memory test images, never customer/provider media.
    const half = new InventoryHalfMediaService(db, {} as any, storage as any);
    const access = new InventoryAccessService(db, {} as any, half, { register: () => undefined } as any);
    service = new NotificationImageService(db, storage as any, { source: (url: string) => url } as any, new ModulesService(db, new AuditService(db)), {
      get: (type: any) => (type.name === 'InventoryAccessService' ? access : half),
    } as any);
  });
  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
  });
  it('permits the assigned Full image, then blocks the old projection after individual Half is granted', async () => {
    const url = await service.issue(noteId, token);
    expect(url).toBeTruthy();
    await expect(service.read(raw(url!))).resolves.toBeInstanceOf(Buffer);
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(NotificationImageService)
      .useValue(service)
      .compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    const http = request(app.getHttpServer());
    const image = await http.get(new URL(url!).pathname).expect(200);
    expect(image.headers['cache-control']).toBe('private, no-store, max-age=0');
    expect(image.headers['content-type']).toContain('image/jpeg');
    await http.get('/api/me/notification-images/not-a-valid-token.jpg').expect(404);
    await db.inventoryDetailAccess.create({
      data: { inventoryId: itemId, agentId, status: 'APPROVED', accessMode: 'HALF', expiresAt: new Date(Date.now() + 3600_000) },
    });
    await expect(service.read(raw(url!))).rejects.toThrow();
    expect(await service.issue(noteId, token)).toBeNull();
  });
  it('allows only the approved Half rendition and denies it immediately after approval revoke', async () => {
    const approval = await db.inventoryHalfMedia.create({ data: { inventoryId: itemId, sourceUrl, kind: 'PHOTO', privacyRevision: 1, approvedById: adminId } });
    approvedId = approval.id;
    const url = await service.issue(noteId, token);
    expect(url).toBeTruthy();
    await expect(service.read(raw(url!))).resolves.toBeInstanceOf(Buffer);
    await db.inventoryHalfMedia.update({ where: { id: approvedId }, data: { revokedAt: new Date() } });
    await expect(service.read(raw(url!))).rejects.toThrow();
    expect(await service.issue(noteId, token)).toBeNull();
  });
  it('Sector Full overrides individual Half only while active, then restores the still-valid Half restriction', async () => {
    const grant = await db.inventorySectorDelegation.create({
      data: {
        batchId: randomUUID(),
        organizationId,
        agentId,
        sector: 'Sector 46',
        selectionVersion: 'fixture',
        reviewedById: adminId,
        expiresAt: new Date(Date.now() + 3600_000),
        items: { create: { inventoryId: itemId, inventoryRevision: 1 } },
      },
    });
    const url = await service.issue(noteId, token);
    expect(url).toBeTruthy();
    await expect(service.read(raw(url!))).resolves.toBeInstanceOf(Buffer);
    await db.inventorySectorDelegation.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
    await expect(service.read(raw(url!))).rejects.toThrow();
    expect(await service.issue(noteId, token)).toBeNull();
    expect((await db.inventoryDetailAccess.findUniqueOrThrow({ where: { inventoryId_agentId: { inventoryId: itemId, agentId } } })).accessMode).toBe('HALF');
  });
  it('denies cross-firm/media sessions after logout and token-owner switch without exposing the original source URL', async () => {
    await db.inventoryDetailAccess.update({ where: { inventoryId_agentId: { inventoryId: itemId, agentId } }, data: { accessMode: 'FULL' } });
    const url = await service.issue(noteId, token);
    expect(url).not.toContain(sourceUrl);
    await db.refreshToken.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
    await expect(service.read(raw(url!))).rejects.toThrow();
    await db.refreshToken.update({ where: { id: sessionId }, data: { revokedAt: null } });
    await db.pushToken.update({ where: { id: token.id }, data: { userId: adminId } });
    await expect(service.read(raw(url!))).rejects.toThrow();
  });
  it('projects only the exact incoming image for the currently assigned Agent and denies changed chat/firm/module permissions', async () => {
    await db.pushToken.update({ where: { id: token.id }, data: { userId: agentId } });
    token = await db.pushToken.findUniqueOrThrow({ where: { id: token.id } });
    const lead = await db.lead.create({ data: { organizationId, name: 'Notification isolated lead', phone: suffix, assignedToId: agentId } });
    const conversation = await db.conversation.create({ data: { organizationId, channel: 'WHATSAPP', contactKey: suffix, leadId: lead.id } });
    const imageUrl = env().PUBLIC_API_URL.replace(/\/$/, '') + '/api/media/f/scan/' + organizationId + '/202612/abcdefghijklmnopqrst';
    const message = await db.message.create({ data: { conversationId: conversation.id, direction: 'INBOUND', type: 'IMAGE', mediaUrl: imageUrl } });
    const note = await db.notification.create({
      data: {
        userId: agentId,
        kind: 'NEW_MESSAGE',
        title: 'Incoming image',
        link: '/broker/inbox',
        data: { messageId: message.id, conversationId: conversation.id },
      },
    });
    const url = await service.issue(note.id, token);
    expect(url).toBeTruthy();
    await expect(service.read(raw(url!))).resolves.toBeInstanceOf(Buffer);
    await db.lead.update({ where: { id: lead.id }, data: { assignedToId: adminId } });
    await expect(service.read(raw(url!))).rejects.toThrow();
    expect(await service.issue(note.id, token)).toBeNull();
    await db.lead.update({ where: { id: lead.id }, data: { assignedToId: agentId } });
    await db.user.update({ where: { id: agentId }, data: { agentChatEnabled: false } });
    await expect(service.read(raw(url!))).rejects.toThrow();
    await db.user.update({ where: { id: agentId }, data: { agentChatEnabled: true } });
    const policies = defaultModulePolicies();
    // Module policies apply in the broker-first launch mode; exercise that mode
    // explicitly even when this suite runs alongside the general API regression.
    const previousBrokerFirst = env().BROKER_FIRST;
    try {
      env().BROKER_FIRST = true;
      await db.systemSetting.update({ where: { key: 'platform.modules' }, data: { value: { ...policies, inbox: { ...policies.inbox, state: 'HIDDEN' } } } });
      await expect(service.read(raw(url!))).rejects.toThrow();
    } finally {
      env().BROKER_FIRST = previousBrokerFirst;
      await db.systemSetting.update({ where: { key: 'platform.modules' }, data: { value: policies } });
    }
    const textNote = await db.notification.create({
      data: { userId: agentId, kind: 'NEW_MESSAGE', title: 'Text-only message', data: { conversationId: conversation.id } },
    });
    expect(await service.issue(textNote.id, token)).toBeNull();
    await db.inventoryItem.update({ where: { id: itemId }, data: { photoUrls: [imageUrl] } });
    // Even an image received in an assigned conversation cannot bypass the
    // property's approved-media path by being reused as a chat thumbnail.
    expect(await service.issue(note.id, token)).toBeNull();
    await db.inventoryItem.update({ where: { id: itemId }, data: { photoUrls: [sourceUrl] } });
    await db.conversation.update({ where: { id: conversation.id }, data: { organizationId: null } });
    await expect(service.read(raw(url!))).rejects.toThrow();
  });
  it('binds new push capabilities to the authenticated refresh-session id, ignoring a client-supplied session id', async () => {
    const jwt = new JwtService({ secret: env().JWT_ACCESS_SECRET }).sign({
      sub: agentId,
      role: 'BROKER_AGENT',
      orgId: organizationId,
      sid: sessionId,
      sessionVersion: 0,
    });
    await request(app.getHttpServer())
      .post('/api/me/push-tokens')
      .set('Authorization', 'Bearer ' + jwt)
      .send({
        token: token.token,
        platform: 'android',
        sessionId: 'not-the-authenticated-session',
        capabilities: { richImages: true, propertyAccessSound: true },
      })
      .expect(201);
    const saved = await db.pushToken.findUniqueOrThrow({ where: { id: token.id } });
    expect(pushDeviceCapabilities(saved.platform)).toEqual({ platform: 'android', richImages: true, propertyAccessSound: true, sessionId });
    await request(app.getHttpServer())
      .post('/api/me/push-tokens')
      .send({ token: token.token, platform: 'android', capabilities: { richImages: true, propertyAccessSound: true } })
      .expect(401);
  });
});
