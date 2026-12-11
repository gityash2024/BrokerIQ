import { Injectable, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { canUseBrokerChat, hasDelegatedAccess, storedRolePermissions, pushDeviceCapabilities } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { env } from '../../config/env';
import { LocalStorageService } from '../media/local-storage.service';
import { PropertyPhotoService } from '../media/property-photo.service';
import { ModulesService } from '../features/modules.service';
import type { RequestUser } from '../../common/decorators';
import type { InventoryAccessService } from '../../modules/inventory/inventory-access.service';
import type { InventoryHalfMediaService } from '../../modules/inventory/inventory-half-media.service';

type Claims = { n: string; u: string; t: string; v: string; o: string | null; s: number; e: number; h: string };
/** Optional projection only. Failure never turns an otherwise valid text notification into a failed delivery. */
@Injectable()
export class NotificationImageService {
  private readonly key = Buffer.from(hkdfSync('sha256', Buffer.from(env().ENCRYPTION_MASTER_KEY, 'hex'), 'brokeriq', 'notification-image-v1', 32));
  constructor(
    private readonly db: PrismaService,
    private readonly storage: LocalStorageService,
    private readonly photos: PropertyPhotoService,
    private readonly modules: ModulesService,
    private readonly refs: ModuleRef,
  ) {}

  private encode(claims: Claims) {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = Buffer.concat([cipher.update(JSON.stringify(claims)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
  }
  private decode(raw: string): Claims {
    try {
      if (!/^[A-Za-z0-9_-]{80,1800}$/.test(raw)) throw Error();
      const data = Buffer.from(raw, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', this.key, data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(12, 28));
      const claims = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString());
      if (
        !claims ||
        !['n', 'u', 't', 'v', 'h'].every((k) => typeof claims[k] === 'string') ||
        !Number.isSafeInteger(claims.s) ||
        !Number.isFinite(claims.e) ||
        claims.e <= Date.now() ||
        claims.e > Date.now() + 5 * 60_000
      )
        throw Error();
      return claims;
    } catch {
      throw new NotFoundException('Notification image unavailable');
    }
  }
  private async actor(userId: string) {
    const user = await this.db.user.findFirst({
      where: { id: userId, deletedAt: null, status: 'ACTIVE', OR: [{ organizationId: null }, { organization: { status: 'ACTIVE' } }] },
    });
    if (!user) throw new NotFoundException();
    const actor: RequestUser = {
      id: user.id,
      role: user.role,
      orgId: user.organizationId,
      email: user.email,
      agentChatEnabled: user.agentChatEnabled,
      rolePermissions: storedRolePermissions(user.role, user.delegatedPermissions),
      delegatedPermissions: user.delegatedPermissions,
    };
    return { user, actor };
  }
  private async source(notificationId: string, userId: string) {
    const note = await this.db.notification.findFirst({ where: { id: notificationId, userId } });
    if (!note) throw new NotFoundException();
    const { user, actor } = await this.actor(userId),
      data = (note.data ?? {}) as Record<string, unknown>;
    if (typeof data.inventoryId === 'string') {
      if (
        !actor.orgId ||
        !['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'].includes(actor.role) ||
        !hasDelegatedAccess(actor, 'inventory', 'view')
      )
        throw new NotFoundException();
      await this.modules.assertPath('/inventory', actor.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : actor.role);
      const access = this.refs.get<InventoryAccessService>(require('../../modules/inventory/inventory-access.service').InventoryAccessService, {
        strict: false,
      });
      const item = await this.db.inventoryItem.findFirst({
        where: { id: data.inventoryId, organizationId: actor.orgId, deletedAt: null, ...access.readScope(actor) },
        include: { organization: { select: { name: true } } },
      });
      if (!item) throw new NotFoundException();
      const [visible] = await access.present([item], actor);
      const photo = visible.photoUrls?.[0];
      if (typeof photo !== 'string') throw new NotFoundException();
      if (visible.detailAccessMode === 'HALF') {
        const half = this.refs.get<InventoryHalfMediaService>(require('../../modules/inventory/inventory-half-media.service').InventoryHalfMediaService, {
          strict: false,
        });
        const token = new URL(photo).pathname.split('/').at(-1)!;
        const result = await half.read(token);
        return { body: result.body, user };
      }
      if (visible.detailAccessMode !== 'FULL') throw new NotFoundException();
      const source = this.photos.source(photo, item.propertyCode);
      return { body: await this.localImage(source, /^listing\//), user };
    }
    // Incoming message images are linked by an exact durable message id, never a
    // raw URL or a previous image guessed from a text-only notification.
    if (note.kind !== 'NEW_MESSAGE' || typeof data.messageId !== 'string' || typeof data.conversationId !== 'string') throw new NotFoundException();
    const message = await this.db.message.findFirst({
      where: { id: data.messageId, conversationId: data.conversationId, type: 'IMAGE', direction: 'INBOUND', createdAt: { lte: note.createdAt } },
      include: { conversation: { include: { lead: true } } },
    });
    const conversation = message?.conversation;
    if (
      !message?.mediaUrl ||
      !conversation ||
      !actor.orgId ||
      conversation.organizationId !== actor.orgId ||
      !['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT', 'SUPER_ADMIN'].includes(actor.role) ||
      !canUseBrokerChat(actor) ||
      !hasDelegatedAccess(actor, 'inbox', 'view')
    )
      throw new NotFoundException();
    if (
      actor.role === 'BROKER_AGENT' &&
      (!conversation.lead || conversation.lead.deletedAt || conversation.lead.assignedToId !== actor.id || !hasDelegatedAccess(actor, 'leads', 'view'))
    )
      throw new NotFoundException();
    await this.modules.assertPath('/whatsapp', actor.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : actor.role);
    // A message image already attached to a property follows property grants.
    const linked = await this.db.inventoryItem.findMany({
      where: { organizationId: actor.orgId, deletedAt: null, photoUrls: { has: message.mediaUrl } },
      select: { id: true },
    });
    if (linked.length) throw new NotFoundException('Use the property-reviewed media path');
    return { body: await this.localImage(message.mediaUrl, new RegExp('^scan/' + actor.orgId + '/')), user };
  }
  private async localImage(value: string, permitted: RegExp) {
    const url = new URL(value),
      origin = new URL(env().PUBLIC_API_URL).origin;
    const key = /^\/api\/media\/f\/([A-Za-z0-9_/-]+)$/.exec(url.pathname)?.[1];
    if (url.origin !== origin || url.search || url.hash || !key || !permitted.test(key)) throw new NotFoundException();
    const result = await this.storage.read(key);
    if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(result.contentType) || result.body.length > 12 * 1024 * 1024) throw new NotFoundException();
    return result.body;
  }
  private async jpeg(body: Buffer) {
    return sharp(body, { limitInputPixels: 24_000_000 })
      .rotate()
      .resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 72 })
      .toBuffer();
  }
  async issue(notificationId: string, token: { id: string; userId: string; updatedAt: Date }) {
    try {
      const source = await this.source(notificationId, token.userId),
        body = await this.jpeg(source.body);
      if (body.length > 700 * 1024) return null;
      const encoded = this.encode({
        n: notificationId,
        u: token.userId,
        t: token.id,
        v: token.updatedAt.toISOString(),
        o: source.user.organizationId,
        s: source.user.sessionVersion,
        e: Date.now() + 5 * 60_000,
        h: createHash('sha256').update(body).digest('hex'),
      });
      return env().PUBLIC_API_URL.replace(/\/$/, '') + '/api/me/notification-images/' + encoded + '.jpg';
    } catch {
      return null;
    }
  }
  async read(raw: string) {
    const claims = this.decode(raw.replace(/\.jpg$/, ''));
    const token = await this.db.pushToken.findFirst({ where: { id: claims.t, userId: claims.u, updatedAt: new Date(claims.v) } });
    if (!token) throw new NotFoundException();
    const capability = pushDeviceCapabilities(token.platform);
    if (
      !capability.richImages ||
      !capability.sessionId ||
      !(await this.db.refreshToken.findFirst({
        where: { id: capability.sessionId, userId: claims.u, sessionVersion: claims.s, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
      }))
    )
      throw new NotFoundException();
    const source = await this.source(claims.n, claims.u);
    if (source.user.organizationId !== claims.o || source.user.sessionVersion !== claims.s) throw new NotFoundException();
    const body = await this.jpeg(source.body);
    if (body.length > 700 * 1024 || createHash('sha256').update(body).digest('hex') !== claims.h) throw new NotFoundException();
    return body;
  }
}
