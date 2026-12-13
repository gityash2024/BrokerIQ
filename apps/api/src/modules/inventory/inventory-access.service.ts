import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import {
  PROPERTY_AMENITIES,
  PROPERTY_FIELDS,
  normalizePropertyGrade,
  hasAssignedInventoryEditGrant,
  clientPropertyShare,
  inventoryDateSchema,
  propertyDetailsSchema,
  shareablePropertyPhotoUrls,
  canonicalInventorySector,
  hasDelegatedAccess,
  inventoryAccessGrantSchema,
  type InventoryAccessReview,
  type InventoryAccessMode,
  type InventorySectorAccessGrant,
  type InventorySectorAccessScope,
  type InventorySectorAccessChange,
} from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { JobsService } from '../../core/jobs/jobs.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { requireOrg } from '../../common/utils';
import type { RequestUser } from '../../common/decorators';
import { InventoryHalfMediaService } from './inventory-half-media.service';
import { pendingSurveySector } from './survey-scope';
import { signSectorPreview, verifySectorPreview } from './sector-access-preview';
import { env } from '../../config/env';

const catalogue = { availability: 'AVAILABLE', status: 'ACTIVE', verificationStatus: 'VERIFIED', directoryMonth: { not: null } } as const;
const overviewKeys = [
  'id',
  'propertyCode',
  'organizationId',
  'organization',
  'date',
  'propertyType',
  'purpose',
  'category',
  'roomKind',
  'bhk',
  'furnishing',
  'area',
  'areaUnit',
  'monthlyRent',
  'rent',
  'totalSalePrice',
  'ratePerArea',
  'rateAreaUnit',
  'price',
  'ratePerSqft',
  'securityDeposit',
  'availability',
  'status',
  'verificationStatus',
  'availableSince',
  'directoryMonth',
  'revision',
  'sourceType',
  'createdAt',
  'updatedAt',
  'matchingLeadsCount',
] as const;

export function activeInventoryGrant(agentId: string, now = new Date()): Prisma.InventoryDetailAccessWhereInput {
  return { agentId, status: 'APPROVED', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] };
}

export function activeInventoryEditGrant(agentId: string, now = new Date()): Prisma.InventoryDetailAccessWhereInput {
  return { ...activeInventoryGrant(agentId, now), editAllowed: true };
}

export function activeSectorGrant(agentId: string, now = new Date()): Prisma.InventorySectorDelegationWhereInput {
  return { agentId, revokedAt: null, expiresAt: { gt: now }, agent: { status: 'ACTIVE', deletedAt: null } };
}

export function sectorInventoryScope(agentId: string, editAllowed = false): Prisma.InventoryItemWhereInput {
  return { sectorAccess: { some: { delegation: { is: { ...activeSectorGrant(agentId), ...(editAllowed ? { editAllowed: true } : {}) } } } } };
}

/** Scope for actions that consume unmasked inventory facts (visits, photo sharing and private searches). */
export function inventoryDetailScope(agentId: string, now = new Date()): Prisma.InventoryItemWhereInput {
  return {
    OR: [
      sectorInventoryScope(agentId),
      {
        AND: [
          { detailAccess: { none: { ...activeInventoryGrant(agentId, now), accessMode: 'HALF' } } },
          {
            OR: [
              { createdById: agentId },
              { assignedToId: agentId },
              { detailAccess: { some: { ...activeInventoryGrant(agentId, now), accessMode: 'FULL' } } },
            ],
          },
        ],
      },
    ],
  };
}

/** Half restricts assigned/created records too, unless a valid sector Full grant exists. */
export function halfInventoryScope(agentId: string): Prisma.InventoryItemWhereInput {
  return { AND: [{ detailAccess: { some: { ...activeInventoryGrant(agentId), accessMode: 'HALF' } } }, { NOT: sectorInventoryScope(agentId) }] };
}

