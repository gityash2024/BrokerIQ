import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { Prisma, type Deal, type DealDocument } from '@prisma/client';
import { hasDelegatedAccess, type DealDocumentCreate, type DealInventoryOption } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { LocalStorageService } from '../../core/media/local-storage.service';
import { IntegrationNotConfiguredException } from '../../common/exceptions';
import { requireOrg } from '../../common/utils';
import type { RequestUser } from '../../common/decorators';
import { InventoryAccessService, inventoryDetailScope } from '../inventory/inventory-access.service';

@Injectable()
export class DealDocumentsService {
  constructor(
    private readonly db: PrismaService,
    private readonly store: LocalStorageService,
    private readonly access: InventoryAccessService,
  ) {}

  private actor(user: RequestUser) {
    return { ...user, role: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role };
  }
  private inventoryPermission(user: RequestUser) {
    if (!hasDelegatedAccess(this.actor(user), 'inventory', 'view')) throw new ForbiddenException('Inventory view permission is required');
  }
  async assertInventoryLink(id: string, user: RequestUser, db: Prisma.TransactionClient = this.db) {
    this.inventoryPermission(user);
    const item = await db.inventoryItem.findFirst({ where: { id, organizationId: requireOrg(user), deletedAt: null, ...this.access.readScope(user) } });
    if (!item) throw new NotFoundException('Inventory property not found');
    return item;
  }
  private option(item: Record<string, any>): DealInventoryOption {
    return {
      id: item.id,
      propertyCode: item.propertyCode,
      sector: item.sector ?? null,
      propertyType: item.propertyType ?? null,
      bhk: item.bhk ?? null,
      floor: item.detailAccessMode === 'FULL' ? (item.floor ?? null) : null,
      unitLabel: item.detailAccessMode === 'FULL' ? (item.unitLabel ?? null) : null,
      detailAccessMode: item.detailAccessMode ?? null,
    };
  }
  async inventorySummaries(ids: string[], user: RequestUser) {
    const result = new Map<string, DealInventoryOption>();
    if (!ids.length || !hasDelegatedAccess(this.actor(user), 'inventory', 'view')) return result;
    const items = await this.db.inventoryItem.findMany({
      where: { id: { in: ids }, organizationId: requireOrg(user), deletedAt: null, ...this.access.readScope(user) },
    });
    for (const item of await this.access.present(items, user)) result.set(item.id, this.option(item));
    return result;
  }
  async propertyOptions(user: RequestUser, search: string, page: number, pageSize: number) {
    this.inventoryPermission(user);
    const where: Prisma.InventoryItemWhereInput = {
      organizationId: requireOrg(user),
      deletedAt: null,
      AND: [this.access.readScope(user)],
      ...(search
        ? {
            OR: [
              { propertyCode: { contains: search, mode: 'insensitive' } },
              { sector: { contains: search, mode: 'insensitive' } },
              { propertyType: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return this.db.$transaction(
      async (tx) => {
        const [rows, total] = await Promise.all([
          tx.inventoryItem.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
          tx.inventoryItem.count({ where }),
        ]);
        const items = (await this.access.present(rows, user, tx)).map((row) => this.option(row));
        return { items, total, page, totalPages: Math.ceil(total / pageSize) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  private async scopedDeal(user: RequestUser, id: string, db: Prisma.TransactionClient = this.db, lock = false) {
    if (lock) await db.$queryRaw`SELECT id FROM "Deal" WHERE id=${id} AND "organizationId"=${requireOrg(user)} FOR UPDATE`;
    const deal = await db.deal.findFirst({
      where: {
        id,
        organizationId: requireOrg(user),
        ...(user.role === 'BROKER_AGENT' ? { agentId: user.id, lead: { assignedToId: user.id, deletedAt: null } } : {}),
      },
    });
    if (!deal) throw new NotFoundException('Deal not found');
    return deal;
  }
  private async currentScope(deal: Deal, db: Prisma.TransactionClient = this.db) {
    if (deal.inventoryId) return deal.inventoryId;
    if (!deal.listingId) return null;
    return (
      (await db.inventoryItem.findFirst({ where: { publishedListingId: deal.listingId, organizationId: deal.organizationId }, select: { id: true } }))?.id ??
      null
    );
  }
  async scopeIds(
    deal: Pick<Deal, 'inventoryId' | 'listingId' | 'organizationId'> & { privacyInventoryIds?: string[] },
    db: Prisma.TransactionClient = this.db,
  ) {
    const scope = await this.currentScope(deal as Deal, db);
    return [...new Set([...(deal.privacyInventoryIds ?? []), ...(scope ? [scope] : [])])];
  }
  async privacyRestricted(
    deal: Pick<Deal, 'inventoryId' | 'listingId' | 'organizationId'> & { privacyInventoryIds?: string[] },
    user: RequestUser,
    db: Prisma.TransactionClient = this.db,
  ) {
    const scopes = await this.scopeIds(deal, db);
    if (!scopes.length) return false;
    if (!hasDelegatedAccess(this.actor(user), 'inventory', 'view')) return true;
    for (const scope of scopes) {
      try {
        await this.access.requireFullDetails(scope, user, db);
      } catch (error) {
        if (error instanceof ForbiddenException) return true;
        throw error;
      }
    }
    return false;
  }
  /** Batch projection keeps a firm-wide deal list from issuing one access query per row. */
  async presentDeals<T extends Deal & { listing?: { id: string; title: string; slug: string | null } | null }>(
    rows: T[],
    user: RequestUser,
    db: Prisma.TransactionClient = this.db,
  ) {
    if (!rows.length) return [];
    const ids = [...new Set(rows.flatMap((row) => [...row.privacyInventoryIds, ...(row.inventoryId ? [row.inventoryId] : [])]))];
    const listingIds = [...new Set(rows.flatMap((row) => (!row.inventoryId && row.listingId ? [row.listingId] : [])))];
    const properties =
      ids.length || listingIds.length
        ? await db.inventoryItem.findMany({
            where: {
              organizationId: requireOrg(user),
              OR: [{ id: { in: ids } }, { publishedListingId: { in: listingIds } }],
            },
            select: { id: true, propertyCode: true, publishedListingId: true },
          })
        : [];
    const byId = new Map(properties.map((item) => [item.id, item]));
    const byListing = new Map(properties.filter((item) => item.publishedListingId).map((item) => [item.publishedListingId!, item.id]));
    const canViewInventory = hasDelegatedAccess(this.actor(user), 'inventory', 'view');
    const full =
      canViewInventory && user.role === 'BROKER_AGENT'
        ? new Set(
            (
              await db.inventoryItem.findMany({
                where: { organizationId: requireOrg(user), id: { in: properties.map((item) => item.id) }, deletedAt: null, ...inventoryDetailScope(user.id) },
                select: { id: true },
              })
            ).map((item) => item.id),
          )
        : new Set(canViewInventory ? ids.concat(properties.map((item) => item.id)) : []);
    return rows.map((row) => {
      const { privacyInventoryIds: _privateScope, ...visible } = row;
      const current = row.inventoryId ?? (row.listingId ? byListing.get(row.listingId) : null);
      const scopes = [...new Set([...row.privacyInventoryIds, ...(current ? [current] : [])])];
      if (!scopes.some((id) => !full.has(id))) return visible;
      const property = scopes.map((id) => byId.get(id)).find(Boolean);
      const title = property?.propertyCode ? `Deal · ${property.propertyCode}` : 'Property deal';
      return {
        ...visible,
        title,
        notes: null,
        ...(row.listing ? { listing: { id: row.listing.id, title: property?.propertyCode ?? 'Property', slug: null } } : {}),
        maskedFields: ['title', 'notes'],
        privacyRestricted: true,
      };
    });
  }
  async presentDeal<T extends Deal & { listing?: { id: string; title: string; slug: string | null } | null }>(row: T, user: RequestUser) {
    return (await this.presentDeals([row], user))[0];
  }
  private async fullScope(scope: string | null, user: RequestUser, db: Prisma.TransactionClient = this.db) {
    if (!scope) return;
    this.inventoryPermission(user);
    await this.access.requireFullDetails(scope, user, db);
  }
  private async authorizeDocument(deal: Deal, scopes: string[], user: RequestUser, db: Prisma.TransactionClient = this.db) {
    for (const scope of await this.scopeIds(deal, db)) await this.fullScope(scope, user, db);
    for (const scope of scopes) await this.fullScope(scope, user, db);
  }
  private view(row: DealDocument) {
    return {
      id: row.id,
      dealId: row.dealId,
      documentId: row.documentId,
      version: row.version,
      title: row.title,
      contentType: row.contentType,
      bytes: row.bytes,
      createdAt: row.createdAt.toISOString(),
      createdById: row.createdById,
      supersedesId: row.supersedesId,
      previewUrl: `/deals/${row.dealId}/documents/${row.id}/preview`,
    };
  }
  async list(user: RequestUser, id: string, cursor?: string, limit = 50) {
    const deal = await this.scopedDeal(user, id);
    await this.authorizeDocument(deal, [], user);
    if (cursor && !(await this.db.dealDocument.findFirst({ where: { id: cursor, dealId: id }, select: { id: true } })))
      throw new BadRequestException('Invalid document cursor');
    const rows = await this.db.dealDocument.findMany({
      where: { dealId: id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const scope of new Set(rows.flatMap((row) => row.inventoryScopeIds))) await this.fullScope(scope, user);
    return {
      items: rows.slice(0, limit).map((row) => this.view(row)),
      dealUpdatedAt: deal.updatedAt.toISOString(),
      nextCursor: rows.length > limit ? rows[limit - 1].id : null,
    };
  }
  async upload(user: RequestUser, id: string, contentType: string) {
    const deal = await this.scopedDeal(user, id);
    await this.authorizeDocument(deal, [], user);
    if (!this.store.enabled) throw new IntegrationNotConfiguredException('private_storage', 'Deal documents require private encrypted storage.');
    const { key, publicUrl: _public, ...upload } = this.store.presign('dealdocument', contentType, id);
    return { ...upload, documentKey: key };
  }
  private async readFile(id: string, key: string) {
    if (!/^dealdocument\/[A-Za-z0-9_-]{1,64}\/\d{6}\/[A-Za-z0-9]{20}$/.test(key) || key.split('/')[1] !== id)
      throw new BadRequestException('Document belongs to another deal');
    const file = await this.store.read(key);
    if (!file.body.length || file.body.length > 10 * 1024 * 1024) throw new BadRequestException('Choose a document up to10MB');
    if (file.contentType === 'application/pdf') {
      if (!file.body.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new BadRequestException('Invalid PDF document');
    } else {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.contentType)) throw new BadRequestException('Unsupported document type');
      await sharp(file.body)
        .metadata()
        .catch(() => {
          throw new BadRequestException('Invalid document image');
        });
    }
    return { ...file, sha256: createHash('sha256').update(file.body).digest('hex') };
  }
  async create(user: RequestUser, id: string, input: DealDocumentCreate) {
    return this.db.$transaction(async (tx) => {
      const deal = await this.scopedDeal(user, id, tx, true);
      await this.authorizeDocument(deal, [], user, tx);
      const prior = await tx.dealDocument.findUnique({ where: { dealId_idempotencyKey: { dealId: id, idempotencyKey: input.idempotencyKey } } });
      if (prior) {
        await this.authorizeDocument(deal, prior.inventoryScopeIds, user, tx);
        if (
          prior.createdById !== user.id ||
          prior.title !== input.title ||
          prior.documentKey !== input.documentKey ||
          prior.supersedesId !== (input.replacesId ?? null)
        )
          throw new ConflictException('This request key belongs to another document');
        return this.view(prior);
      }
      if (input.expectedDealUpdatedAt && input.expectedDealUpdatedAt !== deal.updatedAt.toISOString())
        throw new ConflictException('Deal changed; refresh before adding the document');
      const previous = input.replacesId ? await tx.dealDocument.findFirst({ where: { id: input.replacesId, dealId: id } }) : null;
      if (input.replacesId && !previous) throw new NotFoundException('Previous document not found');
      if (previous) {
        await this.authorizeDocument(deal, previous.inventoryScopeIds, user, tx);
        const latest = await tx.dealDocument.findFirst({ where: { dealId: id, documentId: previous.documentId }, orderBy: { version: 'desc' } });
        if (latest?.id !== previous.id) throw new ConflictException('A newer version exists; refresh before replacing this document');
      }
      if (await tx.dealDocument.count({ where: { documentKey: input.documentKey } }))
        throw new ConflictException('Document file already belongs to a saved version');
      const file = await this.readFile(id, input.documentKey);
      const inventoryScopeIds = [...new Set([...(previous?.inventoryScopeIds ?? []), ...(await this.scopeIds(deal, tx))])];
      const row = await tx.dealDocument.create({
        data: {
          dealId: id,
          documentId: previous?.documentId ?? randomUUID(),
          version: (previous?.version ?? 0) + 1,
          title: input.title,
          documentKey: input.documentKey,
          contentType: file.contentType,
          bytes: file.body.length,
          sha256: file.sha256,
          inventoryScopeIds,
          createdById: user.id,
          supersedesId: previous?.id ?? null,
          idempotencyKey: input.idempotencyKey,
        },
      });
      await tx.deal.update({ where: { id }, data: { updatedAt: new Date() } });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
          organizationId: deal.organizationId,
          action: 'deal.document.version',
          entity: 'Deal',
          entityId: id,
          meta: { documentId: row.id, version: row.version, supersedesId: row.supersedesId, sha256: row.sha256 },
        },
      });
      return this.view(row);
    });
  }
  async preview(user: RequestUser, id: string, documentId: string) {
    const deal = await this.scopedDeal(user, id);
    const row = await this.db.dealDocument.findFirst({ where: { id: documentId, dealId: id } });
    if (!row) throw new NotFoundException('Document not found');
    await this.authorizeDocument(deal, row.inventoryScopeIds, user);
    const file = await this.readFile(id, row.documentKey);
    if (file.sha256 !== row.sha256) throw new ConflictException('Document integrity check failed');
    return file;
  }
}
