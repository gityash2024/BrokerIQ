import { ModulesService } from '../../core/features/modules.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { normalizeIndianPhone, hasDelegatedAccess, type OwnerInput, type OwnerPatch, type LeaseInput, type LeasePatch } from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { JobDeferred, JobsService } from '../../core/jobs/jobs.service';
import { EventsService } from '../../core/events/events.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import type { RequestUser } from '../../common/decorators';
import { env } from '../../config/env';
import { ownersAccess, presentOwner, type OwnersDb } from './owners-access';
import { addLeaseMonths, assertLeaseDates, assertOwnerVersion, nextOwnerVersion } from './lease-dates';

export type { OwnerInput } from '@brokeriq/shared';
export type TenancyInput = LeaseInput;
export const RENEWAL_REMINDER_DAYS = [60, 30, 7];
const DEFAULT_LEASE_MONTHS = 11;
const inventorySelect = {
  id: true,
  propertyCode: true,
  sector: true,
  houseNo: true,
  unitLabel: true,
  purpose: true,
  availability: true,
  monthlyRent: true,
  totalSalePrice: true,
  ownerUserId: true,
  ownerRecordId: true,
  publishedListingId: true,
} as const;
const listingSelect = { id: true, slug: true, title: true, status: true, price: true, coverUrl: true, availableFrom: true } as const;
const tenancyInclude = {
  listing: { select: listingSelect },
  inventory: { select: inventorySelect },
  owner: { select: { id: true, name: true, phone: true } },
} as const;

/** Existing Owner/Tenancy ledgers; private inventory links do not manufacture marketplace listings. */
@Injectable()
export class OwnersService implements OnModuleInit {
  private readonly logger = new Logger(OwnersService.name);
  constructor(
    private readonly modulePolicy: ModulesService,
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly notifications: NotificationsService,
    private readonly jobs: JobsService,
  ) {
    this.jobs.register('deal.closed', async ({ dealId }) => {
      if (!(await this.modulePolicy.enabled('owners')))
        throw new JobDeferred('Rental operations are not enabled; closed deal retained for later processing', new Date(Date.now() + 60 * 60_000));
      await this.tenancyFromDeal(dealId);
    });
    this.jobs.register('owners.renewal-notification', async ({ notificationId, tenancyId, endDate }) => {
      if (!(await this.modulePolicy.enabled('owners'))) throw new JobDeferred('Rental operations are not enabled', new Date(Date.now() + 60 * 60_000));
      const note = await this.prisma.notification.findUnique({ where: { id: notificationId }, include: { user: true } });
      if (!note || note.user.status !== 'ACTIVE' || note.user.deletedAt) return;
      const lease = await this.prisma.tenancy.findUnique({ where: { id: tenancyId } });
      if (
        !lease ||
        lease.status !== 'ACTIVE' ||
        lease.endDate.toISOString() !== endDate ||
        lease.endDate < new Date() ||
        note.user.organizationId !== lease.organizationId
      )
        return;
      const user: RequestUser = {
        id: note.user.id,
        role: note.user.role,
        orgId: note.user.organizationId,
        email: note.user.email,
        delegatedPermissions: note.user.delegatedPermissions,
      };
      if (!hasDelegatedAccess(user, 'owners', 'view')) return;
      try {
        await this.authorizeTenancy(lease.organizationId, lease.id, user);
      } catch (error) {
        if (error instanceof ForbiddenException || error instanceof NotFoundException) return;
        throw error;
      }
      await this.notifications.dispatchSaved(note);
    });
  }
  onModuleInit() {
    this.events.on('deal.closed', (event) => this.tenancyFromDeal(event.dealId));
  }