export const halfEditableFields = new Set([
  'expectedRevision',
  'clientMutationId',
  'propertyType',
  'purpose',
  'category',
  'roomKind',
  'bhk',
  'furnishing',
  'area',
  'areaUnit',
  'rent',
  'monthlyRent',
  'totalSalePrice',
  'ratePerArea',
  'rateAreaUnit',
  'price',
  'ratePerSqft',
  'securityDeposit',
  'availability',
  'status',
  'availableSince',
  'amenities',
]);

function expiredGrant(grant: { status: string; expiresAt: Date | null }) {
  return grant.status === 'APPROVED' && grant.expiresAt !== null && grant.expiresAt <= new Date();
}

const reviewerWhere = {
  OR: [
    { role: 'BROKER_ADMIN' as const },
    { role: 'SUB_BROKER_ADMIN' as const, delegatedPermissions: { hasEvery: ['inventory:view', 'inventory:approve_details'] } },
  ],
};

@Injectable()
export class InventoryAccessService {
  constructor(
    private readonly db: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly halfMedia: InventoryHalfMediaService,
    jobs: JobsService,
  ) {
    jobs.register('inventory.access-notification', async ({ notificationId }) => {
      const note = await this.db.notification.findUnique({ where: { id: notificationId }, include: { user: true } });
      if (!note || note.user.status !== 'ACTIVE' || note.user.deletedAt) return;
      await this.notifications.dispatchSaved(note);
    });
  }

  private organization(user: RequestUser) {
    return user.role === 'SUPER_ADMIN' ? undefined : requireOrg(user);
  }

  readScope(user: RequestUser): Prisma.InventoryItemWhereInput {
    if (user.role !== 'BROKER_AGENT') return {};
    return {
      OR: [
        { createdById: user.id },
        { assignedToId: user.id },
        catalogue,
        { detailAccess: { some: activeInventoryGrant(user.id) } },
        sectorInventoryScope(user.id),
      ],
    };
  }

  private reviewer(user: RequestUser) {
    return (
      user.role === 'SUPER_ADMIN' ||
      (user.role === 'BROKER_ADMIN' && (!user.delegatedActor || user.delegatedPermissions?.includes('inventory:approve_details')))
    );
  }

