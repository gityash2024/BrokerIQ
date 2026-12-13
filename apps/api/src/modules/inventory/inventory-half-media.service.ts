import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { InventoryHalfMedia, Prisma } from '@prisma/client';
import { clientPropertyShare, hasDelegatedAccess, storedRolePermissions, type InventoryHalfMediaReview } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { PropertyPhotoService, renderPropertyPhoto } from '../../core/media/property-photo.service';
import { LocalStorageService } from '../../core/media/local-storage.service';
import { env } from '../../config/env';
import type { RequestUser } from '../../common/decorators';
import { requireOrg } from '../../common/utils';
import { IntegrationNotConfiguredException } from '../../common/exceptions';
import { HALF_VIDEO_LIMIT, sanitizeHalfVideo } from './half-media-video';

const localVideo = /^\/api\/media\/f\/(listing\/[A-Za-z0-9_-]{1,64}\/\d{6}\/[A-Za-z0-9]{20})$/;
const tokenPrefix = 'inventory-half-media/v1.';
const reviewPrefix = 'inventory-half-review/v1.';
const previewTtl = 10 * 60_000;
const previewActorBytes = 300 * 1024 * 1024;
const photoLimit = 20 * 1024 * 1024;
type ReviewClaims = {
  type: 'review';
  actorId: string;
  inventoryId: string;
  organizationId: string;
  revision: number;
  privacyRevision: number;
  sourceUrl: string;
  kind: 'PHOTO' | 'VIDEO';
  sourceHash: string;
  previewHash: string;
  previewId: string;
  exp: number;
};