  /** Called inside mutation transactions as well as adjacent rental controllers. */
  async authorizeOwner(orgId: string, id: string, actor?: RequestUser, db: OwnersDb = this.prisma) {
    const scope = await ownersAccess(db, orgId, actor);
    const owner = await db.owner.findFirst({ where: { AND: [scope.owner, { id }] } });
    if (!owner) throw new NotFoundException('Owner not found');
    return owner;
  }
  async authorizeTenancy(orgId: string, id: string, actor?: RequestUser, db: OwnersDb = this.prisma) {
    const scope = await ownersAccess(db, orgId, actor);
    const lease = await db.tenancy.findFirst({ where: { AND: [scope.tenancy, { id }] } });
    if (!lease) throw new NotFoundException('Lease not found');
    return lease;
  }
  private async audit(
    tx: Prisma.TransactionClient,
    actor: RequestUser | undefined,
    orgId: string,
    action: string,
    entity: string,
    id: string,
    meta?: Prisma.InputJsonObject,
  ) {
    if (!actor) return;
    await tx.auditLog.create({
      data: {
        organizationId: orgId,
        actorId: actor.id,
        actorRole: actor.delegatedActor ? 'SUB_BROKER_ADMIN' : actor.role,
        action,
        entity,
        entityId: id,
        ...(meta ? { meta } : {}),
      },
    });
  }

  /** Keep the existing listing sync; add valid actual private-inventory contacts without overwriting explicit links. */
  async syncFromListings(orgId: string) {
    const [listings, inventory] = await Promise.all([
      this.prisma.listing.findMany({
        where: { organizationId: orgId, ownerId: null, deletedAt: null, contactPhone: { not: null } },
        select: { id: true, contactName: true, contactPhone: true },
        take: 500,
      }),
      this.prisma.inventoryItem.findMany({
        where: { organizationId: orgId, ownerRecordId: null, deletedAt: null, ownerPhone: { not: null } },
        select: { id: true, ownerName: true, ownerPhone: true },
        take: 500,
      }),
    ]);
    let linked = 0;
    for (const item of [
      ...listings.map((row) => ({ kind: 'listing' as const, id: row.id, name: row.contactName, rawPhone: row.contactPhone! })),
      ...inventory.map((row) => ({ kind: 'inventory' as const, id: row.id, name: row.ownerName, rawPhone: row.ownerPhone! })),
    ]) {
      const phone = normalizeIndianPhone(item.rawPhone);
      // Unknown/import placeholders are not new owner identities.
      if (!phone) continue;
      linked += await this.prisma.$transaction(async (tx) => {
        await tx.owner.createMany({ data: [{ organizationId: orgId, phone, name: item.name?.trim() || 'Owner' }], skipDuplicates: true });
        const owner = await tx.owner.findUnique({ where: { organizationId_phone: { organizationId: orgId, phone } }, select: { id: true } });
        if (!owner) return 0;
        await tx.$queryRaw`SELECT id FROM "Owner" WHERE id=${owner.id} AND "organizationId"=${orgId} FOR UPDATE`;
        if (item.kind === 'listing')
          return (
            await tx.listing.updateMany({
              where: { id: item.id, organizationId: orgId, deletedAt: null, ownerId: null, contactPhone: item.rawPhone },
              data: { ownerId: owner.id },
            })
          ).count;
        return (
          await tx.inventoryItem.updateMany({
            where: { id: item.id, organizationId: orgId, deletedAt: null, ownerRecordId: null, ownerPhone: item.rawPhone },
            data: { ownerRecordId: owner.id },
          })
        ).count;
      });
    }
    return linked;
  }
  private async syncForAdmin(orgId: string, actor?: RequestUser) {
    if (!actor || (actor.role === 'BROKER_ADMIN' && !actor.delegatedActor && !actor.rolePermissions)) await this.syncFromListings(orgId);
  }