  /** Every response path, including CSV, uses the same field projection. */
  async present<T extends Record<string, any>>(
    items: T[],
    user: RequestUser,
    db: Prisma.TransactionClient | PrismaService = this.db,
  ): Promise<Record<string, any>[]> {
    items = items.map((item) =>
      item.details && Object.hasOwn(item.details, 'propertyGrade')
        ? { ...item, details: { ...item.details, propertyGrade: normalizePropertyGrade(item.details.propertyGrade) } }
        : item,
    );
    if (user.role !== 'BROKER_AGENT')
      return items.map((item) => ({ ...item, canEdit: true, detailAccess: 'OWN', detailAccessOrigin: 'OWN', detailAccessMode: 'FULL' }));
    const ids = items.map((item) => item.id);
    const [owned, grants, sectors, mediaApprovals] = await Promise.all([
      db.inventoryItem.findMany({
        where: { id: { in: ids }, organizationId: this.organization(user), OR: [{ createdById: user.id }, { assignedToId: user.id }] },
        select: { id: true },
      }),
      db.inventoryDetailAccess.findMany({
        where: { inventoryId: { in: ids }, agentId: user.id },
        select: { inventoryId: true, status: true, expiresAt: true, editAllowed: true, accessMode: true },
      }),
      db.inventorySectorAccessItem.findMany({
        where: { inventoryId: { in: ids }, delegation: { is: activeSectorGrant(user.id) } },
        include: { delegation: true },
      }),
      db.inventoryHalfMedia.findMany({ where: { inventoryId: { in: ids }, revokedAt: null } }),
    ]);
    const editable = new Set(owned.map((item) => item.id));
    const access = new Map(grants.map((grant) => [grant.inventoryId, grant]));
    const sectorsByItem = new Map<string, (typeof sectors)[number]['delegation'][]>();
    for (const row of sectors) {
      const values = sectorsByItem.get(row.inventoryId) ?? [];
      values.push(row.delegation);
      sectorsByItem.set(row.inventoryId, values);
    }
    return items.map((item) => {
      const individual = access.get(item.id);
      const sectorGrants = sectorsByItem.get(item.id) ?? [];
      const sectorGrant = sectorGrants.sort((a, b) => b.expiresAt.getTime() - a.expiresAt.getTime())[0];
      const grant = sectorGrant ? { ...sectorGrant, status: 'APPROVED', editAllowed: sectorGrants.some((row) => row.editAllowed) } : individual;
      const half = !sectorGrant && individual?.status === 'APPROVED' && !expiredGrant(individual) && individual.accessMode === 'HALF';
      const status = half ? 'APPROVED' : editable.has(item.id) ? 'OWN' : grant ? (expiredGrant(grant) ? 'EXPIRED' : grant.status) : 'LOCKED';
      const canEdit =
        (hasDelegatedAccess(user, 'inventory', 'view', 'edit') || (!half && hasAssignedInventoryEditGrant(user) && item.assignedToId === user.id)) &&
        (editable.has(item.id) ||
          sectorGrants.some((row) => row.editAllowed) ||
          (individual?.status === 'APPROVED' && !expiredGrant(individual) && individual.editAllowed));
      if (!half && (status === 'OWN' || status === 'APPROVED'))
        return {
          ...item,
          canEdit,
          detailAccessMode: 'FULL',
          detailAccess: status,
          detailAccessOrigin: sectorGrant ? 'SECTOR' : editable.has(item.id) ? 'OWN' : 'PROPERTY',
          detailAccessExpiresAt: sectorGrant?.expiresAt ?? (status === 'APPROVED' ? (grant?.expiresAt ?? null) : null),
        };
      const safe: Record<string, any> = Object.fromEntries(overviewKeys.filter((key) => key in item).map((key) => [key, item[key]]));
      const message = clientPropertyShare(item);
      safe.sector = message.match(/^📍 Location: (.+)$/m)?.[1] ?? null;
      safe.floor = message.match(/^🏢 Floor: (.+)$/m)?.[1] ?? null;
      const details = propertyDetailsSchema.safeParse(item.details ?? {});
      safe.details = details.success
        ? Object.fromEntries(
            Object.entries(details.data).filter(([key, value]) => {
              const field = PROPERTY_FIELDS.find((entry) => entry.key === key);
              return field && (field.kind !== 'text' || (['possessionDate', 'availableFrom'].includes(key) && inventoryDateSchema.safeParse(value).success));
            }),
          )
        : {};
      safe.amenities = (item.amenities ?? []).filter((value: string) => PROPERTY_AMENITIES.includes(value));
      const halfMedia = half
        ? this.halfMedia.urls(
            item,
            mediaApprovals.filter((row) => row.inventoryId === item.id),
            user.id,
            individual?.expiresAt ?? null,
          )
        : { photoUrls: [], videoUrls: [] };
      return {
        ...safe,
        houseNo: null,
        unitLabel: null,
        address: null,
        ownerName: null,
        ownerPhone: null,
        notes: null,
        agentCoverPhotoUrl:
          !half && item.photoUrls?.includes(item.agentCoverPhotoUrl) ? (shareablePropertyPhotoUrls([item.agentCoverPhotoUrl])[0] ?? null) : null,
        ...halfMedia,
        contacts: [],
        publishedListingId: null,
        publishedListing: null,
        directionsUrl: null,
        sourceEntry: null,
        sourceEntryId: null,
        sourceUnitKey: null,
        pageNo: null,
        createdById: null,
        assignedToId: null,
        assignedTo: null,
        createdBy: null,
        deletedAt: null,
        isPublished: false,
        detailAccess: status,
        detailAccessMode: half ? 'HALF' : null,
        detailAccessOrigin: half ? 'PROPERTY' : null,
        detailAccessExpiresAt: half ? individual?.expiresAt : null,
        canEdit: half ? canEdit : false,
      };
    });
  }