@Injectable()
export class InventoryHalfMediaService implements OnModuleInit {
  private readonly preparing = new Map<string, Promise<{ body: Buffer; contentType: string; exp: number }>>();
  private readonly activeOptions = new Set<string>();
  private cleanupCursor = 0;
  constructor(
    private readonly db: PrismaService,
    private readonly photos: PropertyPhotoService,
    private readonly storage: LocalStorageService,
  ) {}
  async onModuleInit() {
    await this.cleanupPreviews();
  }
  private organization(user: RequestUser) {
    if (!['BROKER_ADMIN', 'SUPER_ADMIN'].includes(user.role) || user.delegatedActor || !hasDelegatedAccess(user, 'inventory', 'view', 'approve_details'))
      throw new ForbiddenException('Admin property privacy review permission required');
    return user.role === 'SUPER_ADMIN' ? undefined : requireOrg(user);
  }
  private sign(body: string) {
    return createHmac('sha256', env().JWT_ACCESS_SECRET)
      .update(tokenPrefix + body)
      .digest();
  }
  private reviewSign(body: string) {
    return createHmac('sha256', env().JWT_ACCESS_SECRET)
      .update(reviewPrefix + body)
      .digest();
  }
  private digest(body: Buffer) {
    return createHash('sha256').update(body).digest('hex');
  }
  private previewOwner(actorId: string) {
    return createHash('sha256').update(actorId).digest('hex').slice(0, 20);
  }
  private previewKey(actorId: string, previewId: string) {
    return `halfpreview/${this.previewOwner(actorId)}/200001/${previewId}`;
  }
  private async previewFiles(owner: string) {
    const root = env().MEDIA_ROOT;
    if (!root || !/^[a-f0-9]{20}$/.test(owner)) return [];
    const directory = join(root, 'halfpreview', owner, '200001');
    const files: { path: string; size: number; mtimeMs: number }[] = [];
    for (const name of await readdir(directory).catch(() => [] as string[])) {
      if (!/^[a-f0-9]{20}(?:\.[a-f0-9]+\.tmp)?$/.test(name)) continue;
      const path = join(directory, name);
      const file = await stat(path).catch(() => null);
      if (!file?.isFile()) continue;
      if (file.mtimeMs + previewTtl <= Date.now()) {
        try {
          await rm(path, { force: true });
          continue;
        } catch {
          /* Failed deletions still count against the quota. */
        }
      }
      files.push({ path, size: file.size, mtimeMs: file.mtimeMs });
    }
    return files;
  }
  @Cron('0 * * * * *')
  async cleanupPreviews() {
    if (!env().JOBS_ENABLED) return;
    const root = env().MEDIA_ROOT;
    if (!root) return;
    const owners = (await readdir(join(root, 'halfpreview')).catch(() => [] as string[])).filter((name) => /^[a-f0-9]{20}$/.test(name)).sort();
    // Rotate through this dedicated cache only; source and approved rendition directories are never touched.
    for (let offset = 0; offset < Math.min(100, owners.length); offset++) await this.previewFiles(owners[(this.cleanupCursor + offset) % owners.length]);
    if (owners.length) this.cleanupCursor = (this.cleanupCursor + 100) % owners.length;
  }
  private renditionKey(id: string) {
    return `rendition/halfmedia/200001/${createHash('sha256')
      .update('v1:' + id)
      .digest('hex')
      .slice(0, 20)}`;
  }
  private async discardRenditions(ids: string[]) {
    const root = env().MEDIA_ROOT;
    if (root) await Promise.all(ids.map((id) => rm(join(root, this.renditionKey(id)), { force: true }).catch(() => undefined)));
  }
  private videoLocation(value: string) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new BadRequestException('Invalid property video URL');
    }
    if (url.username || url.password || url.hash || url.search) throw new BadRequestException('Invalid property video URL');
    const key = url.origin === new URL(env().PUBLIC_API_URL).origin && localVideo.exec(url.pathname)?.[1];
    if (key) return { key };
    if (url.origin !== 'https://res.cloudinary.com' || !/^\/[\w-]+\/video\/upload\//.test(url.pathname))
      throw new BadRequestException('Import this video into BrokerIQ media before approving it for Half access');
    return { url };
  }

  private async source(value: string, kind: 'PHOTO' | 'VIDEO') {
    let location: { key?: string; url?: URL };
    if (kind === 'VIDEO') location = this.videoLocation(value);
    else {
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        throw new BadRequestException('Invalid property photo URL');
      }
      if (url.username || url.password || url.hash || url.search) throw new BadRequestException('Invalid property photo URL');
      const key = url.origin === new URL(env().PUBLIC_API_URL).origin && localVideo.exec(url.pathname)?.[1];
      if (key) location = { key };
      else if (url.origin === 'https://res.cloudinary.com' && /^\/[\w-]+\/image\/upload\//.test(url.pathname)) location = { url };
      else throw new BadRequestException('Import this photo into BrokerIQ media before reviewing it for Half access');
    }
    const limit = kind === 'VIDEO' ? HALF_VIDEO_LIMIT : photoLimit;
    const result = location.key ? await this.storage.read(location.key) : await this.fetchSource(location.url!, kind, limit);
    if (!result.contentType.startsWith(kind === 'VIDEO' ? 'video/' : 'image/') || !result.body.length || result.body.length > limit)
      throw new BadRequestException('Invalid property media');
    return result;
  }

  private readReviewToken(token: string): ReviewClaims {
    const unavailable = () => new ConflictException('Media review expired or changed. Reload and preview the current media again.');
    if (typeof token !== 'string' || token.length > 6000) throw unavailable();
    const [body, signature, extra] = token.split('.');
    if (!body || !signature || extra) throw unavailable();
    const expected = this.reviewSign(body),
      received = Buffer.from(signature, 'base64url');
    if (signature !== received.toString('base64url') || expected.length !== received.length || !timingSafeEqual(expected, received)) throw unavailable();
    let claims: ReviewClaims;
    try {
      claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    } catch {
      throw unavailable();
    }
    if (
      !claims ||
      claims.type !== 'review' ||
      !['actorId', 'inventoryId', 'organizationId', 'sourceUrl'].every((key) => typeof claims[key as keyof ReviewClaims] === 'string') ||
      !['PHOTO', 'VIDEO'].includes(claims.kind) ||
      !Number.isInteger(claims.revision) ||
      !Number.isInteger(claims.privacyRevision) ||
      !/^[a-f0-9]{64}$/.test(claims.sourceHash) ||
      !/^[a-f0-9]{64}$/.test(claims.previewHash) ||
      !/^[a-f0-9]{20}$/.test(claims.previewId) ||
      !Number.isFinite(claims.exp) ||
      claims.exp <= Date.now()
    )
      throw unavailable();
    return claims;
  }

  private async snapshot(
    item: { id: string; revision: number; privacyRevision: number; propertyCode: string; organizationId: string; organization: { name: string } },
    sourceUrl: string,
    kind: 'PHOTO' | 'VIDEO',
    user: RequestUser,
  ) {
    const source = await this.source(sourceUrl, kind);
    const sourceHash = this.digest(source.body);
    const previewId = this.digest(
      Buffer.from(JSON.stringify([user.id, item.id, item.revision, item.privacyRevision, sourceUrl, kind, sourceHash, item.organization.name])),
    ).slice(0, 20);
    const key = this.previewKey(user.id, previewId);
    const filePath = join(env().MEDIA_ROOT!, key);
    let preview: { body: Buffer; contentType: string; exp: number } | undefined;
    const existing = await stat(filePath).catch(() => null);
    if (existing && existing.mtimeMs + previewTtl > Date.now()) preview = { ...(await this.storage.read(key)), exp: Math.floor(existing.mtimeMs + previewTtl) };
    if (!preview) {
      let work = this.preparing.get(key);
      if (!work) {
        if (this.preparing.size >= 4) throw new BadRequestException('Media privacy previews are busy. Retry shortly.');
        work = (async () => {
          const body =
            kind === 'PHOTO' ? await renderPropertyPhoto(source.body, item.propertyCode, item.organization.name) : await sanitizeHalfVideo(source.body);
          const files = await this.previewFiles(this.previewOwner(user.id));
          if (files.length >= 60 || files.reduce((size, file) => size + file.size, 0) + body.length + 512 > previewActorBytes)
            throw new BadRequestException('Privacy preview storage limit reached. Retry after older previews expire.');
          const contentType = kind === 'PHOTO' ? 'image/webp' : 'video/mp4';
          await this.storage.store(key, contentType, body, true);
          const saved = await stat(filePath);
          return { body, contentType, exp: Math.floor(saved.mtimeMs + previewTtl) };
        })().finally(() => this.preparing.delete(key));
        this.preparing.set(key, work);
      }
      preview = await work;
    }
    const claims: ReviewClaims = {
      type: 'review',
      actorId: user.id,
      inventoryId: item.id,
      organizationId: item.organizationId,
      revision: item.revision,
      privacyRevision: item.privacyRevision,
      sourceUrl,
      kind,
      sourceHash,
      previewHash: this.digest(preview.body),
      previewId,
      exp: preview.exp,
    };
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const reviewToken = body + '.' + this.reviewSign(body).toString('base64url');
    return { reviewToken, previewUrl: env().PUBLIC_API_URL.replace(/\/$/, '') + `/api/inventory/${item.id}/half-media/preview/${reviewToken}` };
  }

  urls(item: { privacyRevision?: number }, approvals: InventoryHalfMedia[], agentId: string, expiresAt: Date | null) {
    const exp = Math.min(expiresAt?.getTime() ?? Infinity, Date.now() + 24 * 3600000);
    const media = approvals
      .filter((row) => !row.revokedAt && row.privacyRevision === item.privacyRevision)
      .map((row) => {
        const body = Buffer.from(JSON.stringify({ approvalId: row.id, agentId, exp })).toString('base64url');
        return {
          kind: row.kind,
          url:
            env().PUBLIC_API_URL.replace(/\/$/, '') +
            '/api/media/property-half/' +
            body +
            '.' +
            this.sign(body).toString('base64url') +
            (row.kind === 'VIDEO' ? '.mp4' : '.webp'),
        };
      });
    return {
      photoUrls: media.filter((row) => row.kind === 'PHOTO').map((row) => row.url),
      videoUrls: media.filter((row) => row.kind === 'VIDEO').map((row) => row.url),
    };
  }

  async options(id: string, user: RequestUser) {
    const organizationId = this.organization(user);
    const item = await this.db.inventoryItem.findFirst({
      where: { id, organizationId, deletedAt: null },
      include: { organization: { select: { name: true } }, halfMedia: { where: { revokedAt: null } } },
    });
    if (!item) throw new NotFoundException('Property not found');
    const shown = this.photos.inventory(item);
    const rows = [
      ...item.photoUrls.map((sourceUrl, index) => ({ url: shown.photoUrls[index], sourceUrl, kind: 'PHOTO' as const })),
      ...item.videoUrls.map((sourceUrl) => ({ url: sourceUrl, sourceUrl, kind: 'VIDEO' as const })),
    ];
    const media: { url: string; kind: 'PHOTO' | 'VIDEO'; approved: boolean; previewUrl: string | null; reviewToken: string | null; previewError?: string }[] =
      [];
    const busy = this.activeOptions.has(user.id);
    if (!busy) this.activeOptions.add(user.id);
    const deadline = Date.now() + 30_000;
    try {
      if (!busy && this.storage.enabled) await this.previewFiles(this.previewOwner(user.id)).catch(() => undefined);
      for (const row of rows) {
        const summary = {
          url: row.url,
          kind: row.kind,
          approved: item.halfMedia.some(
            (approved) =>
              approved.sourceUrl === row.sourceUrl && approved.kind === row.kind && !approved.revokedAt && approved.privacyRevision === item.privacyRevision,
          ),
        };
        try {
          if (!this.storage.enabled) throw new IntegrationNotConfiguredException('private_storage');
          if (busy) throw new BadRequestException('Another privacy preview is preparing. Refresh shortly.');
          if (Date.now() >= deadline) throw new BadRequestException('Preview preparation limit reached. Refresh to continue reviewing.');
          media.push({ ...summary, ...(await this.snapshot(item, row.sourceUrl, row.kind, user)) });
        } catch (error) {
          const previewError =
            error instanceof BadRequestException
              ? error.message
              : error instanceof IntegrationNotConfiguredException
                ? 'Privacy preview processing is not configured.'
                : 'Privacy preview unavailable. Refresh or import this media again.';
          media.push({ ...summary, previewUrl: null, reviewToken: null, previewError });
        }
      }
      return { revision: item.revision, privacyRevision: item.privacyRevision, media };
    } finally {
      if (!busy) this.activeOptions.delete(user.id);
    }
  }

  async preview(id: string, token: string, user: RequestUser) {
    const organizationId = this.organization(user);
    const claims = this.readReviewToken(token);
    if (claims.actorId !== user.id || claims.inventoryId !== id) throw new NotFoundException('Privacy preview not found');
    const member = await this.db.user.findFirst({
      where: {
        id: user.id,
        role: user.role,
        status: 'ACTIVE',
        deletedAt: null,
        ...(user.role === 'SUPER_ADMIN' ? {} : { organizationId, organization: { status: 'ACTIVE' } }),
      },
      select: { role: true, delegatedPermissions: true },
    });
    if (
      !member ||
      !hasDelegatedAccess(
        { role: member.role, rolePermissions: storedRolePermissions(member.role, member.delegatedPermissions) },
        'inventory',
        'view',
        'approve_details',
      )
    )
      throw new ForbiddenException('Admin property privacy review permission required');
    const item = await this.db.inventoryItem.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: { organizationId: true, revision: true, privacyRevision: true, photoUrls: true, videoUrls: true },
    });
    if (
      !item ||
      item.organizationId !== claims.organizationId ||
      item.revision !== claims.revision ||
      item.privacyRevision !== claims.privacyRevision ||
      !(claims.kind === 'PHOTO' ? item.photoUrls : item.videoUrls).includes(claims.sourceUrl)
    )
      throw new ConflictException('Property changed. Reload and preview the current media again.');
    const result = await this.storage.read(this.previewKey(user.id, claims.previewId)).catch(() => {
      throw new ConflictException('Privacy preview expired. Reload and preview the current media again.');
    });
    if (this.digest(result.body) !== claims.previewHash || result.contentType !== (claims.kind === 'PHOTO' ? 'image/webp' : 'video/mp4'))
      throw new ConflictException('Privacy preview changed. Reload and preview the current media again.');
    return result;
  }

  async review(id: string, input: InventoryHalfMediaReview, user: RequestUser) {
    const organizationId = this.organization(user);
    if (!this.storage.enabled)
      throw new IntegrationNotConfiguredException('private_storage', 'Half media privacy review requires encrypted server media storage.');
    const before = await this.db.inventoryItem.findFirst({
      where: { id, organizationId, deletedAt: null },
      include: { organization: { select: { name: true } } },
    });
    if (!before) throw new NotFoundException('Property not found');
    if (before.revision !== input.expectedRevision) throw new ConflictException('Property changed. Reload and review the media again.');
    const chosen = input.media.map((row) => ({
      id: randomUUID(),
      kind: row.kind,
      sourceUrl: row.kind === 'PHOTO' ? this.photos.source(row.url, before.propertyCode) : row.url,
      reviewToken: row.reviewToken,
    }));
    const keys = chosen.map((row) => row.kind + ':' + row.sourceUrl);
    if (new Set(keys).size !== keys.length) throw new BadRequestException('Select each media item once');
    const prepared: string[] = [];
    let obsolete: string[] = [];
    let committed = false;
    try {
      for (const row of chosen) {
        if (!(row.kind === 'PHOTO' ? before.photoUrls : before.videoUrls).includes(row.sourceUrl))
          throw new BadRequestException('Only current property media can be approved');
        const claims = this.readReviewToken(row.reviewToken);
        if (
          claims.actorId !== user.id ||
          claims.inventoryId !== id ||
          claims.organizationId !== before.organizationId ||
          claims.revision !== input.expectedRevision ||
          claims.privacyRevision !== before.privacyRevision ||
          claims.sourceUrl !== row.sourceUrl ||
          claims.kind !== row.kind
        )
          throw new ConflictException('Media review changed. Reload and preview the current media again.');
        const frozen = await this.preview(id, row.reviewToken, user);
        const current = await this.source(row.sourceUrl, row.kind);
        if (this.digest(current.body) !== claims.sourceHash) throw new ConflictException('Media file changed. Reload and preview the current media again.');
        // Sharing copies exactly the sanitized snapshot the Admin was shown, never mutable source bytes.
        await this.storage.store(this.renditionKey(row.id), frozen.contentType, frozen.body, true);
        prepared.push(row.id);
      }
      const result = await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id=${id} FOR UPDATE`;
        const item = await tx.inventoryItem.findFirst({
          where: { id, organizationId, deletedAt: null },
          include: { organization: { select: { name: true } } },
        });
        if (!item) throw new NotFoundException('Property not found');
        if (item.revision !== input.expectedRevision || item.privacyRevision !== before.privacyRevision)
          throw new ConflictException('Property changed. Reload and review the media again.');
        for (const row of chosen) this.readReviewToken(row.reviewToken);
        obsolete = (await tx.inventoryHalfMedia.findMany({ where: { inventoryId: id, revokedAt: null }, select: { id: true } })).map((row) => row.id);
        await tx.inventoryHalfMedia.updateMany({ where: { inventoryId: id, revokedAt: null }, data: { revokedAt: new Date() } });
        if (chosen.length)
          await tx.inventoryHalfMedia.createMany({
            data: chosen.map(({ reviewToken: _reviewToken, ...row }) => ({
              ...row,
              inventoryId: id,
              privacyRevision: item.privacyRevision,
              approvedById: user.id,
            })),
          });
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            organizationId: item.organizationId,
            entity: 'InventoryItem',
            entityId: id,
            action: 'inventory.half_media.review',
            meta: { privacyRevision: item.privacyRevision, approvedCount: chosen.length },
          },
        });
        return { approvedCount: chosen.length, privacyRevision: item.privacyRevision };
      });
      committed = true;
      return result;
    } finally {
      // Keep only current approval renditions; failed preflights cannot accumulate a cache.
      await this.discardRenditions(committed ? obsolete : prepared);
    }
  }

  /** Only a caller that rechecks its current public-link scope may read this frozen rendition. */
  async readReviewedRendition(id: string, inventoryId: string) {
    const eligible = async () => {
      const row = await this.db.inventoryHalfMedia.findFirst({ where: { id, inventoryId, revokedAt: null }, include: { inventory: true } });
      if (
        !row ||
        row.inventory.deletedAt ||
        row.privacyRevision !== row.inventory.privacyRevision ||
        !(row.kind === 'PHOTO' ? row.inventory.photoUrls : row.inventory.videoUrls).includes(row.sourceUrl)
      )
        throw new NotFoundException('Media unavailable');
      return row;
    };
    const row = await eligible();
    const data = await this.storage.read(this.renditionKey(id));
    if (data.contentType !== (row.kind === 'PHOTO' ? 'image/webp' : 'video/mp4')) throw new NotFoundException('Media unavailable');
    await eligible();
    return data;
  }

  async read(rawToken: string) {
    const token = rawToken.replace(/\.(?:mp4|webp)$/, '');
    if (token.length > 1500) throw new NotFoundException('Media access ended');
    const [body, encoded, extra] = token.split('.');
    if (!body || !encoded || extra) throw new NotFoundException('Media access ended');
    const expected = this.sign(body),
      received = Buffer.from(encoded, 'base64url');
    if (encoded !== received.toString('base64url') || expected.length !== received.length || !timingSafeEqual(expected, received))
      throw new NotFoundException('Media access ended');
    let claims: { approvalId?: string; agentId?: string; exp?: number };
    try {
      claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    } catch {
      throw new NotFoundException('Media access ended');
    }
    if (
      !claims ||
      typeof claims !== 'object' ||
      typeof claims.approvalId !== 'string' ||
      typeof claims.agentId !== 'string' ||
      typeof claims.exp !== 'number' ||
      !Number.isFinite(claims.exp) ||
      claims.exp <= Date.now()
    )
      throw new NotFoundException('Media access ended');
    const approval = await this.db.inventoryHalfMedia.findUnique({
      where: { id: claims.approvalId },
      include: { inventory: { include: { organization: { select: { name: true } } } } },
    });
    const item = approval?.inventory;
    if (
      !approval ||
      !item ||
      item.deletedAt ||
      approval.revokedAt ||
      approval.privacyRevision !== item.privacyRevision ||
      !(approval.kind === 'PHOTO' ? item.photoUrls : item.videoUrls).includes(approval.sourceUrl)
    )
      throw new NotFoundException('Media access ended');
    const now = new Date();
    const agent = await this.db.user.findFirst({
      where: {
        id: claims.agentId,
        organizationId: item.organizationId,
        role: 'BROKER_AGENT',
        deletedAt: null,
        status: 'ACTIVE',
        organization: { status: 'ACTIVE' },
      },
      select: { id: true, role: true, delegatedPermissions: true },
    });
    if (agent && !hasDelegatedAccess({ role: agent.role, rolePermissions: storedRolePermissions(agent.role, agent.delegatedPermissions) }, 'inventory', 'view'))
      throw new NotFoundException('Media access ended');
    const authorized =
      agent &&
      (await this.db.inventoryItem.findFirst({
        where: {
          id: item.id,
          OR: [
            { createdById: agent.id },
            { assignedToId: agent.id },
            { detailAccess: { some: { agentId: agent.id, status: 'APPROVED', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } } },
            { sectorAccess: { some: { delegation: { is: { agentId: agent.id, revokedAt: null, expiresAt: { gt: now } } } } } },
          ],
        },
        select: { id: true },
      }));
    if (!authorized) throw new NotFoundException('Media access ended');
    const result = await this.storage.read(this.renditionKey(approval.id));
    if (result.contentType !== (approval.kind === 'PHOTO' ? 'image/webp' : 'video/mp4')) throw new NotFoundException('Media unavailable');
    return result;
  }

  private async galleryScope(inventoryId: string, agentId: string, transaction: Prisma.TransactionClient | PrismaService = this.db) {
    const now = new Date();
    const agent = await transaction.user.findFirst({
      where: { id: agentId, role: 'BROKER_AGENT', status: 'ACTIVE', deletedAt: null, organization: { status: 'ACTIVE' } },
    });
    if (
      !agent ||
      !hasDelegatedAccess({ role: agent.role, rolePermissions: storedRolePermissions(agent.role, agent.delegatedPermissions) }, 'inventory', 'view')
    )
      throw new NotFoundException('Photo gallery access has ended');
    const item = await transaction.inventoryItem.findFirst({
      where: {
        id: inventoryId,
        organizationId: agent.organizationId!,
        deletedAt: null,
        detailAccess: { some: { agentId, accessMode: 'HALF', status: 'APPROVED', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } },
        NOT: { sectorAccess: { some: { delegation: { is: { agentId, revokedAt: null, expiresAt: { gt: now } } } } } },
      },
      include: { halfMedia: { where: { revokedAt: null } }, detailAccess: { where: { agentId } } },
    });
    if (!item) throw new NotFoundException('Photo gallery access has ended');
    return item;
  }

  async createGallery(
    inventoryId: string,
    user: RequestUser,
    options: { mediaMode?: 'PHOTOS' | 'VIDEOS' | 'BOTH'; includeVideos?: boolean },
    transaction: Prisma.TransactionClient | PrismaService = this.db,
  ) {
    if (user.role !== 'BROKER_AGENT' || user.delegatedActor) throw new ForbiddenException('Half media sharing requires the receiving agent');
    const item = await this.galleryScope(inventoryId, user.id, transaction);
    const grant = item.detailAccess[0];
    const mode = options.mediaMode ?? (options.includeVideos ? 'BOTH' : 'PHOTOS');
    const approvalIds = item.halfMedia
      .filter((row) => row.privacyRevision === item.privacyRevision && (mode === 'BOTH' || row.kind === (mode === 'VIDEOS' ? 'VIDEO' : 'PHOTO')))
      .map((row) => row.id);
    if (!approvalIds.length) throw new BadRequestException('This property has no approved media in the selected option');
    const exp = Math.min(grant.expiresAt?.getTime() ?? Infinity, Date.now() + 24 * 3600000);
    const body = Buffer.from(
      JSON.stringify({
        type: 'gallery',
        inventoryId,
        agentId: user.id,
        privacyRevision: item.privacyRevision,
        grantVersion: grant.updatedAt.getTime(),
        approvalIds,
        exp,
      }),
    ).toString('base64url');
    return { id: 'h.' + body + '.' + this.sign(body).toString('base64url'), expiresAt: new Date(exp) };
  }

  async readGallery(token: string, transaction: Prisma.TransactionClient | PrismaService = this.db) {
    if (token.length > 9000) throw new NotFoundException('Photo gallery not found');
    const [prefix, body, signature, extra] = token.split('.');
    if (prefix !== 'h' || !body || !signature || extra) throw new NotFoundException('Photo gallery not found');
    const expected = this.sign(body),
      received = Buffer.from(signature, 'base64url');
    if (signature !== received.toString('base64url') || expected.length !== received.length || !timingSafeEqual(expected, received))
      throw new NotFoundException('Photo gallery not found');
    let claims: {
      type?: string;
      inventoryId?: string;
      agentId?: string;
      privacyRevision?: number;
      grantVersion?: number;
      approvalIds?: string[];
      exp?: number;
    };
    try {
      claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    } catch {
      throw new NotFoundException('Photo gallery not found');
    }
    if (
      !claims ||
      typeof claims !== 'object' ||
      claims.type !== 'gallery' ||
      typeof claims.inventoryId !== 'string' ||
      typeof claims.agentId !== 'string' ||
      typeof claims.exp !== 'number' ||
      !Number.isFinite(claims.exp) ||
      claims.exp <= Date.now() ||
      !Array.isArray(claims.approvalIds) ||
      !claims.approvalIds.length ||
      claims.approvalIds.length > 60 ||
      claims.approvalIds.some((id) => typeof id !== 'string')
    )
      throw new NotFoundException('Photo gallery access has ended');
    const item = await this.galleryScope(claims.inventoryId, claims.agentId, transaction);
    if (item.privacyRevision !== claims.privacyRevision || item.detailAccess[0].updatedAt.getTime() !== claims.grantVersion)
      throw new NotFoundException('Photo gallery access has ended');
    const approvals = item.halfMedia.filter(
      (row) =>
        claims.approvalIds!.includes(row.id) &&
        row.privacyRevision === item.privacyRevision &&
        (row.kind === 'PHOTO' ? item.photoUrls : item.videoUrls).includes(row.sourceUrl),
    );
    if (approvals.length !== claims.approvalIds.length) throw new NotFoundException('Photo gallery access has ended');
    const media = this.urls(item, approvals, claims.agentId, new Date(claims.exp));
    return {
      caption: clientPropertyShare({
        propertyCode: item.propertyCode,
        propertyType: item.propertyType,
        purpose: item.purpose,
        bhk: item.bhk,
        roomKind: item.roomKind,
        furnishing: item.furnishing,
        monthlyRent: item.monthlyRent == null ? null : Number(item.monthlyRent),
        rent: item.rent == null ? null : Number(item.rent),
        totalSalePrice: item.totalSalePrice == null ? null : Number(item.totalSalePrice),
      }),
      photos: media.photoUrls,
      videos: media.videoUrls,
    };
  }

  private async fetchSource(url: URL, kind: 'PHOTO' | 'VIDEO', limit: number) {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) }).catch(() => {
      throw new BadRequestException('Video source unavailable');
    });
    if (
      !response.ok ||
      !response.headers.get('content-type')?.startsWith(kind === 'VIDEO' ? 'video/' : 'image/') ||
      Number(response.headers.get('content-length') ?? 0) > limit
    )
      throw new BadRequestException('Media source unavailable');
    const reader = response.body?.getReader();
    if (!reader) throw new NotFoundException('Video unavailable');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > limit) throw new BadRequestException('Media exceeds the privacy preview size limit');
        chunks.push(part.value);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    return { body: Buffer.concat(chunks), contentType: response.headers.get('content-type')! };
  }
}
