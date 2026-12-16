import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { hasDelegatedAccess } from '@brokeriq/shared';
import type { RequestUser } from '../../common/decorators';
import type { PrismaService } from '../../prisma/prisma.service';
import { inventoryDetailScope } from '../inventory/inventory-access.service';

export type OwnersDb = Prisma.TransactionClient | PrismaService;

/** One current Full-property scope is reused by directory, details, links and lease operations. */
export async function ownersAccess(db: OwnersDb, orgId: string, actor?: RequestUser) {
  const inventory: Prisma.InventoryItemWhereInput = { organizationId: orgId, deletedAt: null };
  const listing: Prisma.ListingWhereInput = { organizationId: orgId, deletedAt: null };
  if (actor && actor.orgId !== orgId && actor.role !== 'SUPER_ADMIN') throw new ForbiddenException();
  const restricted = actor && (actor.role === 'BROKER_AGENT' || actor.role === 'SUB_BROKER_ADMIN' || actor.delegatedActor);
  if (!restricted)
    return {
      inventory,
      listing,
      owner: { organizationId: orgId } as Prisma.OwnerWhereInput,
      tenancy: { organizationId: orgId } as Prisma.TenancyWhereInput,
      ownOwnerIds: [] as string[],
    };

  const permissionsActor = actor.delegatedActor ? { ...actor, role: 'SUB_BROKER_ADMIN' } : actor;
  const canReadInventory = hasDelegatedAccess(permissionsActor, 'inventory', 'view');
  inventory.AND = [canReadInventory ? inventoryDetailScope(actor.id) : { id: { in: [] } }];
  listing.OR = [{ inventoryOrigin: { is: inventory } }, { inventoryOrigin: { is: null }, postedById: actor.id }];
  const [allowedInventory, ownedRows, trackedDeals, trackedLeases] = await Promise.all([
    db.inventoryItem.findMany({ where: inventory, select: { id: true } }),
    db.auditLog.findMany({
      where: { organizationId: orgId, actorId: actor.id, action: { in: ['owner.create', 'tenancy.create'] } },
      select: { action: true, entityId: true },
    }),
    db.deal.findMany({
      where: { organizationId: orgId },
      select: { id: true, inventoryId: true, privacyInventoryIds: true, listing: { select: { inventoryOrigin: { select: { id: true } } } } },
    }),
    db.tenancy.findMany({ where: { organizationId: orgId, NOT: { privacyInventoryIds: { isEmpty: true } } }, select: { id: true, privacyInventoryIds: true } }),
  ]);
  const allowed = new Set(allowedInventory.map((row) => row.id));
  const ownOwnerIds = ownedRows.filter((row) => row.action === 'owner.create' && row.entityId).map((row) => row.entityId!);
  const ownTenancyIds = ownedRows.filter((row) => row.action === 'tenancy.create' && row.entityId).map((row) => row.entityId!);
  const blockedDeals = trackedDeals
    .filter((row) => [...row.privacyInventoryIds, row.inventoryId, row.listing?.inventoryOrigin?.id].filter(Boolean).some((id) => !allowed.has(id!)))
    .map((row) => row.id);
  const blockedLeases = trackedLeases.filter((row) => row.privacyInventoryIds.some((id) => !allowed.has(id))).map((row) => row.id);
  const standalone: Prisma.TenancyWhereInput = { inventoryId: null, listingId: null, dealId: null, id: { in: ownTenancyIds } };
  const tenancy: Prisma.TenancyWhereInput = {
    organizationId: orgId,
    AND: [
      {
        OR: [
          { inventory: { is: inventory } },
          { inventoryId: null, listing: { is: listing } },
          { inventoryId: null, listingId: null, deal: { is: { agentId: actor.id, lead: { assignedToId: actor.id, deletedAt: null } } } },
          standalone,
        ],
      },
      { id: { notIn: blockedLeases } },
      { OR: [{ dealId: null }, { dealId: { notIn: blockedDeals } }] },
    ],
  };
  const owner: Prisma.OwnerWhereInput = {
    organizationId: orgId,
    OR: [
      { inventoryItems: { some: inventory } },
      { listings: { some: listing } },
      { tenancies: { some: tenancy } },
      { id: { in: ownOwnerIds }, listings: { none: {} }, inventoryItems: { none: {} }, tenancies: { every: standalone } },
    ],
  };
  return { inventory, listing, owner, tenancy, ownOwnerIds };
}

/** Secrets and broad financial fields never piggyback on an Agent directory response. */
export function presentOwner<
  T extends {
    id: string;
    notes: string | null;
    pan?: string | null;
    upiId?: string | null;
    reportToken?: string | null;
    reportExpiresAt?: Date | null;
    reportWeeklySentAt?: Date | null;
  },
>(owner: T, actor?: RequestUser, ownStandalone = false) {
  if (!actor || (!['BROKER_AGENT', 'SUB_BROKER_ADMIN'].includes(actor.role) && !actor.delegatedActor))
    return { ...owner, privacyRestricted: false, canManagePaymentDetails: true, canManageReportLink: true };
  const { reportToken: _reportToken, reportExpiresAt: _expiry, reportWeeklySentAt: _sentAt, pan: _pan, upiId: _upiId, ...safe } = owner;
  return { ...safe, notes: ownStandalone ? owner.notes : null, privacyRestricted: !ownStandalone, canManagePaymentDetails: false, canManageReportLink: false };
}