  async requireFullDetails(id: string, user: RequestUser, db: Prisma.TransactionClient | PrismaService = this.db) {
    if (user.role !== 'BROKER_AGENT') return;
    if (
      !(await db.inventoryItem.findFirst({
        where: { id, organizationId: this.organization(user), deletedAt: null, ...inventoryDetailScope(user.id) },
        select: { id: true },
      }))
    )
      throw new ForbiddenException('Full property access is required for this action');
  }

  async assertEditableFields(id: string, input: Record<string, unknown>, user: RequestUser, db: Prisma.TransactionClient | PrismaService = this.db) {
    if (user.role !== 'BROKER_AGENT' || !Object.keys(input).some((key) => !halfEditableFields.has(key))) return;
    if (await db.inventoryItem.findFirst({ where: { id, organizationId: this.organization(user), ...halfInventoryScope(user.id) }, select: { id: true } }))
      throw new ForbiddenException('Half access cannot change hidden contact, address, source or media fields');
  }

  async requests(id: string, user: RequestUser) {
    if (!this.reviewer(user)) return [];
    const item = await this.db.inventoryItem.findFirst({ where: { id, organizationId: this.organization(user), deletedAt: null }, select: { id: true } });
    if (!item) throw new NotFoundException('Property not found');
    const rows = await this.db.inventoryDetailAccess.findMany({
      where: { inventoryId: id, agent: { organizationId: this.organization(user), role: 'BROKER_AGENT', status: 'ACTIVE', deletedAt: null } },
      include: { agent: { select: { id: true, name: true } } },
      orderBy: { requestedAt: 'desc' },
    });
    return rows.map((row) => (expiredGrant(row) ? { ...row, status: 'EXPIRED' } : row));
  }