  async list(orgId: string, q?: string, actor?: RequestUser) {
    await this.syncForAdmin(orgId, actor);
    const scope = await ownersAccess(this.prisma, orgId, actor);
    const rows = await this.prisma.owner.findMany({
      where: {
        AND: [
          scope.owner,
          ...(q
            ? [
                {
                  OR: [
                    { name: { contains: q, mode: 'insensitive' as const } },
                    { phone: { contains: q } },
                    { email: { contains: q, mode: 'insensitive' as const } },
                  ],
                },
              ]
            : []),
        ],
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 300,
      include: {
        _count: { select: { listings: { where: scope.listing }, inventoryItems: { where: scope.inventory } } },
        tenancies: { where: { AND: [scope.tenancy, { status: 'ACTIVE' }] }, select: { id: true, endDate: true }, orderBy: { endDate: 'asc' }, take: 1 },
      },
    });
    return rows.map((row) => presentOwner(row, actor, scope.ownOwnerIds.includes(row.id) && !row._count.listings && !row._count.inventoryItems));
  }
  async overview(orgId: string, actor?: RequestUser) {
    await this.syncForAdmin(orgId, actor);
    const scope = await ownersAccess(this.prisma, orgId, actor);
    const now = new Date();
    const [owners, activeLeases, endingWithin30Days, rent] = await Promise.all([
      this.prisma.owner.count({ where: scope.owner }),
      this.prisma.tenancy.count({ where: { AND: [scope.tenancy, { status: 'ACTIVE' }] } }),
      this.prisma.tenancy.count({
        where: { AND: [scope.tenancy, { status: 'ACTIVE', endDate: { gte: now, lte: new Date(now.getTime() + 30 * 86400_000) } }] },
      }),
      this.prisma.tenancy.aggregate({ where: { AND: [scope.tenancy, { status: 'ACTIVE' }] }, _sum: { rent: true } }),
    ]);
    return { owners, activeLeases, endingWithin30Days, monthlyRent: Math.round((rent._sum.rent ?? 0) * 100) / 100 };
  }
  async get(orgId: string, id: string, actor?: RequestUser) {
    const scope = await ownersAccess(this.prisma, orgId, actor);
    const owner = await this.prisma.owner.findFirst({
      where: { AND: [scope.owner, { id }] },
      include: {
        _count: { select: { listings: { where: scope.listing }, inventoryItems: { where: scope.inventory } } },
        listings: { where: scope.listing, select: listingSelect, orderBy: { updatedAt: 'desc' } },
        inventoryItems: { where: scope.inventory, select: inventorySelect, orderBy: { updatedAt: 'desc' } },
        tenancies: { where: scope.tenancy, orderBy: [{ startDate: 'desc' }, { id: 'desc' }], include: tenancyInclude },
      },
    });
    if (!owner) throw new NotFoundException('Owner not found');
    return presentOwner(owner, actor, scope.ownOwnerIds.includes(owner.id) && !owner.listings.length && !owner.inventoryItems.length);
  }
  async create(orgId: string, input: OwnerInput, actor?: RequestUser) {
    const phone = normalizeIndianPhone(input.phone) ?? input.phone;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const exists = await tx.owner.findUnique({ where: { organizationId_phone: { organizationId: orgId, phone } } });
        if (exists) throw new ConflictException('इस number का owner पहले से है');
        const owner = await tx.owner.create({
          data: { organizationId: orgId, name: input.name, phone, email: input.email || null, notes: input.notes ?? null, tags: input.tags ?? [] },
        });
        await this.audit(tx, actor, orgId, 'owner.create', 'Owner', owner.id);
        return presentOwner(owner, actor, true);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('इस number का owner पहले से है');
      throw error;
    }
  }
  async update(orgId: string, id: string, input: OwnerPatch, actor: RequestUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Owner" WHERE id=${id} AND "organizationId"=${orgId} FOR UPDATE`;
      const owner = await this.authorizeOwner(orgId, id, actor, tx);
      assertOwnerVersion(owner.updatedAt, input.expectedUpdatedAt);
      const { expectedUpdatedAt: _expected, ...fields } = input;
      const scope = await ownersAccess(tx, orgId, actor);
      const standalone =
        scope.ownOwnerIds.includes(id) &&
        !(await tx.inventoryItem.count({ where: { ownerRecordId: id } })) &&
        !(await tx.listing.count({ where: { ownerId: id } }));
      if ((actor.role === 'BROKER_AGENT' || actor.role === 'SUB_BROKER_ADMIN' || actor.delegatedActor) && !standalone && fields.notes !== undefined) {
        if (fields.notes !== null) throw new ForbiddenException('Private owner notes cannot be edited from this view');
        delete fields.notes; // A masked null echoed by an older client must not erase hidden data.
      }
      const phone = fields.phone ? (normalizeIndianPhone(fields.phone) ?? fields.phone) : undefined;
      if (phone && (await tx.owner.count({ where: { organizationId: orgId, phone, NOT: { id } } })))
        throw new ConflictException('इस number का owner पहले से है');
      const result = await tx.owner.update({
        where: { id },
        data: { ...fields, phone, email: fields.email === '' ? null : fields.email, updatedAt: nextOwnerVersion(owner.updatedAt) },
      });
      await this.audit(tx, actor, orgId, 'owner.update', 'Owner', id);
      return presentOwner(result, actor, standalone);
    });
  }
  async remove(orgId: string, id: string, actor: RequestUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Owner" WHERE id=${id} AND "organizationId"=${orgId} FOR UPDATE`;
      await this.authorizeOwner(orgId, id, actor, tx);
      const count = await tx.owner.findUniqueOrThrow({
        where: { id },
        select: { _count: { select: { listings: true, inventoryItems: true, tenancies: true } } },
      });
      if (Object.values(count._count).some(Boolean)) throw new ConflictException('An owner with linked properties or leases cannot be deleted');
      await tx.owner.delete({ where: { id } });
      await this.audit(tx, actor, orgId, 'owner.delete', 'Owner', id);
      return { ok: true };
    });
  }
  async propertyOptions(orgId: string, search = '', ownerId?: string, actor?: RequestUser) {
    if (ownerId) await this.authorizeOwner(orgId, ownerId, actor);
    const scope = await ownersAccess(this.prisma, orgId, actor);
    const [inventory, listings] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where: {
          AND: [
            scope.inventory,
            ...(ownerId ? [{ OR: [{ ownerRecordId: ownerId }, { ownerRecordId: null }] }] : []),
            ...(search
              ? [
                  {
                    OR: [
                      { propertyCode: { contains: search, mode: 'insensitive' as const } },
                      { sector: { contains: search, mode: 'insensitive' as const } },
                      { houseNo: { contains: search, mode: 'insensitive' as const } },
                    ],
                  },
                ]
              : []),
          ],
        },
        select: inventorySelect,
        orderBy: { updatedAt: 'desc' },
        take: 50,
      }),
      this.prisma.listing.findMany({
        where: {
          AND: [
            scope.listing,
            { inventoryOrigin: { is: null } },
            ...(ownerId ? [{ OR: [{ ownerId }, { ownerId: null }] }] : []),
            ...(search ? [{ title: { contains: search, mode: 'insensitive' as const } }] : []),
          ],
        },
        select: listingSelect,
        orderBy: { updatedAt: 'desc' },
        take: 50,
      }),
    ]);
    return { inventory, listings };
  }
  async linkListing(orgId: string, ownerId: string, listingId: string, actor?: RequestUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Owner" WHERE id=${ownerId} AND "organizationId"=${orgId} FOR UPDATE`;
      await this.authorizeOwner(orgId, ownerId, actor, tx);
      const scope = await ownersAccess(tx, orgId, actor);
      const listing = await tx.listing.findFirst({ where: { AND: [scope.listing, { id: listingId }] }, select: { id: true } });
      if (!listing) throw new NotFoundException('Listing not found');
      const linked = await tx.listing.update({ where: { id: listingId }, data: { ownerId }, select: { id: true, ownerId: true } });
      await this.audit(tx, actor, orgId, 'owner.link-listing', 'Owner', ownerId, { listingId });
      return linked;
    });
  }
  async linkInventory(orgId: string, ownerId: string, inventoryId: string, actor?: RequestUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Owner" WHERE id=${ownerId} AND "organizationId"=${orgId} FOR UPDATE`;
      await this.authorizeOwner(orgId, ownerId, actor, tx);
      const scope = await ownersAccess(tx, orgId, actor);
      const item = await tx.inventoryItem.findFirst({ where: { AND: [scope.inventory, { id: inventoryId }] }, select: { id: true, publishedListingId: true } });
      if (!item) throw new NotFoundException('Inventory property not found');
      const linked = await tx.inventoryItem.update({ where: { id: inventoryId }, data: { ownerRecordId: ownerId }, select: { id: true, ownerRecordId: true } });
      if (item.publishedListingId)
        await tx.listing.updateMany({ where: { id: item.publishedListingId, organizationId: orgId, deletedAt: null }, data: { ownerId } });
      await this.audit(tx, actor, orgId, 'owner.link-inventory', 'Owner', ownerId, { inventoryId });
      return linked;
    });
  }

  async tenancies(orgId: string, status?: string, actor?: RequestUser, query?: { q?: string; endingWithinDays?: number }) {
    const scope = await ownersAccess(this.prisma, orgId, actor);
    const now = new Date();
    return this.prisma.tenancy.findMany({
      where: {
        AND: [
          scope.tenancy,
          ...(status ? [{ status: status as 'ACTIVE' | 'RENEWED' | 'ENDED' }] : []),
          ...(query?.endingWithinDays ? [{ endDate: { gte: now, lte: new Date(now.getTime() + query.endingWithinDays * 86400_000) } }] : []),
          ...(query?.q
            ? [
                {
                  OR: [
                    { tenantName: { contains: query.q, mode: 'insensitive' as const } },
                    { tenantPhone: { contains: query.q } },
                    { owner: { name: { contains: query.q, mode: 'insensitive' as const } } },
                    { inventory: { propertyCode: { contains: query.q, mode: 'insensitive' as const } } },
                    { listing: { title: { contains: query.q, mode: 'insensitive' as const } } },
                  ],
                },
              ]
            : []),
        ],
      },
      orderBy: [{ status: 'asc' }, { endDate: 'asc' }, { id: 'asc' }],
      take: 300,
      include: tenancyInclude,
    });
  }
  async getTenancy(orgId: string, id: string, actor?: RequestUser) {
    const scope = await ownersAccess(this.prisma, orgId, actor);
    const row = await this.prisma.tenancy.findFirst({ where: { AND: [scope.tenancy, { id }] }, include: tenancyInclude });
    if (!row) throw new NotFoundException('Lease not found');
    return row;
  }
  private async propertyLinks(db: OwnersDb, orgId: string, input: Pick<LeaseInput, 'inventoryId' | 'listingId' | 'ownerId'>, actor?: RequestUser) {
    const scope = await ownersAccess(db, orgId, actor);
    const inventory = input.inventoryId
      ? await db.inventoryItem.findFirst({
          where: { AND: [scope.inventory, { id: input.inventoryId }] },
          select: { id: true, ownerRecordId: true, publishedListingId: true },
        })
      : null;
    if (input.inventoryId && !inventory) throw new BadRequestException('Inventory property not found');
    const listing = input.listingId
      ? await db.listing.findFirst({
          where: { AND: [scope.listing, { id: input.listingId }] },
          select: { id: true, ownerId: true, inventoryOrigin: { select: { id: true } } },
        })
      : null;
    if (input.listingId && !listing) throw new BadRequestException('Listing not found');
    if (inventory && listing && inventory.publishedListingId !== listing.id)
      throw new BadRequestException('Inventory and listing refer to different properties');
    const ownerId = input.ownerId === undefined ? (inventory?.ownerRecordId ?? listing?.ownerId ?? null) : input.ownerId;
    if (ownerId && !(await db.owner.findFirst({ where: { AND: [scope.owner, { id: ownerId }] }, select: { id: true } })))
      throw new BadRequestException('Owner not found');
    if (ownerId && ((inventory?.ownerRecordId && inventory.ownerRecordId !== ownerId) || (listing?.ownerId && listing.ownerId !== ownerId)))
      throw new BadRequestException('The selected owner does not match the linked property; review its owner association first');
    return { inventoryId: inventory?.id ?? listing?.inventoryOrigin?.id ?? null, listingId: listing?.id ?? null, ownerId };
  }
  private async privacyScopes(
    db: OwnersDb,
    orgId: string,
    lease: { inventoryId?: string | null; listingId?: string | null; dealId?: string | null; privacyInventoryIds?: string[] },
  ) {
    const listing = lease.listingId
      ? await db.listing.findFirst({ where: { id: lease.listingId, organizationId: orgId }, select: { inventoryOrigin: { select: { id: true } } } })
      : null;
    const deal = lease.dealId
      ? await db.deal.findFirst({ where: { id: lease.dealId, organizationId: orgId }, select: { inventoryId: true, privacyInventoryIds: true } })
      : null;
    return [
      ...new Set(
        [...(lease.privacyInventoryIds ?? []), ...(deal?.privacyInventoryIds ?? []), lease.inventoryId, listing?.inventoryOrigin?.id, deal?.inventoryId].filter(
          (id): id is string => !!id,
        ),
      ),
    ];
  }
  async createTenancy(orgId: string, input: LeaseInput, actor?: RequestUser) {
    return this.prisma.$transaction(async (tx) => {
      if (input.ownerId) await tx.$queryRaw`SELECT id FROM "Owner" WHERE id=${input.ownerId} AND "organizationId"=${orgId} FOR UPDATE`;
      const links = await this.propertyLinks(tx, orgId, input, actor);
      const end = input.endDate ?? addLeaseMonths(input.startDate, DEFAULT_LEASE_MONTHS);
      assertLeaseDates(input.startDate, end);
      const lease = await tx.tenancy.create({
        data: {
          organizationId: orgId,
          ...links,
          tenantName: input.tenantName,
          tenantPhone: input.tenantPhone ? (normalizeIndianPhone(input.tenantPhone) ?? input.tenantPhone) : null,
          tenantEmail: input.tenantEmail?.toLowerCase() || null,
          rentDueDay: input.rentDueDay ?? null,
          rent: input.rent,
          startDate: input.startDate,
          endDate: end,
          notes: input.notes ?? null,
          terms: input.terms ?? Prisma.DbNull,
          privacyInventoryIds: await this.privacyScopes(tx, orgId, links),
        },
      });
      await this.audit(tx, actor, orgId, 'tenancy.create', 'Tenancy', lease.id);
      return lease;
    });
  }
  async updateTenancy(orgId: string, id: string, patch: LeasePatch, actor?: RequestUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenancy" WHERE id=${id} AND "organizationId"=${orgId} FOR UPDATE`;
      const lease = await this.authorizeTenancy(orgId, id, actor, tx);
      assertOwnerVersion(lease.updatedAt, patch.expectedUpdatedAt);
      const { renewMonths, expectedUpdatedAt: _expected, terms, ...rest } = patch;
      // One source term can only produce one successor. Terminal reopen policy is separately reviewed.
      if (renewMonths && lease.status !== 'ACTIVE')
        throw new ConflictException('This lease is already closed or renewed; refresh its history before creating another term');
      const mergedLinks = await this.propertyLinks(
        tx,
        orgId,
        {
          inventoryId: rest.inventoryId === undefined ? lease.inventoryId : rest.inventoryId,
          listingId: rest.listingId === undefined ? lease.listingId : rest.listingId,
          ownerId: rest.ownerId === undefined ? lease.ownerId : rest.ownerId,
        },
        actor,
      );
      const mergedTerms =
        terms === undefined
          ? lease.terms
          : terms === null
            ? null
            : { ...(typeof lease.terms === 'object' && lease.terms !== null && !Array.isArray(lease.terms) ? lease.terms : {}), ...terms };
      const phone = rest.tenantPhone === undefined ? lease.tenantPhone : rest.tenantPhone ? (normalizeIndianPhone(rest.tenantPhone) ?? rest.tenantPhone) : null;
      const email = rest.tenantEmail === undefined ? lease.tenantEmail : rest.tenantEmail?.toLowerCase() || null;
      const privacyInventoryIds = [...new Set([...(await this.privacyScopes(tx, orgId, lease)), ...(await this.privacyScopes(tx, orgId, mergedLinks))])];
      const startDate = renewMonths ? lease.endDate : (rest.startDate ?? lease.startDate);
      const endDate = renewMonths ? addLeaseMonths(lease.endDate, renewMonths) : (rest.endDate ?? lease.endDate);
      assertLeaseDates(startDate, endDate);
      if (renewMonths) {
        const renewed = await tx.tenancy.create({
          data: {
            organizationId: orgId,
            ...mergedLinks,
            dealId: lease.dealId,
            tenantName: rest.tenantName ?? lease.tenantName,
            tenantPhone: phone,
            tenantEmail: email,
            tenantUserId: phone === lease.tenantPhone && email === lease.tenantEmail ? lease.tenantUserId : null,
            rentDueDay: rest.rentDueDay === undefined ? lease.rentDueDay : rest.rentDueDay,
            rent: rest.rent ?? lease.rent,
            startDate,
            endDate,
            notes: rest.notes === undefined ? lease.notes : rest.notes,
            terms: mergedTerms ?? Prisma.DbNull,
            privacyInventoryIds,
          },
        });
        await tx.tenancy.update({ where: { id }, data: { status: 'RENEWED', privacyInventoryIds, updatedAt: nextOwnerVersion(lease.updatedAt) } });
        await this.audit(tx, actor, orgId, 'tenancy.renew', 'Tenancy', id, { successorId: renewed.id, renewMonths });
        await this.audit(tx, actor, orgId, 'tenancy.create', 'Tenancy', renewed.id, { previousId: id });
        return renewed;
      }
      const {
        inventoryId: _inventoryId,
        listingId: _listingId,
        ownerId: _ownerId,
        endDate: _endDate,
        tenantPhone: _phone,
        tenantEmail: _email,
        ...fields
      } = rest;
      const updated = await tx.tenancy.update({
        where: { id },
        data: {
          ...fields,
          ...mergedLinks,
          endDate,
          tenantPhone: phone,
          tenantEmail: email,
          ...(phone !== lease.tenantPhone || email !== lease.tenantEmail ? { tenantUserId: null } : {}),
          ...(terms !== undefined ? { terms: mergedTerms ?? Prisma.DbNull } : {}),
          privacyInventoryIds,
          updatedAt: nextOwnerVersion(lease.updatedAt),
        },
      });
      await this.audit(tx, actor, orgId, rest.status === 'ENDED' ? 'tenancy.end' : 'tenancy.update', 'Tenancy', id, {
        previousStatus: lease.status,
        status: updated.status,
      });
      return updated;
    });
  }

  async tenancyFromDeal(dealId: string) {
    if (!(await this.modulePolicy.enabled('owners'))) return;
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Deal" WHERE id=${dealId} FOR UPDATE`;
      const deal = await tx.deal.findUnique({ where: { id: dealId }, include: { lead: true, listing: true, inventory: true } });
      if (!deal || deal.status !== 'CLOSED' || deal.lead.organizationId !== deal.organizationId) return null;
      const property = deal.inventory ?? deal.listing;
      if (!property || property.purpose !== 'RENT' || property.deletedAt || property.organizationId !== deal.organizationId) return null;
      const existing = await tx.tenancy.findFirst({ where: { dealId } });
      if (existing) return existing;
      const inventory =
        deal.inventory ??
        (deal.listingId
          ? await tx.inventoryItem.findFirst({ where: { publishedListingId: deal.listingId, organizationId: deal.organizationId, deletedAt: null } })
          : null);
      let ownerId = inventory?.ownerRecordId ?? deal.listing?.ownerId ?? null;
      const ownerPhone = normalizeIndianPhone(inventory?.ownerPhone ?? deal.listing?.contactPhone ?? '');
      if (!ownerId && ownerPhone) {
        await tx.owner.createMany({
          data: [
            { organizationId: deal.organizationId, phone: ownerPhone, name: inventory?.ownerName?.trim() || deal.listing?.contactName?.trim() || 'Owner' },
          ],
          skipDuplicates: true,
        });
        ownerId = (await tx.owner.findUniqueOrThrow({ where: { organizationId_phone: { organizationId: deal.organizationId, phone: ownerPhone } } })).id;
      }
      if (ownerId) {
        const owner = await tx.owner.findFirst({ where: { id: ownerId, organizationId: deal.organizationId } });
        if (!owner) throw new BadRequestException('Deal owner is outside this firm');
        if (inventory) await tx.inventoryItem.updateMany({ where: { id: inventory.id, ownerRecordId: null }, data: { ownerRecordId: ownerId } });
        if (deal.listingId)
          await tx.listing.updateMany({ where: { id: deal.listingId, ownerId: null, organizationId: deal.organizationId }, data: { ownerId } });
      }
      const start = deal.closedAt ?? new Date();
      const rent = inventory ? Number(inventory.monthlyRent ?? inventory.rent ?? inventory.price) : deal.listing!.price;
      if (!Number.isFinite(rent) || rent < 0) throw new BadRequestException('Record the agreed monthly rent before creating this lease');
      return tx.tenancy.create({
        data: {
          organizationId: deal.organizationId,
          listingId: deal.listingId,
          inventoryId: inventory?.id ?? null,
          ownerId,
          dealId,
          tenantName: deal.lead.name,
          tenantPhone: deal.lead.phone,
          rent,
          startDate: start,
          endDate: addLeaseMonths(start, DEFAULT_LEASE_MONTHS),
          privacyInventoryIds: await this.privacyScopes(tx, deal.organizationId, { ...deal, inventoryId: inventory?.id }),
        },
      });
    });
  }

  @Cron('0 30 4 * * *')
  async renewalReminders() {
    if (!(await this.modulePolicy.enabled('owners')) || !env().JOBS_ENABLED) return;
    await this.runRenewalReminders();
  }
  async runRenewalReminders(now = new Date()) {
    const due = await this.prisma.tenancy.findMany({
      where: { status: 'ACTIVE', endDate: { lte: new Date(now.getTime() + 60 * 86400_000) } },
      orderBy: { endDate: 'asc' },
      select: { id: true },
      take: 1000,
    });
    let sent = 0;
    for (const row of due)
      sent += await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Tenancy" WHERE id=${row.id} FOR UPDATE`;
        const lease = await tx.tenancy.findUnique({ where: { id: row.id }, include: { deal: { select: { leadId: true, agentId: true } } } });
        if (!lease || lease.status !== 'ACTIVE') return 0;
        const days = Math.ceil((lease.endDate.getTime() - now.getTime()) / 86400_000);
        if (days < 0) {
          await tx.tenancy.update({ where: { id: lease.id }, data: { status: 'ENDED', updatedAt: nextOwnerVersion(lease.updatedAt) } });
          return 0;
        }
        const crossed = RENEWAL_REMINDER_DAYS.filter((day) => days <= day && !lease.remindersSent.includes(day));
        if (!crossed.length) return 0;
        const title = `Lease renewal due in ${days} days`;
        const body = 'Open Owners & leases to review the current property, tenant and agreed terms.';
        // A durable, generic reminder does not retain private addresses after access is revoked.
        if (lease.deal?.leadId)
          await tx.followUp.create({
            data: {
              organizationId: lease.organizationId,
              leadId: lease.deal.leadId,
              assignedToId: lease.deal.agentId,
              type: 'CALL',
              dueAt: new Date(now.getTime() + 3600_000),
              note: `${title}. ${body}`,
            },
          });
        const recipients = await tx.user.findMany({
          where: {
            organizationId: lease.organizationId,
            status: 'ACTIVE',
            deletedAt: null,
            ...(lease.deal?.agentId ? { id: lease.deal.agentId } : { role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN'] } }),
          },
        });
        for (const recipient of recipients) {
          const user: RequestUser = {
            id: recipient.id,
            role: recipient.role,
            orgId: recipient.organizationId,
            email: recipient.email,
            delegatedPermissions: recipient.delegatedPermissions,
          };
          if (!hasDelegatedAccess(user, 'owners', 'view')) continue;
          const scope = await ownersAccess(tx, lease.organizationId, user);
          if (!(await tx.tenancy.findFirst({ where: { AND: [scope.tenancy, { id: lease.id }] }, select: { id: true } }))) continue;
          const notification = await tx.notification.create({
            data: {
              userId: recipient.id,
              kind: 'TENANCY_RENEWAL',
              title,
              body,
              link: `/broker/owners?tab=leases&focus=${lease.id}`,
              data: { tenancyId: lease.id },
            },
          });
          await tx.job.create({
            data: {
              type: 'owners.renewal-notification',
              key: `owners-renewal:${lease.id}:${lease.endDate.toISOString()}:${Math.min(...crossed)}:${recipient.id}`,
              payload: { notificationId: notification.id, tenancyId: lease.id, endDate: lease.endDate.toISOString() },
            },
          });
        }
        if (Math.min(...crossed) <= 30 && lease.listingId)
          await tx.listing.updateMany({
            where: { id: lease.listingId, organizationId: lease.organizationId, deletedAt: null },
            data: { availableFrom: lease.endDate },
          });
        await tx.tenancy.update({ where: { id: lease.id }, data: { remindersSent: { push: crossed } } });
        return 1;
      });
    if (sent) this.logger.log(`renewal reminders queued: ${sent}`);
    return sent;
  }
}
