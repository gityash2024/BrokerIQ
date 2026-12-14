import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type InventoryClientLink as StoredLink } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import {
  clientPropertyShare,
  hasDelegatedAccess,
  inventoryAccessNeedsRefresh,
  inventoryShareFingerprint,
  PROPERTY_FIELDS,
  readableValue,
  moduleAllowed,
  storedRolePermissions,
  type ClientLinkPreview,
  type ClientLinkProperty,
  type InventoryClientLinkInput,
  type LedgerItem,
} from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ModulesService } from '../../core/features/modules.service';
import type { RequestUser } from '../../common/decorators';
import { env } from '../../config/env';
import { InventoryService } from './inventory.service';
import { InventoryHalfMediaService } from './inventory-half-media.service';

@Injectable()
export class InventoryClientLinksService {
  constructor(
    private readonly db: PrismaService,
    private readonly inventory: InventoryService,
    private readonly modules: ModulesService,
    private readonly media: InventoryHalfMediaService,
  ) {}

  private async actor(id: string, orgId?: string) {
    const user = await this.db.user.findFirst({ where: { id, status: 'ACTIVE', deletedAt: null }, include: { organization: true } });
    if (
      !user ||
      !['SUPER_ADMIN', 'BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(user.role) ||
      (user.role !== 'SUPER_ADMIN' && (!user.organization || user.organization.status !== 'ACTIVE' || (orgId && user.organizationId !== orgId)))
    )
      throw new ForbiddenException('Current firm access is required');
    const original = {
      role: user.role,
      delegatedPermissions: user.delegatedPermissions,
      rolePermissions: storedRolePermissions(user.role, user.delegatedPermissions),
    };
    if (
      !hasDelegatedAccess(original, 'inventory', 'view') ||
      !moduleAllowed(await this.modules.all(), 'inventory', user.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : user.role)
    )
      throw new ForbiddenException('Inventory view access is required');
    return {
      id: user.id,
      email: user.email,
      orgId: user.organizationId,
      role: user.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : user.role,
      rolePermissions: original.rolePermissions,
      ...(user.role === 'SUB_BROKER_ADMIN' ? { delegatedActor: true, delegatedPermissions: user.delegatedPermissions } : {}),
    } satisfies RequestUser;
  }
  private fullAdmin(user: RequestUser) {
    return user.role === 'SUPER_ADMIN' || (user.role === 'BROKER_ADMIN' && !user.delegatedActor && !user.rolePermissions);
  }
  private async property(id: string, user: RequestUser, tx: Prisma.TransactionClient | PrismaService = this.db) {
    const item = await this.inventory.get(id, user, tx);
    if (
      item.status !== 'ACTIVE' ||
      item.availability !== 'AVAILABLE' ||
      !['OWN', 'APPROVED'].includes(item.detailAccess ?? '') ||
      inventoryAccessNeedsRefresh(item as LedgerItem, Date.now())
    )
      throw new NotFoundException('Property is no longer shareable');
    return item;
  }
  private url(token: string) {
    return env().PUBLIC_WEB_URL.replace(/\/$/, '') + '/client-properties/' + token;
  }
  private dto(row: StoredLink & { _count?: { items: number } }, user: RequestUser) {
    return {
      id: row.id,
      url: this.url(row.id),
      mediaMode: row.mediaMode,
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      propertyCount: row._count?.items ?? 0,
      canRevoke: row.createdById === user.id || this.fullAdmin(user),
    };
  }
  private async projected(item: Record<string, any>, mode: string, token?: string, tx: Prisma.TransactionClient | PrismaService = this.db) {
    // The source comparison must use original URLs, not watermarked or Half projections.
    const raw = await tx.inventoryItem.findUnique({
      where: { id: item.id },
      select: { photoUrls: true, videoUrls: true, privacyRevision: true, sector: true },
    });
    const current =
      mode === 'DETAILS' || !raw
        ? []
        : (
            await tx.inventoryHalfMedia.findMany({
              where: { inventoryId: item.id, privacyRevision: raw.privacyRevision, revokedAt: null },
              orderBy: [{ approvedAt: 'asc' }, { id: 'asc' }],
            })
          ).filter(
            (row) =>
              (row.kind === 'PHOTO' ? raw.photoUrls : raw.videoUrls).includes(row.sourceUrl) &&
              (mode === 'BOTH' || (mode === 'PHOTOS' ? row.kind === 'PHOTO' : row.kind === 'VIDEO')),
          );
    // Free-text imported sector/address, notes and names never cross this boundary.
    const locality = raw?.sector
      ? await tx.locality.findFirst({ where: { name: { equals: raw.sector.trim(), mode: 'insensitive' }, isActive: true }, select: { name: true } })
      : null;
    const base = env().PUBLIC_API_URL.replace(/\/$/, '') + '/api/public/inventory-client-links/';
    const mediaUrl = (id: string, kind: string) => (token ? base + token + '/media/' + id + (kind === 'PHOTO' ? '.webp' : '.mp4') : '');
    const photos = current.filter((r) => r.kind === 'PHOTO').map((r) => mediaUrl(r.id, r.kind));
    const videos = current.filter((r) => r.kind === 'VIDEO').map((r) => mediaUrl(r.id, r.kind));
    const caption = clientPropertyShare({
      propertyCode: item.propertyCode,
      sector: locality?.name ?? '',
      propertyType: item.propertyType,
      roomKind: item.roomKind,
      bhk: item.bhk,
      furnishing: item.furnishing,
      floor: item.floor,
      purpose: item.purpose,
      monthlyRent: item.monthlyRent == null ? null : Number(item.monthlyRent),
      totalSalePrice: item.totalSalePrice == null ? null : Number(item.totalSalePrice),
      amenities: item.amenities,
      photoUrls: [],
      videoUrls: [],
    });
    const details = item.details && typeof item.details === 'object' ? (item.details as Record<string, unknown>) : {};
    const facts: { label: string; value: string }[] = [];
    for (const field of PROPERTY_FIELDS) {
      if (['propertyGrade', 'tenantType', 'tenantTypes'].includes(field.key)) continue;
      const value = details[field.key];
      if (field.kind === 'boolean' && typeof value === 'boolean') facts.push({ label: field.label, value: value ? 'Yes' : 'No' });
      if (field.kind === 'number' && typeof value === 'number' && Number.isFinite(value) && value >= (field.min ?? 0) && value <= (field.max ?? 100000))
        facts.push({ label: field.label, value: String(value) });
      if (field.kind === 'select' && typeof value === 'string' && field.options?.includes(value))
        facts.push({ label: field.label, value: readableValue(value) });
      if (field.kind === 'multi' && Array.isArray(value) && value.every((v) => typeof v === 'string' && field.options?.includes(v)))
        facts.push({ label: field.label, value: value.map((v) => readableValue(v as string)).join(', ') });
    }
    if (typeof item.securityDeposit === 'number' && Number.isFinite(item.securityDeposit) && item.securityDeposit >= 0)
      facts.push({ label: 'Security deposit', value: '₹' + item.securityDeposit.toLocaleString('en-IN') });
    if (typeof item.area === 'number' && Number.isFinite(item.area) && item.area > 0 && ['SQ_FT', 'SQ_YD', 'SQ_M', 'ACRE', 'HECTARE'].includes(item.areaUnit))
      facts.push({ label: 'Area', value: item.area + ' ' + readableValue(item.areaUnit) });
    return {
      property: {
        key: item.propertyCode,
        propertyCode: item.propertyCode,
        caption,
        facts,
        photoCount: current.filter((row) => row.kind === 'PHOTO').length,
        videoCount: current.filter((row) => row.kind === 'VIDEO').length,
        photos: photos.filter(Boolean),
        videos: videos.filter(Boolean),
      } as ClientLinkProperty,
      approved: current.map((r) => ({ id: r.id, kind: r.kind })),
      needsReview: mode !== 'DETAILS' && current.length === 0,
    };
  }
  private fingerprint(input: InventoryClientLinkInput) {
    return createHash('sha256')
      .update(JSON.stringify([input.properties, input.mediaMode, input.validityDays]))
      .digest('hex');
  }
  async preview(input: InventoryClientLinkInput, requester: RequestUser) {
    const user = await this.actor(requester.id);
    const result: ClientLinkPreview = { properties: [], mediaMode: input.mediaMode, validityDays: input.validityDays, reviewRequired: [] };
    let organizationId: string | undefined;
    for (const selected of input.properties) {
      const item = await this.property(selected.id, user);
      if (item.revision !== selected.expectedRevision) throw new ConflictException('Property changed. Refresh the selection and review again.');
      if (organizationId && organizationId !== item.organizationId) throw new BadRequestException('Choose properties from one firm');
      organizationId = item.organizationId;
      const p = await this.projected(item, input.mediaMode);
      result.properties.push(p.property);
      if (p.needsReview) result.reviewRequired.push({ propertyCode: item.propertyCode, inventoryId: item.id });
    }
    return result;
  }
  async create(input: InventoryClientLinkInput, requester: RequestUser) {
    const user = await this.actor(requester.id),
      hash = this.fingerprint(input);
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${user.id + ':' + input.clientMutationId}, 0))`;
        const existing = await tx.inventoryClientLink.findUnique({
          where: { createdById_clientMutationId: { createdById: user.id, clientMutationId: input.clientMutationId } },
          include: { _count: { select: { items: true } } },
        });
        if (existing) {
          if (existing.requestHash !== hash) throw new ConflictException('A different selection used this request. Review again.');
          return this.dto(existing, user);
        }
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM "InventoryItem" WHERE id IN (${Prisma.join(input.properties.map((row) => row.id).sort())}) ORDER BY id FOR UPDATE`,
        );
        let organizationId = '';
        for (const selected of input.properties) {
          const item = await this.property(selected.id, user, tx);
          if (selected.expectedRevision !== item.revision) throw new ConflictException('Property changed. Refresh the selection and review again.');
          if (organizationId && organizationId !== item.organizationId) throw new BadRequestException('Choose properties from one firm');
          organizationId = item.organizationId;
          if ((await this.projected(item, input.mediaMode, undefined, tx)).needsReview)
            throw new BadRequestException({
              statusCode: 400,
              code: 'VALIDATION_FAILED',
              message: `${item.propertyCode}: ask Broker Admin to review media, or choose details only.`,
            });
        }
        const row = await tx.inventoryClientLink.create({
          data: {
            id: randomBytes(24).toString('hex'),
            organizationId,
            createdById: user.id,
            requestHash: hash,
            clientMutationId: input.clientMutationId,
            mediaMode: input.mediaMode,
            expiresAt: new Date(Date.now() + input.validityDays * 86400000),
            items: { create: input.properties.map((item, position) => ({ inventoryId: item.id, position })) },
          },
          include: { _count: { select: { items: true } } },
        });
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
            organizationId,
            entity: 'InventoryClientLink',
            entityId: row.id,
            action: 'inventory.client_link.create',
            meta: { count: input.properties.length, mediaMode: input.mediaMode, validityDays: input.validityDays },
          },
        });
        return this.dto(row, user);
      },
      { timeout: 15000 },
    );
  }
  async list(requester: RequestUser) {
    const user = await this.actor(requester.id);
    const rows = await this.db.inventoryClientLink.findMany({
      where: { ...(user.orgId ? { organizationId: user.orgId } : { createdById: user.id }), ...(!this.fullAdmin(user) ? { createdById: user.id } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
      include: { _count: { select: { items: true } } },
    });
    return rows.map((row) => this.dto(row, user));
  }
  /** Internal campaign selection uses the same current actor and public privacy boundary. */
  async campaignSelection(id: string, requester: RequestUser) {
    const user = await this.actor(requester.id);
    const link = await this.db.inventoryClientLink.findFirst({
      where: { id, ...(user.orgId ? { organizationId: user.orgId } : { createdById: user.id }), ...(!this.fullAdmin(user) ? { createdById: user.id } : {}) },
    });
    if (!link) throw new NotFoundException('Client link not found');
    const view = await this.view(link.id);
    if (!view.properties.length) throw new BadRequestException('This client link has no currently permitted properties');
    return { id: link.id, url: this.url(link.id), ...view };
  }
  async revoke(id: string, requester: RequestUser) {
    const user = await this.actor(requester.id);
    return this.db.$transaction(async (tx) => {
      const row = await tx.inventoryClientLink.findFirst({
        where: { id, ...(user.orgId ? { organizationId: user.orgId } : {}), ...(!this.fullAdmin(user) ? { createdById: user.id } : {}) },
      });
      if (!row) throw new NotFoundException('Client link not found');
      if (!row.revokedAt) {
        await tx.inventoryClientLink.update({ where: { id }, data: { revokedAt: new Date() } });
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
            organizationId: row.organizationId,
            entity: 'InventoryClientLink',
            entityId: id,
            action: 'inventory.client_link.revoke',
          },
        });
      }
      return { ok: true };
    });
  }
  private async live(token: string) {
    if (!/^[a-f0-9]{48}$/.test(token)) throw new NotFoundException('This client link is unavailable');
    const link = await this.db.inventoryClientLink.findFirst({
      where: { id: token, revokedAt: null, expiresAt: { gt: new Date() } },
      include: { items: { orderBy: { position: 'asc' } } },
    });
    if (!link || !(await this.db.organization.count({ where: { id: link.organizationId, status: 'ACTIVE' } })))
      throw new NotFoundException('This client link is unavailable');
    try {
      return { link, user: await this.actor(link.createdById, link.organizationId) };
    } catch (error) {
      if (error instanceof ForbiddenException) throw new NotFoundException('This client link is unavailable');
      throw error;
    }
  }
  async view(token: string) {
    const { link, user } = await this.live(token),
      properties: ClientLinkProperty[] = [];
    const revisions = new Map<string, { id: string; fingerprint: string }>();
    for (const row of link.items) {
      try {
        const item = await this.property(row.inventoryId, user);
        if (item.organizationId !== link.organizationId) continue;
        properties.push((await this.projected(item, link.mediaMode, token)).property);
        revisions.set(item.propertyCode, { id: item.id, fingerprint: inventoryShareFingerprint(item as LedgerItem) });
      } catch (error) {
        if (!(error instanceof NotFoundException || error instanceof ForbiddenException)) throw error;
      }
    }
    const current = await this.live(token);
    const checked: ClientLinkProperty[] = [];
    for (const p of properties) {
      try {
        const reference = revisions.get(p.propertyCode)!;
        const fresh = await this.property(reference.id, current.user);
        if (inventoryShareFingerprint(fresh as LedgerItem) === reference.fingerprint) checked.push(p);
      } catch (error) {
        if (!(error instanceof NotFoundException || error instanceof ForbiddenException)) throw error;
      }
    }
    return { expiresAt: link.expiresAt.toISOString(), properties: checked };
  }
  async readMedia(token: string, file: string) {
    const match = /^([A-Za-z0-9_-]{1,64})\.(webp|mp4)$/.exec(file);
    if (!match) throw new NotFoundException('Media unavailable');
    const { link, user } = await this.live(token);
    if (link.mediaMode === 'DETAILS') throw new NotFoundException('Media unavailable');
    const approval = await this.db.inventoryHalfMedia.findUnique({ where: { id: match[1] } });
    if (
      !approval ||
      !link.items.some((row) => row.inventoryId === approval.inventoryId) ||
      (link.mediaMode === 'PHOTOS' && approval.kind !== 'PHOTO') ||
      (link.mediaMode === 'VIDEOS' && approval.kind !== 'VIDEO') ||
      (approval.kind === 'PHOTO' ? match[2] !== 'webp' : match[2] !== 'mp4')
    )
      throw new NotFoundException('Media unavailable');
    const item = await this.property(approval.inventoryId, user);
    if (item.organizationId !== link.organizationId) throw new NotFoundException('Media unavailable');
    const data = await this.media.readReviewedRendition(approval.id, item.id);
    const current = await this.live(token);
    await this.property(approval.inventoryId, current.user);
    const stillApproved = await this.db.inventoryHalfMedia.findFirst({
      where: { id: approval.id, revokedAt: null, privacyRevision: approval.privacyRevision },
    });
    const sourceStillCurrent = await this.db.inventoryItem.count({
      where: {
        id: approval.inventoryId,
        deletedAt: null,
        privacyRevision: approval.privacyRevision,
        ...(approval.kind === 'PHOTO' ? { photoUrls: { has: approval.sourceUrl } } : { videoUrls: { has: approval.sourceUrl } }),
      },
    });
    if (!stillApproved || !sourceStillCurrent) throw new NotFoundException('Media unavailable');
    return data;
  }
}