  async agents(id: string, user: RequestUser) {
    if (!this.reviewer(user)) throw new ForbiddenException('Property detail approval permission required');
    const item = await this.db.inventoryItem.findFirst({
      where: { id, organizationId: this.organization(user), deletedAt: null },
      select: { organizationId: true, createdById: true, assignedToId: true },
    });
    if (!item) throw new NotFoundException('Property not found');
    const agents = await this.db.user.findMany({
      where: {
        organizationId: item.organizationId,
        status: 'ACTIVE',
        deletedAt: null,
        role: 'BROKER_AGENT',
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const sector = await this.db.inventorySectorDelegation.findMany({
      where: { organizationId: item.organizationId, revokedAt: null, expiresAt: { gt: new Date() }, items: { some: { inventoryId: id } } },
      select: { agentId: true, expiresAt: true },
      orderBy: { expiresAt: 'desc' },
    });
    return agents.map((agent) => ({ ...agent, activeSectorExpiresAt: sector.find((grant) => grant.agentId === agent.id)?.expiresAt ?? null }));
  }

  async grant(
    id: string,
    agentIds: string[],
    user: RequestUser,
    options: { durationHours?: number; editAllowed?: boolean; accessMode?: InventoryAccessMode; expectedRevision?: number } = {},
  ) {
    if (!this.reviewer(user)) throw new ForbiddenException('Property detail approval permission required');
    const parsed = inventoryAccessGrantSchema.safeParse({ ...options, agentIds });
    if (!parsed.success) throw new BadRequestException('Choose active agents and a duration from 1 to 168 hours');
    const { durationHours, editAllowed, accessMode, expectedRevision } = parsed.data;
    this.requireEditGrantAuthority(user, editAllowed);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id=${id} FOR UPDATE`;
      const item = await tx.inventoryItem.findFirst({ where: { id, organizationId: this.organization(user), deletedAt: null } });
      if (!item) throw new NotFoundException('Property not found');
      if (expectedRevision !== undefined && expectedRevision !== item.revision)
        throw new ConflictException('Property changed. Reload and review access again.');
      const recipients = [...new Set(agentIds)];
      const agents = await tx.user.findMany({
        where: { id: { in: recipients }, organizationId: item.organizationId, role: 'BROKER_AGENT', deletedAt: null, status: 'ACTIVE' },
        select: { id: true },
      });
      if (agents.length !== recipients.length) throw new BadRequestException('Select only active agents from this firm');
      const now = new Date();
      const expiresAt = new Date(now.getTime() + durationHours * 60 * 60 * 1000);
      const notified: string[] = [];
      for (const agentId of recipients) {
        const current = await tx.inventoryDetailAccess.findUnique({ where: { inventoryId_agentId: { inventoryId: id, agentId } } });
        const sameDuration =
          !!current?.expiresAt &&
          !!current.reviewedAt &&
          Math.abs(current.expiresAt.getTime() - current.reviewedAt.getTime() - durationHours * 60 * 60 * 1000) < 1000;
        if (
          current?.status === 'APPROVED' &&
          !expiredGrant(current) &&
          current.editAllowed === editAllowed &&
          current.accessMode === accessMode &&
          sameDuration
        )
          continue;
        const approval = { status: 'APPROVED', reviewedById: user.id, reviewedAt: now, expiresAt, editAllowed, accessMode };
        await tx.inventoryDetailAccess.upsert({
          where: { inventoryId_agentId: { inventoryId: id, agentId } },
          create: { inventoryId: id, agentId, ...approval },
          update: approval,
        });
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            organizationId: item.organizationId,
            action: 'inventory.property_access.grant',
            entity: 'InventoryDetailAccess',
            entityId: id,
            meta: { agentId, previousAccessMode: current?.accessMode ?? null, accessMode, editAllowed, expiresAt: expiresAt.toISOString() },
          },
        });
        notified.push(agentId);
      }
      await this.queue(tx, notified, id, 'INVENTORY_ACCESS_APPROVED', `Property details available for ${durationHours} hours`);
      return { granted: notified.length };
    });
  }

  private requireEditGrantAuthority(user: RequestUser, editAllowed: boolean) {
    if (editAllowed && (user.delegatedActor ? !user.delegatedPermissions?.includes('inventory:edit') : !hasDelegatedAccess(user, 'inventory', 'view', 'edit')))
      throw new ForbiddenException('Inventory edit permission is required to grant temporary editing');
  }

  private sectorReviewer(user: RequestUser) {
    if (user.role !== 'BROKER_ADMIN' || user.delegatedActor || !hasDelegatedAccess(user, 'inventory', 'view', 'approve_details'))
      throw new ForbiddenException('Broker Admin property approval access required');
    return requireOrg(user);
  }

  private async sectorSelection(
    db: Prisma.TransactionClient | PrismaService,
    rawSector: string,
    organizationId: string,
    scope: InventorySectorAccessScope = 'SECTOR',
  ) {
    const sector = canonicalInventorySector(rawSector);
    const candidates = await db.inventoryItem.findMany({
      where: { organizationId, deletedAt: null, sector: { not: null } },
      distinct: ['sector'],
      select: { sector: true },
    });
    const aliases = candidates.map((item) => item.sector!).filter((value) => canonicalInventorySector(value).toLowerCase() === sector.toLowerCase());
    const items = await db.inventoryItem.findMany({
      where: { organizationId, deletedAt: null, sector: { in: aliases }, ...(scope === 'SURVEY_PENDING' ? pendingSurveySector : {}) },
      select: {
        id: true,
        revision: true,
        createdById: true,
        assignedToId: true,
        status: true,
        availability: true,
        surveyNoAnswerAt: true,
        surveyReopenedAt: true,
      },
      orderBy: { id: 'asc' },
    });
    const selectionVersion = createHash('sha256')
      .update(JSON.stringify({ organizationId, sector: sector.toLowerCase(), scope, items }))
      .digest('hex');
    return { sector, items, selectionVersion };
  }

  async sectorPreview(sector: string, user: RequestUser, scope: InventorySectorAccessScope = 'SECTOR', durationHours = 12) {
    const organizationId = this.sectorReviewer(user);
    const [selection, agents] = await Promise.all([
      this.sectorSelection(this.db, sector, organizationId, scope),
      this.db.user.findMany({
        where: { organizationId, role: 'BROKER_AGENT', deletedAt: null, status: 'ACTIVE' },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    const requestId = randomUUID();
    const context = {
      organizationId,
      actorId: user.id,
      sector: selection.sector.toLowerCase(),
      scope,
      selectionVersion: selection.selectionVersion,
      requestId,
      durationHours,
    };
    return {
      ...signSectorPreview(context, env().JWT_ACCESS_SECRET),
      requestId,
      sector: selection.sector,
      scope,
      inventoryCount: selection.items.length,
      selectionVersion: selection.selectionVersion,
      agents,
    };
  }

  async grantSector(input: InventorySectorAccessGrant, user: RequestUser, retry = 0): Promise<Record<string, any>> {
    const organizationId = this.sectorReviewer(user);
    this.requireEditGrantAuthority(user, input.editAllowed);
    return this.db
      .$transaction(
        async (tx) => {
          const batchId = input.requestId ?? randomUUID();
          const payloadHash = createHash('sha256')
            .update(
              JSON.stringify({
                actorId: user.id,
                sector: canonicalInventorySector(input.sector).toLowerCase(),
                scope: input.scope,
                agents: [...new Set(input.agentIds)].sort(),
                selectionVersion: input.selectionVersion,
                durationHours: input.durationHours,
                previewToken: input.previewToken ?? null,
                editAllowed: input.editAllowed,
              }),
            )
            .digest('hex');
          if (input.requestId) {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId + ':' + batchId}, 0))`;
            const prior = await tx.auditLog.findFirst({
              where: { organizationId, action: 'inventory.sector_access', meta: { path: ['batchId'], equals: batchId } },
            });
            if (prior) {
              const meta = prior.meta as Prisma.JsonObject;
              if (meta.payloadHash !== payloadHash) throw new ConflictException('This confirmation was already used. Reload the preview.');
              return meta.result as Prisma.JsonObject;
            }
          }
          const selection = await this.sectorSelection(tx, input.sector, organizationId, input.scope);
          if (selection.selectionVersion !== input.selectionVersion)
            throw new ConflictException('Sector inventory changed. Reload the access preview before granting.');
          if (!selection.items.length) throw new BadRequestException('No current properties in this sector');
          const recipients = [...new Set(input.agentIds)];
          const agents = await tx.user.findMany({
            where: { id: { in: recipients }, organizationId, role: 'BROKER_AGENT', deletedAt: null, status: 'ACTIVE' },
            select: { id: true },
          });
          if (agents.length !== recipients.length) throw new BadRequestException('Select only active agents from this firm');
          const now = new Date();
          const expiresAt = input.previewToken
            ? verifySectorPreview(
                input.previewToken,
                {
                  organizationId,
                  actorId: user.id,
                  sector: selection.sector.toLowerCase(),
                  scope: input.scope,
                  selectionVersion: input.selectionVersion,
                  requestId: input.requestId ?? '',
                  durationHours: input.durationHours,
                },
                env().JWT_ACCESS_SECRET,
                now,
              )
            : new Date(now.getTime() + input.durationHours * 3600000);
          const ids = selection.items.map((item) => item.id);
          for (const agentId of recipients) {
            const delegation = await tx.inventorySectorDelegation.create({
              data: {
                batchId,
                organizationId,
                agentId,
                sector: selection.sector,
                scope: input.scope,
                selectionVersion: input.selectionVersion,
                reviewedById: user.id,
                expiresAt,
                editAllowed: input.editAllowed,
              },
            });
            for (let start = 0; start < selection.items.length; start += 1000)
              await tx.inventorySectorAccessItem.createMany({
                data: selection.items.slice(start, start + 1000).map((item) => ({
                  delegationId: delegation.id,
                  inventoryId: item.id,
                  inventoryRevision: item.revision,
                })),
              });
            await this.queue(
              tx,
              [agentId],
              ids[0],
              'INVENTORY_ACCESS_APPROVED',
              `${selection.sector}: ${ids.length} properties available for ${input.durationHours} hours`,
            );
          }
          const result = {
            batchId,
            sector: selection.sector,
            inventoryCount: selection.items.length,
            granted: ids.length * recipients.length,
            expiresAt: expiresAt.toISOString(),
          };
          await tx.auditLog.create({
            data: {
              actorId: user.id,
              actorRole: user.role,
              organizationId,
              action: 'inventory.sector_access',
              entity: 'InventorySectorDelegation',
              meta: {
                batchId,
                payloadHash,
                result,
                scope: input.scope,
                sector: selection.sector,
                agents: recipients,
                inventoryCount: selection.items.length,
                durationHours: input.durationHours,
                editAllowed: input.editAllowed,
                expiresAt: expiresAt.toISOString(),
              },
            },
          });
          return result;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 },
      )
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code)) {
          if (input.requestId && retry < 2) return this.grantSector(input, user, retry + 1);
          throw new ConflictException('Sector access changed concurrently. Reload the preview and review before granting.');
        }
        throw error;
      });
  }

  async sectorDelegations(user: RequestUser, rawSector?: string) {
    if (rawSector && rawSector.length > 200) throw new BadRequestException('Invalid sector');
    const organizationId = user.role === 'BROKER_AGENT' ? requireOrg(user) : this.sectorReviewer(user);
    return this.db.inventorySectorDelegation.findMany({
      where: {
        organizationId,
        ...(rawSector ? { sector: canonicalInventorySector(rawSector) } : {}),
        ...(user.role === 'BROKER_AGENT' ? { agentId: user.id } : {}),
      },
      include: { agent: { select: { id: true, name: true } }, _count: { select: { items: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async changeSectorDelegation(id: string, input: InventorySectorAccessChange, user: RequestUser) {
    const organizationId = this.sectorReviewer(user);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventorySectorDelegation" WHERE id=${id} FOR UPDATE`;
      const grant = await tx.inventorySectorDelegation.findFirst({ where: { id, organizationId } });
      if (!grant) throw new NotFoundException('Sector delegation not found');
      if (grant.revision !== input.expectedRevision) throw new ConflictException('Sector delegation changed. Refresh before reviewing.');
      if (input.action === 'extend') {
        this.requireEditGrantAuthority(user, grant.editAllowed);
        const agent = await tx.user.findFirst({
          where: { id: grant.agentId, organizationId, role: 'BROKER_AGENT', status: 'ACTIVE', deletedAt: null },
          select: { id: true },
        });
        if (!agent) throw new BadRequestException('Only active firm agents can receive extended access');
      }
      const now = new Date();
      if (grant.revokedAt || grant.expiresAt <= now)
        throw new ConflictException('This delegation has ended. Review a fresh sector preview to grant access again.');
      const expiresAt = new Date(now.getTime() + input.durationHours * 3600000);
      if (input.action === 'extend' && expiresAt <= grant.expiresAt) throw new BadRequestException('Choose an expiry later than the current expiry');
      const updated = await tx.inventorySectorDelegation.update({
        where: { id },
        data: {
          ...(input.action === 'revoke' ? { revokedAt: now } : { expiresAt }),
          revision: { increment: 1 },
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          organizationId,
          action: 'inventory.sector_access.' + input.action,
          entity: 'InventorySectorDelegation',
          entityId: id,
          meta: {
            agentId: grant.agentId,
            previousExpiresAt: grant.expiresAt.toISOString(),
            expiresAt: updated.expiresAt.toISOString(),
            revision: updated.revision,
          },
        },
      });
      return updated;
    });
  }

  private async queue(tx: Prisma.TransactionClient, ids: string[], id: string, kind: string, title: string) {
    const notes = await tx.notification.createManyAndReturn({
      data: [...new Set(ids)].map((userId) => ({ userId, kind, title, link: '/broker/inventory/' + id, data: { inventoryId: id } })),
    });
    if (notes.length)
      await tx.job.createMany({
        data: notes.map((note) => ({
          type: 'inventory.access-notification',
          key: 'inventory-access:' + note.id,
          payload: { notificationId: note.id },
        })),
      });
  }

  async request(id: string, user: RequestUser) {
    if (user.role !== 'BROKER_AGENT') throw new ForbiddenException('Only an Agent can request property details');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id=${id} FOR UPDATE`;
      const item = await tx.inventoryItem.findFirst({ where: { id, organizationId: this.organization(user), deletedAt: null, ...this.readScope(user) } });
      if (!item) throw new NotFoundException('Available property not found');
      if (item.createdById === user.id || item.assignedToId === user.id) return { status: 'OWN' };
      const current = await tx.inventoryDetailAccess.findUnique({ where: { inventoryId_agentId: { inventoryId: id, agentId: user.id } } });
      if (current && ['PENDING', 'APPROVED'].includes(current.status) && !expiredGrant(current)) return { status: current.status };
      const request = await tx.inventoryDetailAccess.upsert({
        where: { inventoryId_agentId: { inventoryId: id, agentId: user.id } },
        create: { inventoryId: id, agentId: user.id },
        update: { status: 'PENDING', requestedAt: new Date(), reviewedAt: null, reviewedById: null, editAllowed: false },
      });
      const reviewers = await tx.user.findMany({
        where: { organizationId: this.organization(user), status: 'ACTIVE', deletedAt: null, ...reviewerWhere },
        select: { id: true },
      });
      const agent = await tx.user.findUnique({ where: { id: user.id }, select: { name: true } });
      await this.queue(
        tx,
        reviewers.map((member) => member.id),
        id,
        'INVENTORY_ACCESS_REQUESTED',
        `${agent?.name || 'An agent'} requested property details`,
      );
      return { status: request.status };
    });
  }

  async review(
    id: string,
    agentId: string,
    input: InventoryAccessReview | { action: 'approve' | 'reject' | 'revoke'; expectedUpdatedAt: string },
    user: RequestUser,
  ) {
    if (!this.reviewer(user)) throw new ForbiddenException('Property detail approval permission required');
    const durationHours = 'durationHours' in input ? input.durationHours : 12;
    const editAllowed = 'editAllowed' in input ? input.editAllowed : false;
    const accessMode = 'accessMode' in input ? input.accessMode : 'FULL';
    this.requireEditGrantAuthority(user, editAllowed);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id=${id} FOR UPDATE`;
      const item = await tx.inventoryItem.findFirst({ where: { id, organizationId: this.organization(user), deletedAt: null } });
      if (!item) throw new NotFoundException('Property not found');
      const access = await tx.inventoryDetailAccess.findFirst({
        where: { inventoryId: id, agentId, agent: { role: 'BROKER_AGENT', organizationId: item.organizationId, status: 'ACTIVE', deletedAt: null } },
      });
      if (!access) throw new NotFoundException('Agent access request not found');
      const status = input.action === 'approve' ? 'APPROVED' : input.action === 'reject' ? 'REJECTED' : 'REVOKED';
      if (access.status === status) return access;
      if (access.updatedAt.toISOString() !== input.expectedUpdatedAt) throw new ConflictException('This request changed. Refresh before reviewing.');
      if ((input.action === 'revoke' && access.status !== 'APPROVED') || (input.action !== 'revoke' && access.status !== 'PENDING'))
        throw new BadRequestException('This action is not available for the current access state');
      const updated = await tx.inventoryDetailAccess.update({
        where: { id: access.id },
        data: {
          status,
          reviewedById: user.id,
          reviewedAt: new Date(),
          ...(status === 'APPROVED' ? { expiresAt: new Date(Date.now() + durationHours * 60 * 60 * 1000), editAllowed, accessMode } : { editAllowed: false }),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          organizationId: item.organizationId,
          action: 'inventory.property_access.' + input.action,
          entity: 'InventoryDetailAccess',
          entityId: id,
          meta: { agentId, accessMode: updated.accessMode, editAllowed: updated.editAllowed, expiresAt: updated.expiresAt?.toISOString() ?? null },
        },
      });
      await this.queue(
        tx,
        [agentId],
        id,
        'INVENTORY_ACCESS_' + status,
        status === 'APPROVED' ? 'Property details access approved' : 'Property details access ' + status.toLowerCase(),
      );
      return updated;
    });
  }
}
