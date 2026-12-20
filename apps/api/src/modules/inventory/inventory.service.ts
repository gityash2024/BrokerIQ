import { env } from '../../config/env';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { generateCsv } from '../../common/csv';
import { Prisma, PropertyType } from '@prisma/client';
import {
  inventoryInputSchema,
  availableInventoryGroups,
  inventoryFilterSchema,
  INVENTORY_BULK_LIMIT,
  type InventoryBulkAction,
  type InventoryBulkApplyInput,
  type InventoryBulkPreview,
  type InventoryBulkPreviewInput,
  inventoryUnitBatchRows,
  inventoryUnitBatchSchema,
  type InventoryUnitAppend,
  inventoryUnitConfigurationFields,
  type InventoryUnitBatch,
  ownerEditablePropertySchema,
  type OwnerCreatePropertyInput,
  type InventoryInput,
  type SurveyPhotoInput,
  type SurveyPhoneInput,
  type SurveyUnitsInput,
  type SurveyCallInput,
  type SurveyPropertyLookup,
  type SurveyPropertyMatchSummary,
  type SurveyReopenInput,
  type BrokerRequirementInput,
  ledgerMatch,
  areaSqft,
  normalizeIndianPhone,
  normalizePropertyCode,
  propertyDetailsSchema,
  mergePropertyDetails,
  TENANT_TYPES,
  PROPERTY_FIELDS,
  canEditPropertyGrade,
  normalizePropertyGrade,
  propertyGradeAliases,
  hasAssignedInventoryEditGrant,
  propertyRequirementMatch,
  type PropertySharingContext,
  hasDelegatedAccess,
  INVENTORY_SORTS,
  type InventoryPublishInput,
  PROPERTY_TYPE_CATEGORY,
  RENTABLE_TYPES,
  publicationDecision,
  slugify,
  inventoryDate,
  inventoryDateSchema,
  inventoryMonthLabel,
  inventoryRoomFolder,
  canonicalInventorySector,
  surveySectors,
  NAMED_INVENTORY_TYPES,
  missingInventoryFolderFields,
  readableValue,
  shareablePropertyPhotoUrls,
  type InventoryFolder,
  type InventoryFolders,
} from '@brokeriq/shared';
import { InventoryAccessService, activeInventoryEditGrant, sectorInventoryScope, inventoryDetailScope } from './inventory-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { ModulesService } from '../../core/features/modules.service';
import type { RequestUser } from '../../common/decorators';
import { SettingsService } from '../../core/settings/settings.service';
import { EventsService } from '../../core/events/events.service';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { PropertyPhotoService } from '../../core/media/property-photo.service';
import type { InventoryFilterQuery } from './inventory.dto';

import { pendingSurvey, surveyQueue } from './survey-scope';
const surveyCandidate = {
  id: true,
  organizationId: true,
  propertyCode: true,
  revision: true,
  floor: true,
  unitLabel: true,
  houseNo: true,
  sector: true,
  createdById: true,
  assignedToId: true,
  sourceType: true,
  status: true,
  surveyReopenedAt: true,
  publishedListing: { select: { status: true, deletedAt: true } },
} as const;
type SurveyCandidate = Prisma.InventoryItemGetPayload<{ select: typeof surveyCandidate }>;
const inSurveyQueue = (item: SurveyCandidate) => !!item.surveyReopenedAt || (item.sourceType === 'SURVEY' && item.status === 'DRAFT');
const hasOpenListing = (item: Pick<SurveyCandidate, 'publishedListing'>) =>
  !!item.publishedListing && !item.publishedListing.deletedAt && ['ACTIVE', 'PENDING_REVIEW'].includes(item.publishedListing.status);
const bulkListing = { publishedListing: { select: { status: true, deletedAt: true } } } as const;
type BulkProperty = Prisma.InventoryItemGetPayload<{ include: typeof bulkListing }>;

const folderDefinition = { id: true, kind: true, label: true } as const;
const sectorAliases = Symbol('inventorySectorAliases');
type ResolvedSectorFilters = InventoryFilterQuery & { [sectorAliases]?: Map<string, string[]> };

function canonicalFolderDefinitions<T extends { kind: string; label: string }>(definitions: T[]): T[] {
  const sectors = new Set<string>();
  return definitions.flatMap((folder) => {
    if (folder.kind !== 'SECTOR') return [folder];
    const label = canonicalInventorySector(folder.label);
    const key = label.toLocaleLowerCase('en-IN');
    if (sectors.has(key)) return [];
    sectors.add(key);
    return [{ ...folder, label }];
  });
}

function sectorSelection(label: string, aliases: readonly string[] = []): Prisma.InventoryItemWhereInput {
  if (label === '__unset__') return { sector: null };
  const normalized = canonicalInventorySector(label);
  const number = /^Sector (.+)$/.exec(normalized)?.[1];
  return number
    ? {
        sector: {
          in: [...new Set([label, normalized, number, 'Sec ' + number, 'Sec-' + number, 'Sec.' + number, 'Sec. ' + number, 'Sector-' + number, ...aliases])],
          mode: 'insensitive',
        },
      }
    : { sector: { in: [...new Set([label, ...aliases])], mode: 'insensitive' } };
}

const include = {
  organization: { select: { id: true, name: true, slug: true } },
  contacts: true,
  publishedListing: {
    select: { id: true, slug: true, title: true, status: true, purpose: true, reviewRequiredRole: true, rejectionReason: true, updatedAt: true },
  },
  sourceEntry: { select: { id: true, rawText: true, pageNo: true, bbox: true, batch: { select: { id: true, sourceType: true, fileName: true } } } },
  assignedTo: { select: { id: true, name: true, phone: true, email: true, role: true, avatarUrl: true } },
  createdBy: { select: { id: true, name: true } },
} as const;
// The inventory workspace only needs compact card data. Full OCR source text and
// source batch details are loaded by the detail screen after a property is opened.
const listInclude = {
  organization: { select: { id: true, name: true, slug: true } },
  contacts: { select: { id: true, name: true, phone: true, role: true, note: true } },
  publishedListing: {
    select: { id: true, slug: true, title: true, status: true, purpose: true, reviewRequiredRole: true, rejectionReason: true, updatedAt: true },
  },
  sourceEntry: { select: { id: true } },
  assignedTo: { select: { id: true, name: true, phone: true, email: true, role: true, avatarUrl: true } },
  createdBy: { select: { id: true, name: true } },
} as const;
export function ledgerJson<T extends Record<string, any>>(item: T) {
  const result: Record<string, any> = { ...item };
  if (result.agentCoverPhotoUrl && !result.photoUrls?.includes(result.agentCoverPhotoUrl)) result.agentCoverPhotoUrl = null;
  for (const key of ['monthlyRent', 'totalSalePrice', 'ratePerArea', 'area', 'minBudget', 'maxBudget', 'minArea', 'maxArea', 'price', 'ratePerSqft'])
    if (result[key] != null) result[key] = Number(result[key]);
  return result;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly modules: ModulesService,
    private readonly settings: SettingsService,
    private readonly events: EventsService,
    private readonly notifications: NotificationsService,
    private readonly access: InventoryAccessService,
    private readonly propertyPhotos: PropertyPhotoService,
  ) {}
  orgId(user: RequestUser, requested?: string, required = true) {
    const id = user.role === 'SUPER_ADMIN' ? requested : user.orgId;
    if (!id && (required || user.role !== 'SUPER_ADMIN')) throw new ForbiddenException('Organization required');
    return id || undefined;
  }
  private scope(user: RequestUser, requested?: string): Prisma.InventoryItemWhereInput {
    const base: Prisma.InventoryItemWhereInput = { organizationId: this.orgId(user, requested, false), deletedAt: null };
    if (user.role === 'BROKER_AGENT') {
      base.AND = [{ OR: [{ createdById: user.id }, { assignedToId: user.id }] }, inventoryDetailScope(user.id)];
    }
    return base;
  }
  private editScope(user: RequestUser): Prisma.InventoryItemWhereInput {
    const scope: Prisma.InventoryItemWhereInput = { organizationId: this.orgId(user, undefined, false), deletedAt: null };
    if (user.role === 'BROKER_AGENT')
      scope.OR = [
        { createdById: user.id },
        { assignedToId: user.id },
        { detailAccess: { some: activeInventoryEditGrant(user.id) } },
        sectorInventoryScope(user.id, true),
      ];
    return scope;
  }
  /** Read-time grouping preserves legacy source values while folder counts and selected rows agree. */
  private async resolveSectorFilters(q: InventoryFilterQuery, user: RequestUser): Promise<ResolvedSectorFilters> {
    const labels = [
      q.sector,
      q.folderSector,
      ...(q.selectedSectors
        ?.split(',')
        .map((label) => label.trim())
        .filter(Boolean)
        .slice(0, 100) ?? []),
    ].filter((label): label is string => !!label && label !== '__unset__');
    if (!labels.length) return q;
    const aliases = new Map(labels.map((label) => [canonicalInventorySector(label).toLocaleLowerCase('en-IN'), [] as string[]]));
    const rows = await this.prisma.inventoryItem.groupBy({
      by: ['sector'],
      where: { organizationId: this.orgId(user, q.organizationId, false), sector: { not: null } },
    });
    for (const { sector } of rows) {
      if (sector) aliases.get(canonicalInventorySector(sector).toLocaleLowerCase('en-IN'))?.push(sector);
    }
    return { ...q, [sectorAliases]: aliases };
  }
  private filterWhere(q: InventoryFilterQuery, user: RequestUser, today = inventoryDate(), firmSummary = false): Prisma.InventoryItemWhereInput {
    const where: Prisma.InventoryItemWhereInput = {
      organizationId: this.orgId(user, q.organizationId, false),
      deletedAt: null,
    };
    if (q.archived && q.archived !== 'exclude') {
      if (user.role === 'BROKER_AGENT') throw new ForbiddenException('Admin required for archived inventory');
      where.deletedAt = q.archived === 'only' ? { not: null } : undefined;
    }
    if (q.dateFrom && q.dateTo && new Date(q.dateFrom) > new Date(q.dateTo)) throw new BadRequestException('From date must precede through date');
    const and: Prisma.InventoryItemWhereInput[] = [];
    if (q.folderMode === 'SURVEY' && q.surveyShelf) where.surveyNoAnswerAt = q.surveyShelf === 'NO_ANSWER' ? { not: null } : null;
    and.push(q.folderMode === 'SURVEY' ? surveyQueue : { NOT: pendingSurvey });
    if (q.review === 'publication')
      and.push({ publishedListing: { is: { status: 'PENDING_REVIEW', ...(user.role === 'BROKER_ADMIN' ? { reviewRequiredRole: 'BROKER_ADMIN' } : {}) } } });
    if (user.role === 'BROKER_AGENT' && !firmSummary) {
      and.push(q.onlyMine === 'true' ? { OR: [{ createdById: user.id }, { assignedToId: user.id }] } : this.access.readScope(user));
    } else {
      if (q.onlyMine === 'true') {
        and.push({ OR: [{ createdById: user.id }, { assignedToId: user.id }] });
      }
      if (q.assignedToId) {
        and.push({ assignedToId: q.assignedToId });
      }
    }
    const aliases = (label: string) => (q as ResolvedSectorFilters)[sectorAliases]?.get(canonicalInventorySector(label).toLocaleLowerCase('en-IN'));
    if (q.sector) and.push(sectorSelection(q.sector, aliases(q.sector)));
    if (q.folderSector) and.push(sectorSelection(q.folderSector, aliases(q.folderSector)));
    if (q.customFolderId) and.push({ customFolderId: q.customFolderId });
    if (q.houseNo) {
      where.houseNo = { contains: q.houseNo, mode: 'insensitive' };
      if (user.role === 'BROKER_AGENT') and.push(inventoryDetailScope(user.id));
    }
    for (const key of ['bhk', 'status', 'purpose', 'propertyType', 'category', 'furnishing', 'roomKind', 'availability', 'sourceType'] as const)
      if (q[key] != null) (where as any)[key] = q[key];
    const propertyCode = normalizePropertyCode(q.search);
    if (propertyCode) where.propertyCode = propertyCode;
    else if (q.search) {
      const search = {
        OR: [
          ...['houseNo', 'sector', 'ownerName', 'ownerPhone', 'notes', 'address', 'unitLabel'].map((key) => ({
            [key]: { contains: q.search, mode: 'insensitive' as const },
          })),
          { contacts: { some: { phone: { contains: q.search } } } },
        ],
      };
      and.push(
        user.role === 'BROKER_AGENT'
          ? {
              OR: [
                {
                  AND: [inventoryDetailScope(user.id), search],
                },
                // Locked records can be searched by their public configuration, never private addresses or contact numbers.
                { OR: ['propertyType', 'furnishing'].map((key) => ({ [key]: { contains: q.search, mode: 'insensitive' } })) },
                { sector: { equals: q.search, mode: 'insensitive' } },
              ],
            }
          : search,
      );
    }
    const csv = (value: string) =>
      value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
        .slice(0, 100);
    if (q.selectedSectors) and.push({ OR: csv(q.selectedSectors).map((label) => sectorSelection(label, aliases(label))) });
    for (const [key, field] of [
      ['purposes', 'purpose'],
      ['categories', 'category'],
      ['furnishings', 'furnishing'],
      ['floors', 'floor'],
    ] as const)
      if (q[key]) and.push({ [field]: { in: csv(q[key]!) } });
    if (q.configurations)
      and.push({
        OR: csv(q.configurations).map((value) => (value === 'RK' || value === 'STUDIO' ? { roomKind: value } : { roomKind: 'BHK', bhk: Number(value) || -1 })),
      });
    if (q.localities) and.push({ sector: { in: csv(q.localities), mode: 'insensitive' } });
    if (q.propertyTypes) and.push({ propertyType: { in: csv(q.propertyTypes) } });
    if (q.roomKinds) and.push({ roomKind: { in: csv(q.roomKinds) } });
    if (q.floor) where.floor = { equals: q.floor, mode: 'insensitive' };
    if (q.verificationStatus) where.verificationStatus = q.verificationStatus;
    if (q.hasPhotos) and.push({ photoUrls: { isEmpty: q.hasPhotos === 'false' } });
    if (q.hasVideos) and.push({ videoUrls: { isEmpty: q.hasVideos === 'false' } });
    if (q.amenities) and.push({ amenities: { hasEvery: csv(q.amenities) } });
    if (q.minRate != null || q.maxRate != null)
      where.ratePerSqft = { ...(q.minRate != null ? { gte: q.minRate } : {}), ...(q.maxRate != null ? { lte: q.maxRate } : {}) };
    if (q.detailFilters) {
      let details: Record<string, unknown>;
      try {
        details = JSON.parse(q.detailFilters);
      } catch {
        throw new BadRequestException('Invalid property filters');
      }
      if (!details || Array.isArray(details) || typeof details !== 'object') throw new BadRequestException('Invalid property filters');
      for (const [key, value] of Object.entries(details)) {
        const field = PROPERTY_FIELDS.find((f) => f.key === key);
        if (!field) throw new BadRequestException(`Unknown property filter: ${key}`);
        if (value == null || value === '') continue;
        if (key === 'tenantType' || key === 'tenantTypes') {
          const values = Array.isArray(value) ? value : [value];
          if (values.length > TENANT_TYPES.length || values.some((entry) => !TENANT_TYPES.includes(entry as any)))
            throw new BadRequestException('Invalid tenant filter choice');
          and.push({
            OR: values.flatMap((entry) => [
              { details: { path: ['tenantTypes'], array_contains: [entry] as Prisma.InputJsonValue } },
              { details: { path: ['tenantType'], equals: entry as Prisma.InputJsonValue } },
            ]),
          });
        } else if (key === 'propertyGrade') {
          const values = Array.isArray(value) ? value : [value];
          if (values.length > 5 || values.some((entry) => !normalizePropertyGrade(entry))) throw new BadRequestException('Invalid property grade filter');
          and.push({ OR: values.flatMap(propertyGradeAliases).map((grade) => ({ details: { path: ['propertyGrade'], equals: grade } })) });
        } else if (field.kind === 'number') {
          const range = value as { min?: number; max?: number };
          if (!range || typeof range !== 'object' || Object.keys(range).some((k) => !['min', 'max'].includes(k)))
            throw new BadRequestException('Invalid numeric range');
          for (const [bound, amount] of Object.entries(range)) {
            if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < (field.min ?? 0) || amount > (field.max ?? 1e13))
              throw new BadRequestException('Invalid numeric filter');
            and.push({ details: bound === 'min' ? { path: [key], gte: amount } : { path: [key], lte: amount } });
          }
        } else if (field.kind === 'text') {
          if (user.role === 'BROKER_AGENT' && !['possessionDate', 'availableFrom'].includes(key)) and.push(inventoryDetailScope(user.id));
          if (typeof value !== 'string' || value.length > 200) throw new BadRequestException('Invalid text filter');
          and.push({ details: { path: [key], string_contains: value, mode: 'insensitive' } });
        } else {
          const values = Array.isArray(value) ? value : [value];
          if (values.length > 100) throw new BadRequestException('Too many filter choices');
          for (const v of values) if (!propertyDetailsSchema.safeParse({ [key]: v }).success) throw new BadRequestException('Invalid property filter choice');
          and.push({ OR: values.map((v) => ({ details: { path: [key], equals: v as Prisma.InputJsonValue } })) });
        }
      }
    }
    if (q.minBudget != null || q.maxBudget != null) {
      const range = { ...(q.minBudget != null ? { gte: q.minBudget } : {}), ...(q.maxBudget != null ? { lte: q.maxBudget } : {}) };
      and.push({
        OR: [
          { purpose: 'RENT', monthlyRent: range },
          { purpose: 'SALE', totalSalePrice: range },
        ],
      });
    }
    if (q.minArea != null || q.maxArea != null) {
      if (!q.areaUnit) throw new BadRequestException('Area unit required');
      const units = ['SQ_FT', 'SQ_YD', 'SQ_M', 'ACRE', 'HECTARE'];
      and.push({
        OR: units.map((unit) => ({
          areaUnit: unit,
          area: {
            ...(q.minArea != null ? { gte: areaSqft(q.minArea, q.areaUnit!)! / areaSqft(1, unit)! } : {}),
            ...(q.maxArea != null ? { lte: areaSqft(q.maxArea, q.areaUnit!)! / areaSqft(1, unit)! } : {}),
          },
        })),
      });
    } else if (q.areaUnit) where.areaUnit = q.areaUnit;
    // Use the same completeness fields as the editor so folder counts and paginated records agree.
    const complete: Prisma.InventoryItemWhereInput = {
      sector: { not: '' },
      category: { not: '' },
      propertyType: { not: '' },
      area: { gt: 0 },
      areaUnit: { not: '' },
      AND: [
        { OR: [{ address: { not: '' } }, { houseNo: { not: '' } }] },
        { OR: [{ category: { not: 'RESIDENTIAL' } }, { roomKind: { in: ['RK', 'STUDIO'] } }, { roomKind: 'BHK', bhk: { gt: 0 } }] },
        { OR: [{ category: { notIn: ['RESIDENTIAL', 'COMMERCIAL'] } }, { furnishing: { not: '' } }] },
        { OR: [{ propertyType: { not: 'BUILDER_FLOOR' } }, { floor: { not: '' } }, { unitLabel: { not: '' } }] },
        {
          OR: [
            { purpose: 'RENT', OR: [{ monthlyRent: { gt: 0 } }, { monthlyRent: null, rent: { gt: 0 } }] },
            { purpose: 'SALE', totalSalePrice: { gt: 0 } },
          ],
        },
      ],
    };
    const placed: Prisma.InventoryItemWhereInput = {
      directoryMonth: { not: null },
      status: 'ACTIVE',
      availability: 'AVAILABLE',
      verificationStatus: 'VERIFIED',
    };
    const rented: Prisma.InventoryItemWhereInput = { OR: [{ availability: 'RENTED' }, { status: 'RENTED' }] };
    if (q.folderMode === 'AVAILABLE') {
      and.push(placed, complete);
      if (q.availableView === 'TRANSACTION_SECTOR' && q.availableGroup) {
        and.push(q.availableGroup === 'COMMERCIAL' ? { category: 'COMMERCIAL' } : { purpose: q.availableGroup, category: { not: 'COMMERCIAL' } });
      }
      if (q.currentInventory) {
        and.push({ directoryMonth: { lte: today.slice(0, 7) } });
      } else if (q.folderMonth) and.push({ directoryMonth: q.folderMonth });
      else if (q.folderYear) and.push({ directoryMonth: { startsWith: q.folderYear + '-' } });
      if (q.folderRoom && !q.folderRoom.startsWith('TYPE:'))
        and.push({ OR: [{ propertyType: null }, { propertyType: { notIn: ['PENTHOUSE', 'BUILDER_FLOOR', 'INDEPENDENT_HOUSE'] } }] });
      if (q.folderRoom === 'RK' || q.folderRoom === 'STUDIO') and.push({ roomKind: q.folderRoom });
      else if (q.folderRoom?.startsWith('BHK:')) and.push({ bhk: Number(q.folderRoom.slice(4)), OR: [{ roomKind: 'BHK' }, { roomKind: null }] });
      else if (q.folderRoom?.startsWith('TYPE:') && NAMED_INVENTORY_TYPES.some((type) => q.folderRoom === `TYPE:${type}`)) {
        and.push({ propertyType: q.folderRoom.slice(5) });
      } else if (q.folderRoom) {
        and.push({
          OR: [{ bhk: null, OR: [{ roomKind: null }, { roomKind: { notIn: ['RK', 'STUDIO'] } }] }, { roomKind: { notIn: ['BHK', 'RK', 'STUDIO'] } }],
        });
        and.push({ propertyType: q.folderRoom.startsWith('TYPE:') ? q.folderRoom.slice(5) : null });
      }
      if (q.folderFurnishing) and.push({ furnishing: q.folderFurnishing === 'OTHER' ? null : q.folderFurnishing });
    } else if (q.folderMode === 'RENTED') {
      and.push(rented, {
        OR: [
          { AND: [complete, { verificationStatus: 'VERIFIED' }] },
          { availability: 'RENTED', houseNo: { not: '' }, sector: { not: '' }, sourceEntry: { is: { reviewState: 'APPROVED' } } },
          { sourceType: 'SURVEY', availability: 'RENTED', houseNo: { not: '' }, sector: { not: '' } },
        ],
      });
    } else if (q.folderMode === 'REVIEW') {
      and.push({
        OR: [{ directoryMonth: null }, { availability: { not: 'AVAILABLE' } }, { status: { not: 'ACTIVE' } }, { verificationStatus: { not: 'VERIFIED' } }],
      });
      and.push({ NOT: rented });
    }
    if (q.dateFrom || q.dateTo) {
      const date = { ...(q.dateFrom ? { gte: new Date(q.dateFrom) } : {}), ...(q.dateTo ? { lte: new Date(q.dateTo) } : {}) };
      if (q.folderMode === 'SURVEY') and.push({ OR: [{ surveyReopenedAt: date }, { surveyReopenedAt: null, date }] });
      else where.date = date;
    }
    if (and.length) where.AND = and;
    return where;
  }
  /** Dedicated aggregate projection. Assignment/detail grants do not restrict firm stock counts. */
  async firmAvailableOverview(
    user: RequestUser,
    filters: Pick<InventoryFilterQuery, 'minBudget' | 'maxBudget' | 'propertyType' | 'furnishing' | 'floor' | 'minArea' | 'maxArea' | 'areaUnit'> = {},
  ) {
    if (!user.orgId || !['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(user.role)) throw new ForbiddenException('Firm team membership required');
    const groups = await this.prisma.inventoryItem.groupBy({
      by: ['sector', 'purpose', 'category', 'bhk', 'roomKind', 'monthlyRent'],
      where: this.filterWhere(
        {
          minBudget: filters.minBudget,
          maxBudget: filters.maxBudget,
          propertyType: filters.propertyType,
          furnishing: filters.furnishing,
          floor: filters.floor,
          minArea: filters.minArea,
          maxArea: filters.maxArea,
          areaUnit: filters.areaUnit,
          folderMode: 'AVAILABLE',
        } as InventoryFilterQuery,
        user,
        inventoryDate(),
        true,
      ),
      _count: { _all: true },
      _min: { monthlyRent: true, rent: true, totalSalePrice: true },
      _max: { monthlyRent: true, rent: true, totalSalePrice: true },
    });
    const locations = await this.prisma.locality.findMany({
      where: { isActive: true, city: { in: ['Gurgaon', 'Gurugram'], mode: 'insensitive' } },
      select: { name: true, latitude: true, longitude: true },
    });
    const knownLocalities = new Set(locations.map((p) => canonicalInventorySector(p.name).toLowerCase()));
    const overviewSector = (value: string) => {
      const label = canonicalInventorySector(value);
      return /^Sector \d{1,3}[A-Z]?$/i.test(label) || knownLocalities.has(label.toLowerCase()) ? label : 'Other locality (not mapped)';
    };
    return {
      generatedAt: new Date().toISOString(),
      cells: groups
        .filter((g) => g.sector && (g.purpose === 'RENT' || g.purpose === 'SALE'))
        .map((g) => ({
          sector: overviewSector(g.sector!),
          purpose: g.purpose,
          category: g.category ?? '',
          bhk: g.bhk,
          roomKind: g.roomKind,
          count: g._count._all,
          minPrice:
            g.purpose === 'SALE'
              ? g._min.totalSalePrice == null
                ? null
                : Number(g._min.totalSalePrice)
              : g._min.monthlyRent != null
                ? Number(g._min.monthlyRent)
                : g._min.rent == null
                  ? null
                  : Number(g._min.rent),
          maxPrice:
            g.purpose === 'SALE'
              ? g._max.totalSalePrice == null
                ? null
                : Number(g._max.totalSalePrice)
              : g._max.monthlyRent != null
                ? Number(g._max.monthlyRent)
                : g._max.rent == null
                  ? null
                  : Number(g._max.rent),
        })),
      locations: locations.map((p) => ({ sector: canonicalInventorySector(p.name), latitude: p.latitude, longitude: p.longitude })),
    };
  }
  async getFolders(q: InventoryFilterQuery, user: RequestUser): Promise<InventoryFolders> {
    q = await this.resolveSectorFilters(q, user);
    const today = inventoryDate();
    const current = today.slice(0, 7);
    if (q.folderMode === 'AVAILABLE' && q.availableView === 'TRANSACTION_SECTOR') {
      const folders: InventoryFolder[] = [];
      if (!q.availableGroup) {
        folders.push(
          ...(await Promise.all(
            availableInventoryGroups.map(async (group) => {
              const where = this.filterWhere(
                { ...q, availableGroup: group, folderSector: undefined, folderMonth: undefined, folderRoom: undefined, folderFurnishing: undefined },
                user,
                today,
              );
              return { key: group, label: readableValue(group), count: await this.prisma.inventoryItem.count({ where }) };
            }),
          )),
        );
      } else if (!q.folderSector) {
        const rows = await this.prisma.inventoryItem.groupBy({ by: ['sector'], where: this.filterWhere(q, user, today), _count: { _all: true } });
        const sectors = new Map<string, number>();
        for (const row of rows) {
          const key = row.sector ? canonicalInventorySector(row.sector) : '__unset__';
          sectors.set(key, (sectors.get(key) ?? 0) + row._count._all);
        }
        folders.push(
          ...[...sectors]
            .map(([key, count]) => ({ key, label: key === '__unset__' ? 'Sector not recorded' : key, count }))
            .sort((a, b) => a.label.localeCompare(b.label, 'en-IN', { numeric: true })),
        );
      } else if (!q.folderFurnishing) {
        const rows = await this.prisma.inventoryItem.groupBy({
          by: ['furnishing'],
          where: this.filterWhere(q, user, today),
          _count: { _all: true },
          orderBy: { furnishing: 'asc' },
        });
        folders.push(
          ...rows.map(({ furnishing, _count }) => ({
            key: furnishing || 'OTHER',
            label: furnishing ? readableValue(furnishing) : 'Furnishing not recorded',
            count: _count._all,
          })),
        );
      }
      return {
        folders: q.hideEmptyFolders === 'true' ? folders.filter(({ count }) => count > 0) : folders,
        years: [current.slice(0, 4)],
        photoCounts: await this.countAvailablePhotos(q, user, this.filterWhere(q, user, today)),
      };
    }
    const query = this.filterWhere(q, user, today);
    const root = this.filterWhere(
      { ...q, folderMode: 'AVAILABLE', folderYear: undefined, folderMonth: undefined, folderRoom: undefined, folderFurnishing: undefined },
      user,
      today,
    );
    const surveyCounts =
      q.folderMode === 'SURVEY'
        ? await Promise.all(
            (['PENDING', 'NO_ANSWER'] as const).map((surveyShelf) =>
              this.prisma.inventoryItem.count({ where: this.filterWhere({ ...q, surveyShelf }, user, today) }),
            ),
          )
        : null;
    const orgId = this.orgId(user, q.organizationId, false);
    const rootView = !q.folderMonth && !q.folderSector && !q.customFolderId;
    const [months, photoCounts, rawDefinitions] = await Promise.all([
      this.prisma.inventoryItem.groupBy({ by: ['directoryMonth'], where: root, _count: { _all: true } }),
      this.countAvailablePhotos(q, user, query),
      orgId && rootView
        ? this.prisma.inventoryFolderDefinition.findMany({ where: { organizationId: orgId }, select: folderDefinition, orderBy: { label: 'asc' } })
        : [],
    ]);
    const definitions = canonicalFolderDefinitions(rawDefinitions);
    const years = [...new Set([current.slice(0, 4), ...months.flatMap((row) => row.directoryMonth?.slice(0, 4) ?? [])])].sort().reverse();
    const folders: InventoryFolder[] = [];
    if ((q.folderMode === 'RENTED' || q.folderMode === 'SURVEY') && !q.folderSector) {
      const rows = await this.prisma.inventoryItem.groupBy({ by: ['sector'], where: query, _count: { _all: true }, orderBy: { sector: 'asc' } });
      const sectors = new Map<string | null, number>();
      for (const { sector, _count } of rows) {
        const key = sector ? canonicalInventorySector(sector) : null;
        sectors.set(key, (sectors.get(key) ?? 0) + _count._all);
      }
      if (q.folderMode === 'SURVEY') {
        const locations = await this.prisma.locality.findMany({ where: { isActive: true }, select: { name: true } });
        for (const name of surveySectors(locations.map((item) => item.name))) if (!sectors.has(name)) sectors.set(name, 0);
      }
      if (q.folderMode === 'SURVEY')
        for (const definition of definitions.filter(({ kind }) => kind === 'SECTOR')) {
          if (!sectors.has(definition.label)) sectors.set(definition.label, 0);
        }
      folders.push(
        ...[...sectors]
          .map(([sector, count]) => ({ key: sector || '__unset__', label: sector || 'Sector not recorded', count }))
          .sort((a, b) => a.label.localeCompare(b.label, 'en-IN', { numeric: true })),
      );
    }
    if (q.folderMode === 'AVAILABLE' && !q.folderMonth && q.currentInventory) {
      folders.push({ key: current, label: inventoryMonthLabel(current), count: months.reduce((total, row) => total + row._count._all, 0) });
    } else if (q.folderMode === 'AVAILABLE' && !q.folderMonth) {
      const year = q.folderYear ?? current.slice(0, 4);
      const metadata = new Map(months.map((row) => [row.directoryMonth, row._count._all]));
      for (let month = 1; month <= 12; month += 1) {
        const key = `${year}-${String(month).padStart(2, '0')}`;
        const label = inventoryMonthLabel(key);
        folders.push({ key, label, count: metadata.get(key) ?? 0 });
      }
    } else if (q.folderMode === 'AVAILABLE' && !q.folderRoom) {
      const rows = await this.prisma.inventoryItem.groupBy({ by: ['bhk', 'roomKind', 'propertyType'], where: query, _count: { _all: true } });
      const counts = new Map<string, number>();
      for (const row of rows) {
        const key = inventoryRoomFolder(row);
        counts.set(key, (counts.get(key) ?? 0) + row._count._all);
      }
      for (const [key, count] of [...counts].sort(([a], [b]) => a.localeCompare(b, 'en-IN', { numeric: true }))) {
        const label = key.startsWith('BHK:')
          ? `${key.slice(4)} BHK`
          : key === 'TYPE:BUILDER_FLOOR'
            ? 'Independent floor'
            : key === 'TYPE:APARTMENT'
              ? 'Flat / apartment'
              : key.startsWith('TYPE:')
                ? readableValue(key.slice(5))
                : key === 'OTHER'
                  ? 'Type not recorded'
                  : key === 'RK'
                    ? 'RK'
                    : 'Studio';
        folders.push({ key, label, count });
      }
    } else if (q.folderMode === 'AVAILABLE' && !q.folderFurnishing) {
      const rows = await this.prisma.inventoryItem.groupBy({ by: ['furnishing'], where: query, _count: { _all: true }, orderBy: { furnishing: 'asc' } });
      folders.push(
        ...rows.map(({ furnishing, _count }) => ({
          key: furnishing || 'OTHER',
          label: furnishing ? readableValue(furnishing) : 'Furnishing not recorded',
          count: _count._all,
        })),
      );
    }
    const extraFolders: InventoryFolder[] = [];
    if (definitions.length) {
      const custom = definitions.filter(({ kind }) => kind === 'CUSTOM');
      const counts = custom.length
        ? await this.prisma.inventoryItem.groupBy({
            by: ['customFolderId'],
            where: { AND: [query, { customFolderId: { in: custom.map(({ id }) => id) } }] },
            _count: { _all: true },
          })
        : [];
      const byFolder = new Map(counts.map(({ customFolderId, _count }) => [customFolderId, _count._all]));
      for (const folder of custom) extraFolders.push({ key: folder.id, label: folder.label, count: byFolder.get(folder.id) ?? 0, kind: 'CUSTOM' });
      if (q.folderMode === 'AVAILABLE' || q.folderMode === 'RENTED') {
        const sectors = definitions.filter(({ kind, label }) => kind === 'SECTOR' && !folders.some(({ key }) => key === label));
        for (const folder of sectors) {
          const selected = await this.resolveSectorFilters({ ...q, folderSector: folder.label }, user);
          const count = await this.prisma.inventoryItem.count({ where: this.filterWhere(selected, user, today) });
          extraFolders.push({ key: folder.label, label: folder.label, count, kind: 'SECTOR' });
        }
      }
    }
    return {
      folders: q.hideEmptyFolders === 'true' ? folders.filter(({ count }) => count > 0) : folders,
      years,
      ...(extraFolders.length ? { extraFolders: q.hideEmptyFolders === 'true' ? extraFolders.filter(({ count }) => count > 0) : extraFolders } : {}),
      ...(photoCounts && { photoCounts }),
      ...(surveyCounts && { surveyCounts: { pending: surveyCounts[0], noAnswer: surveyCounts[1] } }),
    };
  }

  async folderDefinitions(user: RequestUser) {
    const organizationId = this.orgId(user);
    const definitions = await this.prisma.inventoryFolderDefinition.findMany({
      where: { organizationId },
      orderBy: [{ kind: 'asc' }, { label: 'asc' }],
      select: folderDefinition,
    });
    return canonicalFolderDefinitions(definitions).sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label, 'en-IN', { numeric: true }));
  }

  async createFolder(input: { kind: 'SECTOR' | 'CUSTOM'; label: string }, user: RequestUser) {
    const organizationId = this.orgId(user)!;
    const label = input.kind === 'SECTOR' ? canonicalInventorySector(input.label) : input.label.trim().replace(/\s+/g, ' ');
    if (input.kind === 'SECTOR' && !/^Sector \d/.test(label)) throw new BadRequestException('Enter a sector such as Sector 30');
    const identity = { organizationId, kind: input.kind, key: label.toLocaleLowerCase('en-IN') };
    const folder = await this.prisma.$transaction(async (tx) => {
      if (input.kind === 'SECTOR') {
        const existing = await tx.inventoryFolderDefinition.findMany({ where: { organizationId, kind: 'SECTOR' }, select: folderDefinition });
        const sameSector = existing.find((folder) => canonicalInventorySector(folder.label).toLocaleLowerCase('en-IN') === identity.key);
        if (sameSector) return { ...sameSector, label };
      }
      const created = await tx.inventoryFolderDefinition.createMany({ data: [{ ...identity, label }], skipDuplicates: true });
      const saved = await tx.inventoryFolderDefinition.findUniqueOrThrow({ where: { organizationId_kind_key: identity }, select: folderDefinition });
      if (created.count)
        await tx.auditLog.create({
          data: { actorId: user.id, organizationId, action: 'inventory.folder.create', entity: 'InventoryFolderDefinition', entityId: saved.id },
        });
      return saved;
    });
    return folder;
  }

  private async validateCustomFolder(db: Prisma.TransactionClient, organizationId: string, id?: string | null) {
    if (id && !(await db.inventoryFolderDefinition.findFirst({ where: { id, organizationId, kind: 'CUSTOM' }, select: { id: true } }))) {
      throw new BadRequestException('Select a folder from this firm');
    }
  }
  private async countAvailablePhotos(q: InventoryFilterQuery, user: RequestUser, where: Prisma.InventoryItemWhereInput) {
    if (q.folderMode !== 'AVAILABLE' || user.role === 'BROKER_AGENT') return;
    const [withPhotos, withoutPhotos] = await this.prisma.$transaction(
      [
        this.prisma.inventoryItem.count({ where: { AND: [where, { photoUrls: { isEmpty: false } }] } }),
        this.prisma.inventoryItem.count({ where: { AND: [where, { photoUrls: { isEmpty: true } }] } }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return { withPhotos, withoutPhotos };
  }
  private orderBy(q: InventoryFilterQuery): Prisma.InventoryItemOrderByWithRelationInput[] {
    if (q.sort && !INVENTORY_SORTS.some((s) => s.value === q.sort)) throw new BadRequestException('Invalid sort');
    const [sortField, sortDirection] = q.sort?.split(':') ?? [];
    const order = sortField ?? (q.sortBy === 'rent' ? 'monthlyRent' : q.sortBy);
    return [
      ...(q.folderMode === 'SURVEY' ? [{ surveyNoAnswerAt: { sort: 'asc', nulls: 'first' } } as const] : []),
      {
        [order]: ['price', 'ratePerSqft', 'monthlyRent', 'totalSalePrice'].includes(order)
          ? { sort: sortDirection ?? q.sortOrder, nulls: 'last' }
          : (sortDirection ?? q.sortOrder),
      },
      { id: 'asc' },
    ];
  }
  async findAll(q: InventoryFilterQuery, user: RequestUser) {
    q = await this.resolveSectorFilters(q, user);
    const where = this.filterWhere(q, user);
    const [items, total, photoCounts] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where,
        include: listInclude,
        orderBy: this.orderBy(q),
        take: q.pageSize,
        skip: (q.page - 1) * q.pageSize,
      }),
      this.prisma.inventoryItem.count({ where }),
      this.countAvailablePhotos(q, user, where),
    ]);

    // Fast lead matching calculation for items
    let requirements: { lead: { organizationId: string }; purpose: string | null; bedrooms: number[]; minBudget: number | null; maxBudget: number | null }[] =
      [];
    const organizationIds = [...new Set(items.map((item) => item.organizationId))];
    if (organizationIds.length > 0) {
      try {
        requirements = await this.prisma.leadRequirement.findMany({
          where: {
            lead: {
              organizationId: { in: organizationIds },
              ...(user.role === 'BROKER_AGENT' ? { assignedToId: user.id } : {}),
              stage: { in: ['NEW', 'CONTACTED', 'FOLLOW_UP', 'INTERESTED', 'PHOTOS_SHARED', 'SITE_VISIT', 'SHORTLISTED', 'NEGOTIATION'] },
              deletedAt: null,
            },
          },
          select: {
            lead: { select: { organizationId: true } },
            purpose: true,
            bedrooms: true,
            minBudget: true,
            maxBudget: true,
          },
        });
      } catch {
        requirements = [];
      }
    }

    const itemsWithMatches = items.map((r) => {
      const item = ledgerJson(r);
      if (requirements.length > 0 && q.folderMode !== 'SURVEY') {
        const itemPrice = item.purpose === 'RENT' ? (item.monthlyRent ?? item.rent) : item.totalSalePrice;
        let matchCount = 0;
        for (const req of requirements) {
          if (req.lead.organizationId !== r.organizationId) continue;
          if (req.purpose && item.purpose && req.purpose !== item.purpose) continue;
          if (req.bedrooms && req.bedrooms.length > 0 && item.bhk && !req.bedrooms.includes(item.bhk)) continue;
          if (itemPrice != null) {
            if (req.minBudget != null && itemPrice < req.minBudget) continue;
            if (req.maxBudget != null && itemPrice > req.maxBudget) continue;
          }
          matchCount++;
        }
        item.matchingLeadsCount = matchCount;
      } else {
        item.matchingLeadsCount = 0;
      }
      return item;
    });

    return {
      items: (await this.access.present(itemsWithMatches, user)).map((item) => this.propertyPhotos.inventory(item)),
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages: Math.ceil(total / q.pageSize),
      ...(photoCounts && { photoCounts }),
    };
  }
  /** All filtered rows in one consistent snapshot; never silently export only the UI page. */
  async exportCsv(q: InventoryFilterQuery, user: RequestUser, ids?: string[]) {
    q = await this.resolveSectorFilters(q, user);
    const where = this.filterWhere(q, user);
    if (ids) where.AND = [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []), { id: { in: ids } }];
    const rows = await this.prisma.$transaction(
      async (tx) => {
        const total = await tx.inventoryItem.count({ where });
        if (total > 50000) throw new BadRequestException('Export exceeds 50,000 records. Narrow the firm/date filters; no partial file was generated.');
        return tx.inventoryItem.findMany({
          where,
          orderBy: this.orderBy(q),
          select: {
            id: true,
            propertyCode: true,
            organization: { select: { name: true } },
            sector: true,
            houseNo: true,
            unitLabel: true,
            floor: true,
            purpose: true,
            propertyType: true,
            bhk: true,
            monthlyRent: true,
            totalSalePrice: true,
            area: true,
            areaUnit: true,
            availability: true,
            status: true,
            verificationStatus: true,
            date: true,
            deletedAt: true,
            sourceType: true,
            pageNo: true,
            assignedTo: { select: { name: true } },
            ownerName: true,
            ownerPhone: true,
            contacts: { select: { name: true, phone: true, role: true } },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 },
    );
    await this.audit.log(user, 'inventory.export', 'InventoryItem', undefined, {
      count: rows.length,
      organizationId: q.organizationId ?? user.orgId ?? null,
      selected: !!ids,
    });
    return generateCsv(
      [
        'ID',
        'Property ID',
        'Firm',
        'Sector',
        'House',
        'Unit',
        'Floor',
        'Transaction',
        'Property type',
        'BHK',
        'Monthly rent INR',
        'Sale price INR',
        'Area',
        'Area unit',
        'Availability',
        'Status',
        'Verification',
        'Date',
        'Source',
        'Page',
        'Assignee',
        'Owner',
        'Owner phone',
        'Contacts',
        'Archived at',
      ],
      (await this.access.present(rows, user)).map((r) => [
        r.id,
        r.propertyCode,
        r.organization.name,
        r.sector,
        r.houseNo,
        r.unitLabel,
        r.floor,
        r.purpose,
        r.propertyType,
        r.bhk,
        r.monthlyRent?.toString(),
        r.totalSalePrice?.toString(),
        r.area?.toString(),
        r.areaUnit,
        r.availability,
        r.status,
        r.verificationStatus,
        r.date?.toISOString(),
        r.sourceType,
        r.pageNo,
        r.assignedTo?.name,
        r.ownerName,
        r.ownerPhone,
        r.contacts
          .map((c: { name?: string | null; phone?: string | null; role?: string | null }) => [c.name, c.phone, c.role].filter(Boolean).join(' · '))
          .join(' | '),
        r.deletedAt?.toISOString(),
      ]),
    );
  }
  async hierarchy(kind: 'organizations' | 'members', q: { search?: string; organizationId?: string; page: number }, user: RequestUser) {
    if (user.role !== 'SUPER_ADMIN') throw new ForbiddenException('Super Admin required');
    const paging = { take: 30, skip: (q.page - 1) * 30, orderBy: [{ name: 'asc' as const }, { id: 'asc' as const }] };
    if (kind === 'organizations') {
      const where = q.search ? { name: { contains: q.search, mode: 'insensitive' as const } } : {};
      const [items, total] = await this.prisma.$transaction([
        this.prisma.organization.findMany({ where, ...paging, select: { id: true, name: true, status: true } }),
        this.prisma.organization.count({ where }),
      ]);
      return { items, total, page: q.page, totalPages: Math.ceil(total / 30) };
    }
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      organizationId: q.organizationId ?? { not: null },
      role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] },
      ...(q.search ? { name: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        ...paging,
        select: { id: true, name: true, role: true, status: true, organization: { select: { id: true, name: true } } },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, page: q.page, totalPages: Math.ceil(total / 30) };
  }
  async get(id: string, user: RequestUser, transaction: Prisma.TransactionClient | PrismaService = this.prisma) {
    const item = await transaction.inventoryItem.findFirst({
      where: { organizationId: this.orgId(user, undefined, false), deletedAt: null, ...this.access.readScope(user), id },
      include,
    });
    if (!item) throw new NotFoundException('Inventory item not found');
    return this.propertyPhotos.inventory((await this.access.present([ledgerJson(item)], user, transaction))[0]);
  }
  async sharingContext(conversationId: string, ids: string[], user: RequestUser): Promise<PropertySharingContext> {
    const actor = user.delegatedActor ? { ...user, role: 'SUB_BROKER_ADMIN' } : user;
    if (
      !hasDelegatedAccess(actor, 'inventory', 'view') ||
      !hasDelegatedAccess(actor, 'inbox', 'view') ||
      (user.role === 'BROKER_AGENT' && user.agentChatEnabled === false)
    )
      throw new ForbiddenException('Inventory and Inbox view permissions are required');
    const orgId = this.orgId(user, undefined, false);
    if (!orgId) throw new ForbiddenException('Firm membership required');
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId: orgId },
      include: { lead: { include: { requirement: true } } },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');
    if (user.role === 'BROKER_AGENT' && (!conversation.lead || conversation.lead.deletedAt || conversation.lead.assignedToId !== user.id))
      throw new ForbiddenException('Conversation is not assigned to you');
    const raw = await this.prisma.inventoryItem.findMany({
      where: { id: { in: ids }, organizationId: orgId, deletedAt: null, ...this.access.readScope(user) },
      include,
    });
    const items = (await this.access.present(raw.map(ledgerJson), user)).map((item) => this.propertyPhotos.inventory(item));
    const visibleIds = items.map((item) => item.id);
    const historyLimit = 1000;
    const [photos, media, localities] = await Promise.all([
      this.prisma.inventoryPhotoGallery.findMany({ where: { inventoryId: { in: visibleIds } }, select: { id: true, inventoryId: true } }),
      this.prisma.inventoryMediaGallery.findMany({ where: { inventoryId: { in: visibleIds } }, select: { id: true, inventoryId: true } }),
      this.prisma.locality.findMany({ where: { id: { in: conversation.lead?.requirement?.localityIds ?? [] } }, select: { name: true } }),
    ]);
    const galleryIds = new Map([...photos, ...media].map((entry) => [entry.id, entry.inventoryId]));
    const codeIds = new Map(items.filter((item) => item.propertyCode).map((item) => [item.propertyCode!.toUpperCase(), item.id]));
    const references: Prisma.MessageWhereInput[] = [...codeIds.keys()].map((code) => ({ body: { contains: 'Property ID: ' + code, mode: 'insensitive' } }));
    references.push(...[...galleryIds.keys()].map((token) => ({ body: { contains: token } })));
    const messages = references.length
      ? await this.prisma.message.findMany({
          where: {
            direction: 'OUTBOUND',
            status: { in: ['SENT', 'DELIVERED', 'READ'] },
            OR: references,
            conversation: { is: { organizationId: orgId, ...(conversation.leadId ? { leadId: conversation.leadId } : { id: conversation.id }) } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: historyLimit + 1,
          select: { id: true, body: true, status: true, createdAt: true, conversation: { select: { channel: true } } },
        })
      : [];
    const last = new Map<string, { lastSharedAt: string; lastSharedMessageId: string; status: 'SENT' | 'DELIVERED' | 'READ'; channel: string }>();
    for (const message of messages.slice(0, historyLimit)) {
      const mentioned = new Set<string>();
      for (const match of (message.body ?? '').matchAll(/Property ID:\s*(BIQ-\d{6,19})\b/gi)) {
        const id = codeIds.get(match[1].toUpperCase());
        if (id) mentioned.add(id);
      }
      for (const value of ((message.body ?? '').match(/https?:\/\/[^\s<>]+/g) ?? []).slice(0, 100)) {
        try {
          const url = new URL(value);
          if (url.origin !== new URL(env().PUBLIC_WEB_URL).origin) continue;
          const token = /^\/photos\/([a-f0-9]{48})$/.exec(url.pathname)?.[1];
          const id = token && galleryIds.get(token);
          if (id) mentioned.add(id);
        } catch {
          /* Message text is untrusted; no URLs are fetched. */
        }
      }
      for (const id of mentioned)
        if (!last.has(id))
          last.set(id, {
            lastSharedAt: message.createdAt.toISOString(),
            lastSharedMessageId: message.id,
            status: message.status as 'SENT' | 'DELIVERED' | 'READ',
            channel: message.conversation.channel,
          });
    }
    const r = conversation.lead && !conversation.lead.deletedAt ? conversation.lead.requirement : null;
    const requirement = r ? { ...r, localityNames: localities.map((row) => row.name) } : null;
    const context = items.map((item) => ({
      id: item.id,
      ...(last.get(item.id) ?? { lastSharedAt: null, lastSharedMessageId: null, status: null, channel: null }),
      match: propertyRequirementMatch(requirement, item),
    }));
    return { items: context, hasRequirement: context.some((item) => item.match.total > 0), historyLimit, historyLimited: messages.length > historyLimit };
  }
  countPendingSurvey(user: RequestUser) {
    return this.prisma.inventoryItem.count({ where: { AND: [this.scope(user), surveyQueue] } });
  }
  async getStats(user: RequestUser, organizationId?: string) {
    const where = { organizationId: this.orgId(user, organizationId, false), deletedAt: null, ...this.access.readScope(user), NOT: pendingSurvey };
    const [total, statuses, availability, reviewed, published] = await Promise.all([
      this.prisma.inventoryItem.count({ where }),
      this.prisma.inventoryItem.groupBy({ by: ['status'], where, _count: { id: true } }),
      this.prisma.inventoryItem.groupBy({ by: ['availability'], where, _count: { id: true } }),
      this.prisma.inventoryItem.count({ where: { ...where, verificationStatus: 'VERIFIED' } }),
      this.prisma.inventoryItem.count({
        where: { ...where, status: 'ACTIVE', availability: 'AVAILABLE', publishedListing: { is: { status: 'ACTIVE', deletedAt: null } } },
      }),
    ]);
    const count = (state: string) => statuses.find((x) => x.status === state)?._count.id ?? 0;
    const avail = (state: string) => availability.find((x) => x.availability === state)?._count.id ?? 0;
    return {
      total,
      draft: count('DRAFT'),
      active: count('ACTIVE'),
      inactive: count('INACTIVE'),
      rented: avail('RENTED'),
      sold: avail('SOLD'),
      available: avail('AVAILABLE'),
      unknown: avail('UNKNOWN'),
      reviewed,
      published,
    };
  }
  async getSectors(user: RequestUser, organizationId?: string, survey = false) {
    const rows = await this.prisma.inventoryItem.groupBy({
      by: ['sector'],
      where: {
        organizationId: this.orgId(user, organizationId, false),
        deletedAt: null,
        ...this.access.readScope(user),
        sector: { not: null },
        AND: [survey ? surveyQueue : { NOT: pendingSurvey }],
      },
      _count: { id: true },
      orderBy: { sector: 'asc' },
    });
    const sectors = new Map<string, number>();
    for (const row of rows) {
      if (!row.sector || (user.role === 'BROKER_AGENT' && /\b(?:house|plot|unit|flat|door)\s+(?:no\.?\s*)?\d/i.test(row.sector))) continue;
      const sector = canonicalInventorySector(row.sector);
      sectors.set(sector, (sectors.get(sector) ?? 0) + row._count.id);
    }
    return [...sectors].map(([sector, count]) => ({ sector, count })).sort((a, b) => a.sector.localeCompare(b.sector, 'en-IN', { numeric: true }));
  }
  private assertGradeEdit(input: InventoryInput, user: RequestUser, previous?: any) {
    // Older clients cannot select the new taxonomy; their browser may echo an empty
    // dropdown while saving unrelated fields. Only a current explicit clear can erase a grade.
    if (input.details?.propertyGrade === null && previous?.details?.propertyGrade != null && !input.gradeClearConfirmed) {
      const { propertyGrade: _grade, ...details } = input.details;
      input.details = details;
      return;
    }
    if (
      input.details &&
      Object.hasOwn(input.details, 'propertyGrade') &&
      normalizePropertyGrade(input.details.propertyGrade) !== normalizePropertyGrade(previous?.details?.propertyGrade) &&
      !canEditPropertyGrade(user)
    )
      throw new ForbiddenException('Only authorized firm administrators can change the property grade');
  }
  private fields(input: InventoryInput, previous?: any, quickSurvey = false) {
    const {
      contacts: _contacts,
      organizationId: _org,
      expectedRevision: _revision,
      details: _details,
      survey: _survey,
      incompleteConfirmed: _incompleteConfirmed,
      gradeClearConfirmed: _gradeClearConfirmed,
      ...data
    } = input;
    const monthly = input.monthlyRent !== undefined ? input.monthlyRent : input.rent;
    const primaryPhone = input.ownerPhone === undefined ? undefined : input.ownerPhone ? normalizeIndianPhone(input.ownerPhone) : null;
    if (input.ownerPhone && !primaryPhone) throw new BadRequestException('Invalid Indian phone number');
    if (data.photoUrls) data.photoUrls = data.photoUrls.map((url) => this.propertyPhotos.source(url, previous?.propertyCode));
    const effective = { ...previous, ...data, ...(monthly !== undefined ? { monthlyRent: monthly, rent: monthly } : {}) };
    const details = input.details ? mergePropertyDetails(previous?.details ?? {}, input.details) : undefined;
    const isSurvey = input.survey || (previous?.sourceType === 'SURVEY' && previous.status === 'DRAFT');
    if (isSurvey) {
      if (!quickSurvey && !input.incompleteConfirmed) {
        if (!effective.houseNo?.trim() || !effective.sector?.trim()) throw new BadRequestException('Survey needs a sector and house number');
      }
      if (!input.directoryMonth && !(input.availability === 'RENTED' && input.status === 'RENTED')) {
        data.status = 'DRAFT';
        data.availability = 'UNKNOWN';
        data.verificationStatus = 'NEEDS_REVIEW';
      }
    }
    // Confirmation relaxes draft completeness only, never a new availability claim.
    if (
      !previous &&
      input.incompleteConfirmed &&
      !isSurvey &&
      !input.directoryMonth &&
      ((input.status !== undefined && input.status !== 'DRAFT') || (input.availability !== undefined && input.availability !== 'UNKNOWN'))
    )
      throw new BadRequestException('Partial properties stay pending until availability is confirmed');
    const markRented = input.availability === 'RENTED' && input.status === 'RENTED';
    if (markRented && !isSurvey) {
      const missing = missingInventoryFolderFields(effective);
      if (missing.length) throw new BadRequestException('Fill these fields to mark the property Rented out: ' + missing.join(', '));
      data.verificationStatus = 'VERIFIED';
    }
    if (input.directoryMonth) {
      const missing = missingInventoryFolderFields(effective);
      if (missing.length) throw new BadRequestException(`Fill these fields to make the property Available: ${missing.join(', ')}`);
      data.status = 'ACTIVE';
      data.availability = 'AVAILABLE';
      data.verificationStatus = 'VERIFIED';
    } else if (
      (previous?.directoryMonth && effective.status === 'ACTIVE' && effective.availability === 'AVAILABLE') ||
      (previous?.verificationStatus === 'VERIFIED' && effective.availability === 'RENTED')
    ) {
      const priorMissing = new Set(missingInventoryFolderFields(previous));
      const removed = missingInventoryFolderFields(effective).filter((field) => !priorMissing.has(field));
      if (removed.length) throw new BadRequestException(`Verified properties need: ${removed.join(', ')}`);
    }
    const availability = data.availability ?? previous?.availability;
    if (input.availableSince !== undefined && availability !== 'AVAILABLE') delete data.availableSince;
    if (
      availability === 'AVAILABLE' &&
      previous?.availability === 'AVAILABLE' &&
      previous?.availableSince &&
      input.availableSince !== undefined &&
      input.availableSince !== previous.availableSince
    ) {
      throw new BadRequestException('Available since is fixed while this property is available.');
    }
    if (data.availability === 'AVAILABLE' && previous?.availability !== 'AVAILABLE' && input.availableSince == null) {
      const today = inventoryDate();
      const folderStart = input.directoryMonth ? `${input.directoryMonth}-01` : today;
      data.availableSince = folderStart > today ? folderStart : today;
    }
    const price = effective.purpose === 'RENT' ? (effective.monthlyRent ?? effective.rent) : effective.purpose === 'SALE' ? effective.totalSalePrice : null;
    const size = effective.area != null && effective.areaUnit ? areaSqft(Number(effective.area), effective.areaUnit) : null;
    const rate =
      effective.ratePerArea != null && effective.rateAreaUnit
        ? Number(effective.ratePerArea) / areaSqft(1, effective.rateAreaUnit)!
        : size && price != null
          ? Number(price) / size
          : null;
    const effectiveAssignedToId = data.assignedToId === '' ? null : data.assignedToId;
    return {
      ...data,
      ...(typeof data.sector === 'string' ? { sector: canonicalInventorySector(data.sector) } : {}),
      ...(data.photoUrls && previous?.agentCoverPhotoUrl && !data.photoUrls.includes(previous.agentCoverPhotoUrl) ? { agentCoverPhotoUrl: null } : {}),
      ...(data.assignedToId !== undefined ? { assignedToId: effectiveAssignedToId } : {}),
      price: price == null ? null : Number(price),
      ratePerSqft: rate,
      ...(details ? { details: details as Prisma.InputJsonValue } : {}),
      ownerPhone: primaryPhone,
      ...(monthly !== undefined ? { monthlyRent: monthly, rent: monthly } : {}),
      ...(input.date ? { date: new Date(input.date) } : {}),
      ...(data.availability ? { availabilityAt: new Date() } : {}),
      ...(previous?.surveyReopenedAt && (input.directoryMonth || markRented) ? { surveyReopenedAt: null, surveyNoAnswerAt: null } : {}),
      ...(!input.directoryMonth &&
      previous?.directoryMonth &&
      (effective.availability !== 'AVAILABLE' || effective.status !== 'ACTIVE' || effective.verificationStatus !== 'VERIFIED')
        ? { directoryMonth: null }
        : {}),
    };
  }
  private contacts(input: InventoryInput) {
    return (
      input.contacts ??
      (input.ownerName || input.ownerPhone
        ? [{ name: input.ownerName ?? null, phone: input.ownerPhone ? normalizeIndianPhone(input.ownerPhone) : null, role: 'OWNER' }]
        : [])
    );
  }
  createSurveyPhoto(input: SurveyPhotoInput, user: RequestUser) {
    return this.createRecord(
      {
        sector: input.sector,
        customFolderId: input.customFolderId,
        photoUrls: [input.photoUrl],
        clientMutationId: input.clientMutationId,
        survey: true,
        purpose: 'RENT',
      },
      user,
      { quickSurvey: true },
    );
  }
  createSurveyPhone(input: SurveyPhoneInput, user: RequestUser) {
    return this.createRecord(
      {
        sector: input.sector,
        customFolderId: input.customFolderId,
        ...('phone' in input ? { ownerPhone: input.phone } : { contacts: input.contacts }),
        directionsUrl: input.directionsUrl,
        clientMutationId: input.clientMutationId,
        survey: true,
        purpose: 'RENT',
      },
      user,
      { quickSurvey: true },
    );
  }
  async createSurveyUnits(
    { clientMutationId, sector, customFolderId, directionsUrl, houseNo, contacts, units, incompleteConfirmed }: SurveyUnitsInput,
    user: RequestUser,
  ) {
    const rows = units.map((unit): InventoryInput => ({
      sector,
      customFolderId,
      directionsUrl,
      houseNo: houseNo?.trim() || undefined,
      contacts,
      incompleteConfirmed,
      survey: true,
      purpose: 'RENT',
      furnishing: unit.furnishing,
      floor: unit.floor || undefined,
      unitLabel: unit.unitLabel || undefined,
      photoUrls: unit.photoUrls,
      ...inventoryUnitConfigurationFields(unit.configuration),
      ...(unit.configuration ? { category: 'RESIDENTIAL' } : {}),
    }));
    return this.createUnitRecords(rows, clientMutationId, user, true);
  }
  createUnits(input: InventoryUnitBatch, user: RequestUser) {
    return this.createUnitRecords(inventoryUnitBatchRows(input.property, input.units), input.clientMutationId, user, false);
  }
  async appendUnits(id: string, input: InventoryUnitAppend, user: RequestUser) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} FOR UPDATE`;
        const current = await tx.inventoryItem.findFirst({ where: { ...this.editScope(user), id }, include });
        if (!current) throw new NotFoundException('Inventory item not found');
        await this.access.requireFullDetails(id, user, tx);
        const key = createHash('sha256').update(`${id}:${user.id}:${input.clientMutationId}`).digest('hex');
        const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
        const previous = await tx.auditLog.findFirst({
          where: { entity: 'InventoryItem', entityId: id, actorId: user.id, action: 'inventory.append.units', meta: { path: ['key'], equals: key } },
        });
        if (previous) {
          const meta = previous.meta as { fingerprint: string; ids: string[] };
          if (meta.fingerprint !== fingerprint) throw new ConflictException('These units were already saved. Reload before adding different units.');
          const records = await tx.inventoryItem.findMany({ where: { id: { in: meta.ids }, organizationId: current.organizationId }, include });
          const ordered = meta.ids.flatMap((itemId) => {
            const record = records.find((row) => row.id === itemId);
            return record ? [ledgerJson(record)] : [];
          });
          return { items: (await this.access.present(ordered, user, tx)).map((item) => this.propertyPhotos.inventory(item)) };
        }
        // Reuse all normal edit validation, listing withdrawal, contacts and revision checks in this transaction.
        await this.update(id, input.property, user, undefined, tx);
        const updated = await tx.inventoryItem.findUniqueOrThrow({ where: { id }, include });
        const effective = inventoryInputSchema.parse({
          ...ledgerJson(updated),
          date: updated.date?.toISOString(),
          directoryMonth: updated.directoryMonth ?? undefined,
          clientMutationId: undefined,
          survey: undefined,
        });
        const batch = inventoryUnitBatchSchema.safeParse({ property: effective, units: input.units, clientMutationId: input.clientMutationId });
        if (!batch.success) throw new BadRequestException(batch.error.issues[0].message);
        const items = [ledgerJson(updated)];
        for (const [index, row] of inventoryUnitBatchRows(batch.data.property, batch.data.units).slice(1).entries()) {
          items.push(await this.createRecord({ ...row, clientMutationId: `append-${key}-${index}` }, user, { transaction: tx }));
        }
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            organizationId: current.organizationId,
            action: 'inventory.append.units',
            entity: 'InventoryItem',
            entityId: id,
            meta: { key, fingerprint, ids: items.map((item) => item.id), fields: Object.keys(input.property), revision: updated.revision },
          },
        });
        return { items: (await this.access.present(items, user, tx)).map((item) => this.propertyPhotos.inventory(item)) };
      },
      { timeout: 30_000 },
    );
  }
  private async createUnitRecords(rows: InventoryInput[], clientMutationId: string, user: RequestUser, quickSurvey: boolean) {
    const organizationId = this.orgId(user, rows[0].organizationId)!;
    const mutationPrefix = clientMutationId + (quickSurvey ? '-unit-' : '-property-unit-');
    const lock = `${quickSurvey ? 'survey-batch' : 'property-batch'}:${organizationId}:${clientMutationId}`;
    const { items, created } = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lock}))`;
        const previousCount = await tx.inventoryItem.count({ where: { organizationId, clientMutationId: { startsWith: mutationPrefix } } });
        if (previousCount && previousCount !== rows.length) throw new ConflictException('This group of units was already saved. Start a new capture.');
        const items = [];
        for (const [index, row] of rows.entries()) {
          try {
            items.push(await this.createRecord({ ...row, clientMutationId: mutationPrefix + index }, user, { transaction: tx, quickSurvey }));
          } catch (error) {
            if (!quickSurvey && error instanceof BadRequestException) throw new BadRequestException(`Unit ${index + 1}: ${error.message}`);
            throw error;
          }
        }
        return { items, created: previousCount === 0 };
      },
      { timeout: 30_000 },
    );
    if (created)
      await this.audit.log(user, quickSurvey ? 'inventory.survey.units' : 'inventory.create.units', 'InventoryItem', items[0].id, {
        ids: items.map(({ id }) => id),
        ...(rows.some((row) => row.incompleteConfirmed) ? { incompleteConfirmed: true } : {}),
      });
    return { items };
  }

  async recordSurveyNoAnswer(id: string, input: SurveyCallInput, user: RequestUser) {
    const item = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} FOR UPDATE`;
      const item = await tx.inventoryItem.findFirst({ where: { id, AND: [this.editScope(user), surveyQueue] }, select: { notes: true, revision: true } });
      if (!item) throw new NotFoundException('Pending Survey property not found');
      await this.access.requireFullDetails(id, user, tx);
      if (item.revision !== input.expectedRevision) throw new ConflictException('Property changed. Reload before logging a call.');
      const surveyNoAnswerAt = new Date();
      const text = 'Survey call: No answer - ' + surveyNoAnswerAt.toISOString() + (input.note ? ' · ' + input.note.replace(/[\r\n]+/g, ' ') : '');
      const notes = [item.notes, text].filter(Boolean).join('\n');
      if (notes.length > 20000) throw new BadRequestException('Property notes are full. Shorten the existing notes to log a call.');
      return tx.inventoryItem.update({ where: { id }, data: { notes, surveyNoAnswerAt, revision: { increment: 1 } }, include });
    });
    await this.audit.log(user, 'inventory.survey.no_answer', 'InventoryItem', id);
    return this.propertyPhotos.inventory((await this.access.present([ledgerJson(item)], user))[0]);
  }

  async surveyPropertyMatches(input: SurveyPropertyLookup, user: RequestUser): Promise<SurveyPropertyMatchSummary> {
    const organizationId = this.orgId(user);
    // Apply the same address comparison to current input and historical imports.
    const prefix = String.raw`^(?:#\s*|(?:house|plot)\s+(?:(?:number|no\.?)\s*[:#-]?\s*)?(?=\d))`;
    const separator = String.raw`\s*([/-])\s*`;
    const houseNo = input.houseNo.replace(new RegExp(prefix, 'i'), '').replace(new RegExp(separator, 'g'), '$1').trim();
    if (!houseNo) return { items: [], hasRestrictedMatches: false };
    const candidates = await this.prisma.$queryRaw<{ id: string; sector: string | null }[]>`
      SELECT id, sector FROM "InventoryItem"
      WHERE "organizationId" = ${organizationId} AND "deletedAt" IS NULL
        AND lower(regexp_replace(regexp_replace(btrim("houseNo"), ${prefix}, '', 'i'), ${separator}, ${String.raw`\1`}, 'g')) = lower(${houseNo})
    `;
    const sector = canonicalInventorySector(input.sector).toLocaleLowerCase('en-IN');
    const matched = candidates.filter((candidate) => candidate.sector && canonicalInventorySector(candidate.sector).toLocaleLowerCase('en-IN') === sector);
    if (!matched.length) return { items: [], hasRestrictedMatches: false };
    const address: Prisma.InventoryItemWhereInput = {
      organizationId,
      deletedAt: null,
      id: { in: matched.map(({ id }) => id), ...(input.excludeId ? { not: input.excludeId } : {}) },
    };
    const linked = inventoryDetailScope(user.id);
    const isAgent = user.role === 'BROKER_AGENT';
    const rows = await this.prisma.inventoryItem.findMany({
      where: { AND: [address, ...(isAgent ? [linked] : [])] },
      select: surveyCandidate,
      orderBy: [{ floor: 'asc' }, { unitLabel: 'asc' }, { id: 'asc' }],
      take: 100,
    });
    const hasRestrictedMatches =
      isAgent &&
      input.includeRestrictedNotice === 'true' &&
      !!(await this.prisma.inventoryItem.findFirst({
        where: {
          AND: [address, { NOT: linked }],
        },
        select: { id: true },
      }));
    if (!rows.length) return { items: [], hasRestrictedMatches };
    const available = new Set(
      (
        await this.prisma.inventoryItem.findMany({
          where: { AND: [{ id: { in: rows.map(({ id }) => id) } }, this.availableSurveyPropertyScope(user)] },
          select: { id: true },
        })
      ).map(({ id }) => id),
    );
    const canEdit = !user.delegatedActor || Boolean(user.delegatedPermissions?.includes('inventory:edit'));
    const items = rows.map<SurveyPropertyMatchSummary['items'][number]>((row) => {
      const { id, propertyCode, revision, floor, unitLabel } = row;
      const view = inSurveyQueue(row) ? 'SURVEY' : available.has(id) ? 'AVAILABLE' : 'ALL';
      const scoped = !isAgent || row.createdById === user.id || row.assignedToId === user.id;
      return { id, propertyCode, revision, floor, unitLabel, view, canReturnToSurvey: canEdit && scoped && view === 'ALL' && !hasOpenListing(row) };
    });
    return { items, hasRestrictedMatches };
  }

  private availableSurveyPropertyScope(user: RequestUser) {
    return this.filterWhere(inventoryFilterSchema.parse({ folderMode: 'AVAILABLE', organizationId: this.orgId(user) }), user);
  }

  async reopenSurvey(id: string, input: SurveyReopenInput, user: RequestUser) {
    const organizationId = this.orgId(user);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} AND "organizationId" = ${organizationId} FOR UPDATE`;
      const item = await tx.inventoryItem.findFirst({ where: { ...this.scope(user), id }, select: surveyCandidate });
      if (!item || !item.houseNo?.trim() || !item.sector?.trim()) throw new NotFoundException('Survey property not found');
      if (inSurveyQueue(item)) return { id, revision: item.revision };
      if (item.revision !== input.expectedRevision) throw new ConflictException('Property changed. Check the house number again.');
      const available = await tx.inventoryItem.count({ where: { AND: [{ id }, this.availableSurveyPropertyScope(user)] } });
      if (available) throw new ConflictException('This property is already in Available Inventory.');
      if (hasOpenListing(item)) throw new ConflictException('A property with an open marketplace listing cannot be sent to Survey.');
      const saved = await tx.inventoryItem.update({
        where: { id },
        data: {
          surveyReopenedAt: new Date(),
          surveyNoAnswerAt: null,
          revision: { increment: 1 },
        },
        select: { id: true, revision: true },
      });
      await tx.auditLog.create({ data: { actorId: user.id, organizationId, action: 'inventory.survey.reopen', entity: 'InventoryItem', entityId: id } });
      return saved;
    });
  }
  create(
    input: InventoryInput,
    user: RequestUser,
    transaction?: Prisma.TransactionClient,
    source?: { sourceEntryId: string; sourceUnitKey: string; sourceType: string },
  ) {
    return this.createRecord(input, user, { transaction, source });
  }
  async createOwnerDraft(input: OwnerCreatePropertyInput, user: RequestUser, transaction: Prisma.TransactionClient) {
    if (user.role !== 'PROPERTY_OWNER') throw new ForbiddenException('Property Owner role required');
    const payload = inventoryInputSchema.parse(input);
    // The signed-in owner's own profile supplies the contact for a new submission.
    const member = await transaction.user.findFirst({
      where: { id: user.id, organizationId: user.orgId, role: 'PROPERTY_OWNER', status: 'ACTIVE', deletedAt: null },
      select: { name: true, phone: true },
    });
    if (!member) throw new ForbiddenException('Active Property Owner membership required');
    return this.createRecord(
      {
        ...payload,
        ownerName: member.name,
        ownerPhone: member.phone ? normalizeIndianPhone(member.phone) : null,
        clientMutationId: 'owner:' + user.id + ':' + input.clientMutationId,
        status: 'DRAFT',
        availability: 'UNKNOWN',
        verificationStatus: 'NEEDS_REVIEW',
      },
      user,
      { transaction, ownerUserId: user.id },
    );
  }
  private async createRecord(
    input: InventoryInput,
    user: RequestUser,
    {
      transaction,
      source,
      quickSurvey = false,
      ownerUserId,
    }: {
      transaction?: Prisma.TransactionClient;
      source?: { sourceEntryId: string; sourceUnitKey: string; sourceType: string };
      quickSurvey?: boolean;
      ownerUserId?: string;
    },
  ) {
    const organizationId = this.orgId(user, input.organizationId)!;
    const persist = async (db: Prisma.TransactionClient) => {
      if (input.clientMutationId) {
        // Nested contact writes make an empty-update Prisma upsert race on first creation.
        // Every keyed reader/writer takes the same transaction-scoped lock before lookup.
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inventory-create:${organizationId}:${input.clientMutationId}`}))`;
        const existing = await db.inventoryItem.findUnique({
          where: { organizationId_clientMutationId: { organizationId, clientMutationId: input.clientMutationId } },
          include,
        });
        if (existing) {
          if (ownerUserId && (existing.ownerUserId !== ownerUserId || existing.deletedAt)) throw new NotFoundException('Property not found');
          if (user.role === 'BROKER_AGENT' && existing.createdById !== user.id && existing.assignedToId !== user.id)
            throw new ForbiddenException('Inventory belongs to another member');
          return { item: existing, created: false };
        }
      }
      this.assertGradeEdit(input, user);
      if (!input.sector && !input.address && !quickSurvey && !input.incompleteConfirmed) throw new BadRequestException('Sector/locality or address required');
      const rawAssigned = input.assignedToId === '' ? null : input.assignedToId;
      const assignedToId = ownerUserId
        ? null
        : user.role === 'BROKER_AGENT'
          ? user.id
          : user.role === 'SUPER_ADMIN' && rawAssigned == null
            ? null
            : rawAssigned || user.id;
      if (assignedToId) {
        const assignee = await db.user.findFirst({
          where: { id: assignedToId, organizationId, role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] }, status: 'ACTIVE', deletedAt: null },
        });
        if (!assignee) throw new BadRequestException('Assigned user not found in organization');
      }
      await this.validateCustomFolder(db, organizationId, input.customFolderId);
      const item = await db.inventoryItem.create({
        data: {
          ...this.fields(input, undefined, quickSurvey),
          ...source,
          ...(input.survey ? { sourceType: 'SURVEY' } : {}),
          organizationId,
          ownerUserId,
          createdById: user.id,
          assignedToId,
          verificationStatus: input.directoryMonth
            ? 'VERIFIED'
            : input.survey || input.incompleteConfirmed
              ? 'NEEDS_REVIEW'
              : (input.verificationStatus ?? 'VERIFIED'),
          contacts: { create: this.contacts(input) },
        },
        include,
      });
      return { item, created: true };
    };
    const result = transaction
      ? await persist(transaction)
      : input.clientMutationId
        ? await this.prisma.$transaction(persist, { timeout: 30_000 })
        : await persist(this.prisma);
    if (!transaction && result.created)
      await this.audit.log(user, 'inventory.create', 'InventoryItem', result.item.id, input.incompleteConfirmed ? { incompleteConfirmed: true } : undefined);
    return this.propertyPhotos.inventory((await this.access.present([ledgerJson(result.item)], user, transaction ?? this.prisma))[0]);
  }
  async applyLinkedOwnerChanges(tx: Prisma.TransactionClient, current: Prisma.InventoryItemGetPayload<{}>, changes: InventoryInput) {
    await tx.inventoryItem.update({
      where: { id: current.id },
      data: { ...this.fields(changes, current), revision: { increment: 1 } },
    });
  }

  async update(id: string, input: InventoryInput, user: RequestUser, ownerReview?: { id: string; accept: boolean }, transaction?: Prisma.TransactionClient) {
    const persist = async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.inventoryItem.findFirst({ where: { ...this.editScope(user), id } });
      if (!current) throw new NotFoundException('Inventory item not found');
      if (user.role === 'BROKER_AGENT' && !hasDelegatedAccess(user, 'inventory', 'view', 'edit')) {
        if (!hasAssignedInventoryEditGrant(user) || current.assignedToId !== user.id)
          throw new ForbiddenException('This edit permission applies only to properties currently assigned to you');
        await this.access.requireFullDetails(id, user, tx);
      }
      await this.access.assertEditableFields(id, input, user, tx);
      if (input.expectedRevision !== undefined && input.expectedRevision !== current.revision)
        throw new ConflictException('Property changed. Reload before saving.');
      await this.validateCustomFolder(tx, current.organizationId, input.customFolderId);
      if (ownerReview) {
        const proposal = await tx.inventoryOwnerReport.findFirst({
          where: { id: ownerReview.id, inventoryId: id, ownerId: current.ownerUserId ?? '', reviewState: 'PENDING' },
        });
        if (!proposal) throw new ConflictException('Owner changes have already been reviewed or replaced. Reload the property.');
        await tx.inventoryOwnerReport.update({
          where: { id: proposal.id },
          data: { reviewState: ownerReview.accept ? 'APPLIED' : 'DECLINED' },
        });
        if (ownerReview.accept && proposal.baseRevision !== current.revision)
          throw new ConflictException(
            'This property was edited after the owner submitted these details. Ask the owner to resubmit or enter the changes in the property editor.',
          );
        if (!ownerReview.accept) return tx.inventoryItem.update({ where: { id }, data: { revision: { increment: 1 } }, include });
        input = { ...input, ...ownerEditablePropertySchema.parse(proposal.propertyChanges) };
      }
      this.assertGradeEdit(input, user, current);
      const effectiveInput = { ...current, ...input };
      if (ownerReview && (!effectiveInput.houseNo?.trim() || (!effectiveInput.sector?.trim() && !effectiveInput.address?.trim())))
        throw new BadRequestException('House number and sector or address are required');
      if (input.survey) throw new BadRequestException('Use Survey when adding a new property');
      if (input.organizationId && input.organizationId !== current.organizationId) throw new BadRequestException('Property firm cannot be changed');
      const affectsPublicListing = Object.keys(input).some(
        (key) =>
          !(key === 'details' && Object.keys(input.details ?? {}).every((field) => field === 'propertyGrade')) &&
          !['expectedRevision', 'clientMutationId', 'gradeClearConfirmed', 'directionsUrl', 'directoryMonth', 'availableSince', 'incompleteConfirmed'].includes(
            key,
          ),
      );
      const temporaryEditor = user.role === 'BROKER_AGENT' && current.createdById !== user.id && current.assignedToId !== user.id;
      if (
        affectsPublicListing &&
        (user.delegatedActor || user.rolePermissions || temporaryEditor) &&
        current.publishedListingId &&
        !(user.rolePermissions ?? user.delegatedPermissions)?.includes('inventory:publish')
      ) {
        const listing = await tx.listing.findUnique({ where: { id: current.publishedListingId }, select: { status: true, deletedAt: true } });
        if (listing && !listing.deletedAt && ['ACTIVE', 'PENDING_REVIEW'].includes(listing.status)) {
          throw new ForbiddenException('Editing this property also requires permission to withdraw its listing');
        }
      }
      if (input.assignedToId !== undefined) {
        if (user.role === 'BROKER_AGENT' && current.createdById !== user.id && current.assignedToId !== user.id && input.assignedToId !== current.assignedToId)
          throw new ForbiddenException('Temporary access cannot change the property assignment');
        if (user.role === 'BROKER_AGENT' && input.assignedToId !== current.assignedToId && input.assignedToId !== user.id)
          throw new ForbiddenException('Only Admins can re-assign properties');
        if (input.assignedToId) {
          const assignee = await tx.user.findFirst({
            where: {
              id: input.assignedToId,
              organizationId: current.organizationId,
              role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] },
              ...(input.assignedToId !== current.assignedToId ? { status: 'ACTIVE', deletedAt: null } : {}),
            },
          });
          if (!assignee) throw new BadRequestException('Assigned user not found in property firm');
        }
      }
      const changed = await tx.inventoryItem.updateMany({
        where: { id, deletedAt: null, revision: input.expectedRevision ?? current.revision },
        data: { ...this.fields(input, current), revision: { increment: 1 } },
      });
      if (!changed.count) throw new ConflictException('Property changed. Reload before saving.');
      if (input.contacts !== undefined) {
        await tx.inventoryContact.deleteMany({ where: { inventoryId: id } });
        if (input.contacts.length) await tx.inventoryContact.createMany({ data: input.contacts.map((c) => ({ ...c, inventoryId: id })) });
      } else if (input.ownerPhone !== undefined || input.ownerName !== undefined) {
        const owner = await tx.inventoryContact.findFirst({ where: { inventoryId: id, role: 'OWNER' } });
        const contact = {
          name: input.ownerName !== undefined ? input.ownerName : current.ownerName,
          phone: input.ownerPhone !== undefined ? (input.ownerPhone ? normalizeIndianPhone(input.ownerPhone) : null) : current.ownerPhone,
          role: 'OWNER',
        };
        if (owner) await tx.inventoryContact.update({ where: { id: owner.id }, data: contact });
        else if (contact.name || contact.phone) await tx.inventoryContact.create({ data: { ...contact, inventoryId: id } });
      }
      const updated = await tx.inventoryItem.findUniqueOrThrow({ where: { id }, include });
      if (affectsPublicListing) await this.withdrawLinked(tx, current);
      return current.publishedListingId ? tx.inventoryItem.findUniqueOrThrow({ where: { id }, include }) : updated;
    };
    const item = transaction ? await persist(transaction) : await this.prisma.$transaction(persist);
    if (!transaction)
      await this.audit.log(user, ownerReview ? 'inventory.owner.review' : 'inventory.update', 'InventoryItem', id, {
        ...(ownerReview ? { ownerReview } : {}),
        fields: Object.keys(input).filter((k) => k !== 'contacts'),
        revision: item.revision,
      });
    return this.propertyPhotos.inventory((await this.access.present([ledgerJson(item)], user, transaction ?? this.prisma))[0]);
  }
  async addPhotos(id: string, urls: string[], user: RequestUser) {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.inventoryItem.findFirst({ where: { ...this.editScope(user), id, deletedAt: null }, include });
      if (!current) throw new NotFoundException('Inventory item not found');
      if (
        user.role === 'BROKER_AGENT' &&
        !hasDelegatedAccess(user, 'inventory', 'view', 'edit') &&
        (!hasAssignedInventoryEditGrant(user) || current.assignedToId !== user.id)
      )
        throw new ForbiddenException('This edit permission applies only to properties currently assigned to you');
      await this.access.requireFullDetails(id, user, tx);
      const newUrls = [...new Set(urls)].filter((url) => !current.photoUrls.includes(url));
      if (!newUrls.length) return { item: current, changed: false };
      if (current.photoUrls.length + newUrls.length > 50) throw new BadRequestException('A property can have up to 50 photos');
      const item = await tx.inventoryItem.update({
        where: { id },
        data: { photoUrls: { push: newUrls }, revision: { increment: 1 } },
        include,
      });
      return { item, changed: true };
    });
    if (result.changed) await this.audit.log(user, 'inventory.photo.add', 'InventoryItem', id, { revision: result.item.revision });
    return this.propertyPhotos.inventory((await this.access.present([ledgerJson(result.item)], user))[0]);
  }
  async setAgentCoverPhoto(id: string, input: { url: string | null; expectedRevision: number }, user: RequestUser) {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.inventoryItem.findFirst({ where: { ...this.editScope(user), id, deletedAt: null }, include });
      if (!current) throw new NotFoundException('Inventory item not found');
      await this.access.requireFullDetails(id, user, tx);
      const source = input.url === null ? null : this.propertyPhotos.source(input.url, current.propertyCode);
      if (source !== null && (!current.photoUrls.includes(source) || !shareablePropertyPhotoUrls([source]).length))
        throw new BadRequestException('Choose an eligible photo already saved to this property');
      if (current.agentCoverPhotoUrl === source) return { item: current, changed: false };
      if (current.revision !== input.expectedRevision) throw new ConflictException('Property changed. Reload before saving.');
      const item = await tx.inventoryItem.update({
        where: { id },
        data: { agentCoverPhotoUrl: source, revision: { increment: 1 } },
        include,
      });
      return { item, changed: true };
    });
    if (result.changed)
      await this.audit.log(user, 'inventory.agent_cover.update', 'InventoryItem', id, { revision: result.item.revision, selected: input.url !== null });
    return this.propertyPhotos.inventory((await this.access.present([ledgerJson(result.item)], user))[0]);
  }
  async delete(id: string, user: RequestUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.inventoryItem.findFirst({ where: { ...this.scope(user), id } });
      if (!current) throw new NotFoundException('Inventory item not found');
      const item = await tx.inventoryItem.update({ where: { id }, data: { deletedAt: new Date(), revision: { increment: 1 } } });
      await this.withdrawLinked(tx, item);
    });
    await this.audit.log(user, 'inventory.archive', 'InventoryItem', id);
    return { ok: true };
  }
  async restore(id: string, user: RequestUser) {
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'BROKER_ADMIN') throw new ForbiddenException('Admin required');
    const item = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.inventoryItem.findFirst({ where: { ...this.scope(user), deletedAt: { not: null }, id } });
      if (!current) throw new NotFoundException('Archived property not found');
      // Restoration preserves private data but requires a new explicit public preview.
      return tx.inventoryItem.update({ where: { id }, data: { deletedAt: null, revision: { increment: 1 } }, include });
    });
    await this.audit.log(user, 'inventory.restore', 'InventoryItem', id);
    return this.propertyPhotos.inventory((await this.access.present([ledgerJson(item)], user))[0]);
  }
  async publishToListing(id: string, input: InventoryPublishInput, user: RequestUser) {
    await this.modules.assertPath('/listings', user.role);
    const app = await this.settings.getAppConfig();
    const hash = createHash('sha256')
      .update(JSON.stringify({ actor: user.id, role: user.role, input }))
      .digest('hex');
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} FOR UPDATE`;
      const item = await tx.inventoryItem.findFirst({ where: { ...this.scope(user), id } });
      if (!item) throw new NotFoundException('Inventory item not found');
      const existing = item.publishedListingId ? await tx.listing.findUnique({ where: { id: item.publishedListingId } }) : null;
      if (existing && existing.organizationId !== item.organizationId) throw new ForbiddenException('Listing ownership mismatch');
      if (existing && item.publicationHash === hash && item.revision === input.expectedRevision + 1)
        return {
          id: existing.id,
          slug: existing.slug,
          status: existing.status,
          reviewRequiredRole: existing.reviewRequiredRole,
          organizationId: item.organizationId,
          duplicate: true,
        };
      if (item.revision !== input.expectedRevision) throw new ConflictException('Property changed. Reload the public preview.');
      if (item.availability !== 'AVAILABLE' || item.status !== 'ACTIVE' || !['RENT', 'SALE'].includes(item.purpose || ''))
        throw new BadRequestException('Confirm an active Rent/Sale property is available before publishing.');
      if (input.purpose && input.purpose !== item.purpose) throw new BadRequestException('Public purpose must match inventory');
      const purpose = item.purpose as 'RENT' | 'SALE';
      if (purpose === 'RENT' && !RENTABLE_TYPES.includes(input.propertyType)) throw new BadRequestException('Property type is not rentable');
      const locality = await tx.locality.findFirst({ where: { id: input.localityId, isActive: true } });
      if (!locality) throw new BadRequestException('Choose a real locality.');
      for (const photo of input.photos)
        if (/\/(imports|private|kyc|scan|chat)(\/|$)/i.test(new URL(photo.url).pathname))
          throw new BadRequestException('Private source images cannot be published.');
      if (!Object.values(PropertyType).includes(input.propertyType as PropertyType)) throw new BadRequestException('Unsupported property type');
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id=${item.organizationId} FOR SHARE`;
      const org = await tx.organization.findUniqueOrThrow({ where: { id: item.organizationId } });
      if (org.status !== 'ACTIVE') throw new ForbiddenException('Firm is not active');
      const decision = publicationDecision(user.role, org.verification);
      const active = decision.status === 'ACTIVE';
      const reviewRequiredRole = decision.reviewRequiredRole;
      const { confirmedAvailable, publicPreviewAccepted, expectedRevision, photos, purpose: _purpose, ...publicFields } = input;
      const data = {
        ...publicFields,
        propertyType: input.propertyType as PropertyType,
        purpose,
        category: PROPERTY_TYPE_CATEGORY[input.propertyType],
        pricePerSqft: input.carpetArea ? input.price / input.carpetArea : null,
        status: active ? ('ACTIVE' as const) : ('PENDING_REVIEW' as const),
        reviewRequiredRole,
        coverUrl: photos[0]?.url ?? null,
        rejectionReason: null,
        moderationFlags: [],
        publishedAt: active ? (existing?.publishedAt ?? new Date()) : (existing?.publishedAt ?? null),
        expiresAt: active ? new Date(Date.now() + app.listing.expiryDays * 86400_000) : null,
      };
      const listing = existing
        ? await tx.listing.update({ where: { id: existing.id }, data })
        : await tx.listing.create({
            data: {
              ...data,
              propertyCode: item.propertyCode,
              slug: slugify(input.title).slice(0, 65) + '-' + id,
              organizationId: item.organizationId,
              postedById: user.id,
              postedByType: 'BROKER',
              preferredTenants: [],
            },
          });
      await tx.listingMedia.deleteMany({ where: { listingId: listing.id } });
      if (photos.length)
        await tx.listingMedia.createMany({
          data: photos.map((photo, sortOrder) => ({ listingId: listing.id, ...photo, kind: photo.kind ?? 'PHOTO', sortOrder })),
        });
      await tx.inventoryItem.update({
        where: { id },
        data: { publishedListingId: listing.id, isPublished: active, publicationHash: hash, revision: { increment: 1 } },
      });
      return { id: listing.id, slug: listing.slug, status: listing.status, reviewRequiredRole, organizationId: item.organizationId, duplicate: false };
    });
    if (!result.duplicate) {
      await this.audit.log(user, result.status === 'ACTIVE' ? 'inventory.publish' : 'inventory.submit_public_listing', 'Listing', result.id, {
        inventoryId: id,
        reviewRequiredRole: result.reviewRequiredRole,
      });
      if (result.status === 'ACTIVE') this.events.emit('listing.published', { listingId: result.id });
      else {
        const reviewers = await this.prisma.user.findMany({
          where: {
            role: result.reviewRequiredRole as 'BROKER_ADMIN' | 'SUPER_ADMIN',
            status: 'ACTIVE',
            deletedAt: null,
            ...(result.reviewRequiredRole === 'BROKER_ADMIN' ? { organizationId: result.organizationId } : {}),
          },
          select: { id: true },
        });
        await this.notifications
          .notify(
            reviewers.map((x) => x.id),
            {
              kind: 'MODERATION',
              title: 'Property publication review',
              body: input.title,
              link: result.reviewRequiredRole === 'BROKER_ADMIN' ? '/broker/inventory?review=publication' : '/admin/moderation',
              data: { listingId: result.id },
              push: false,
            },
          )
          .catch(() => undefined);
      }
    }
    return result;
  }
  async reviewPublication(id: string, body: { action: 'approve' | 'reject'; reason?: string; expectedUpdatedAt: string }, user: RequestUser) {
    if (!['SUPER_ADMIN', 'BROKER_ADMIN'].includes(user.role)) throw new ForbiddenException('Admin review required');
    if (body.action === 'reject' && !body.reason?.trim()) throw new BadRequestException('Rejection reason required');
    const app = await this.settings.getAppConfig();
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id=${id} FOR UPDATE`;
      const item = await tx.inventoryItem.findFirst({ where: { ...this.scope(user), id } });
      if (!item?.publishedListingId) throw new NotFoundException('Publication not found');
      const listing = await tx.listing.findUniqueOrThrow({ where: { id: item.publishedListingId } });
      if (listing.organizationId !== item.organizationId) throw new ForbiddenException('Listing ownership mismatch');
      if (listing.status !== 'PENDING_REVIEW' || listing.updatedAt.getTime() !== new Date(body.expectedUpdatedAt).getTime())
        throw new ConflictException('Publication changed; reload review');
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id=${item.organizationId} FOR SHARE`;
      const org = await tx.organization.findUniqueOrThrow({ where: { id: item.organizationId } });
      if (user.role === 'BROKER_ADMIN' && (org.verification !== 'VERIFIED' || listing.reviewRequiredRole !== 'BROKER_ADMIN'))
        throw new ForbiddenException('Super Admin approval required');
      if (
        body.action === 'approve' &&
        (org.status !== 'ACTIVE' || item.status !== 'ACTIVE' || item.availability !== 'AVAILABLE' || item.purpose !== listing.purpose)
      )
        throw new BadRequestException('Property is no longer confirmed available for this purpose');
      const updated = await tx.listing.update({
        where: { id: listing.id },
        data:
          body.action === 'approve'
            ? {
                status: 'ACTIVE',
                reviewRequiredRole: null,
                rejectionReason: null,
                publishedAt: listing.publishedAt ?? new Date(),
                expiresAt: new Date(Date.now() + app.listing.expiryDays * 86400_000),
              }
            : { status: 'REJECTED', rejectionReason: body.reason, reviewRequiredRole: null },
      });
      await tx.inventoryItem.update({ where: { id }, data: { isPublished: body.action === 'approve', revision: { increment: 1 } } });
      return updated;
    });
    await this.audit.log(user, 'inventory.publication.' + body.action, 'Listing', result.id, { inventoryId: id });
    if (result.status === 'ACTIVE') this.events.emit('listing.published', { listingId: result.id });
    await this.notifications
      .notify(result.postedById, {
        kind: body.action === 'approve' ? 'LISTING_APPROVED' : 'LISTING_REJECTED',
        title: body.action === 'approve' ? 'Property is live' : 'Publication needs changes',
        body: body.reason || result.title,
        link: '/broker/inventory?item=' + id,
        push: false,
      })
      .catch(() => undefined);
    return { id: result.id, status: result.status, reviewRequiredRole: result.reviewRequiredRole };
  }
  async withdrawPublication(id: string, user: RequestUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id=${id} FOR UPDATE`;
      const item = await tx.inventoryItem.findFirst({ where: { ...this.scope(user), id } });
      if (!item) throw new NotFoundException('Inventory item not found');
      await this.withdrawLinked(tx, item);
      await tx.inventoryItem.update({ where: { id }, data: { publicationHash: null, revision: { increment: 1 } } });
    });
    await this.audit.log(user, 'inventory.publication.withdraw', 'InventoryItem', id);
    return { ok: true };
  }
  async publicationQueue(user: RequestUser, page: number) {
    if (!['SUPER_ADMIN', 'BROKER_ADMIN'].includes(user.role)) throw new ForbiddenException('Admin review required');
    const where: Prisma.ListingWhereInput = {
      deletedAt: null,
      status: 'PENDING_REVIEW',
      ...(user.role === 'BROKER_ADMIN' ? { organizationId: this.orgId(user), reviewRequiredRole: 'BROKER_ADMIN' } : { organizationId: { not: null } }),
    };
    const [items, total] = await Promise.all([
      this.prisma.listing.findMany({
        where,
        orderBy: { updatedAt: 'asc' },
        skip: (page - 1) * 10,
        take: 10,
        select: { id: true, slug: true, title: true, purpose: true, status: true, reviewRequiredRole: true, rejectionReason: true, updatedAt: true },
      }),
      this.prisma.listing.count({ where }),
    ]);
    return { items, total, page, totalPages: Math.ceil(total / 10) };
  }
  async reviewListingPublication(id: string, body: { action: 'approve' | 'reject'; reason?: string; expectedUpdatedAt: string }, user: RequestUser) {
    if (!['SUPER_ADMIN', 'BROKER_ADMIN'].includes(user.role)) throw new ForbiddenException('Admin review required');
    const origin = await this.prisma.inventoryItem.findFirst({ where: { publishedListingId: id, ...this.scope(user) }, select: { id: true } });
    if (origin) return this.reviewPublication(origin.id, body, user);
    if (body.action === 'reject' && !body.reason?.trim()) throw new BadRequestException('Rejection reason required');
    const app = await this.settings.getAppConfig();
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Listing" WHERE id=${id} FOR UPDATE`;
      const listing = await tx.listing.findFirst({
        where: { id, deletedAt: null, ...(user.role === 'BROKER_ADMIN' ? { organizationId: this.orgId(user) } : {}) },
      });
      if (!listing?.organizationId) throw new NotFoundException('Firm publication not found');
      if (await tx.inventoryItem.count({ where: { publishedListingId: id } })) throw new ConflictException('Open the inventory publication review');
      if (listing.status !== 'PENDING_REVIEW' || listing.updatedAt.getTime() !== new Date(body.expectedUpdatedAt).getTime())
        throw new ConflictException('Publication changed; reload review');
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id=${listing.organizationId} FOR SHARE`;
      const org = await tx.organization.findUniqueOrThrow({ where: { id: listing.organizationId } });
      if (user.role === 'BROKER_ADMIN' && (org.verification !== 'VERIFIED' || listing.reviewRequiredRole !== 'BROKER_ADMIN'))
        throw new ForbiddenException('Super Admin approval required');
      if (org.status !== 'ACTIVE') throw new ForbiddenException('Firm is not active');
      return tx.listing.update({
        where: { id },
        data:
          body.action === 'approve'
            ? {
                status: 'ACTIVE',
                reviewRequiredRole: null,
                rejectionReason: null,
                publishedAt: listing.publishedAt ?? new Date(),
                expiresAt: new Date(Date.now() + app.listing.expiryDays * 86400_000),
              }
            : { status: 'REJECTED', reviewRequiredRole: null, rejectionReason: body.reason },
      });
    });
    await this.audit.log(user, 'listing.publication.' + body.action, 'Listing', id);
    if (result.status === 'ACTIVE') this.events.emit('listing.published', { listingId: id });
    return { id: result.id, status: result.status };
  }
  private async withdrawLinked(tx: Prisma.TransactionClient, item: { publishedListingId: string | null }, status: string = 'ARCHIVED') {
    if (item.publishedListingId) {
      await tx.listing.updateMany({ where: { id: item.publishedListingId, deletedAt: null }, data: { status: status as any, reviewRequiredRole: null } });
      await tx.inventoryItem.updateMany({ where: { publishedListingId: item.publishedListingId }, data: { isPublished: false } });
    }
  }
  async bulkCreate(items: InventoryInput[], user: RequestUser) {
    // Validation happens on the complete batch before any write. Every insert is atomic.
    const orgId = this.orgId(user, items[0]?.organizationId)!;
    for (const item of items) this.assertGradeEdit(item, user);
    if (items.some((i) => !i.sector && !i.address)) throw new BadRequestException('Every item needs a locality/address');
    const data = items.map((i) => ({
      ...this.fields(i),
      organizationId: orgId,
      createdById: user.id,
      verificationStatus: i.verificationStatus ?? 'VERIFIED',
      contacts: { create: this.contacts(i) },
    }));
    await this.prisma.$transaction(data.map((d) => this.prisma.inventoryItem.create({ data: d })));
    await this.audit.log(user, 'inventory.bulk_create', 'Organization', orgId, { count: items.length });
    return { count: items.length };
  }
  private bulkChange(item: BulkProperty, action: InventoryBulkAction, user: RequestUser): InventoryInput | null {
    const open = hasOpenListing(item);
    if (open && (user.delegatedActor || user.rolePermissions) && !(user.rolePermissions ?? user.delegatedPermissions)?.includes('inventory:publish'))
      return null;
    if (action === 'available' || action === 'rented') {
      if (missingInventoryFolderFields(item).length) return null;
      if (action === 'available') {
        if (
          item.directoryMonth &&
          item.availability === 'AVAILABLE' &&
          item.status === 'ACTIVE' &&
          item.verificationStatus === 'VERIFIED' &&
          !inSurveyQueue(item)
        )
          return null;
        return { directoryMonth: inventoryDate().slice(0, 7) };
      }
      if (item.status === 'RENTED' && item.availability === 'RENTED' && !inSurveyQueue(item)) return null;
      return { status: 'RENTED', availability: 'RENTED' };
    }
    if (inSurveyQueue(item)) return null;
    if (action === 'draft') return item.status === 'DRAFT' ? null : { status: 'DRAFT' };
    if (action === 'inactive') return item.status === 'INACTIVE' ? null : { status: 'INACTIVE' };
    const availability = { sold: 'SOLD', unavailable: 'UNAVAILABLE', unknown: 'UNKNOWN' } as const;
    return item.availability === availability[action] ? null : { availability: availability[action] };
  }

  async previewBulk({ selection, action }: InventoryBulkPreviewInput, user: RequestUser): Promise<InventoryBulkPreview> {
    const ids = selection.mode === 'ids' ? [...new Set(selection.ids)] : null;
    const filters = selection.mode === 'filtered' ? await this.resolveSectorFilters(selection.filters, user) : null;
    const where =
      selection.mode === 'filtered'
        ? { AND: [this.filterWhere(filters!, user), this.scope(user, selection.filters.organizationId)] }
        : { ...this.scope(user), id: { in: ids! } };
    const items = await this.prisma.inventoryItem.findMany({ where, include: bulkListing, take: INVENTORY_BULK_LIMIT + 1, orderBy: { id: 'asc' } });
    if (items.length > INVENTORY_BULK_LIMIT) throw new BadRequestException('Narrow the filters to 2,000 properties per update');
    if (items.length !== (ids?.length ?? items.length) || new Set(items.map(({ organizationId }) => organizationId)).size > 1)
      throw new ForbiddenException('Select properties from one authorized firm only');
    const eligible = items.filter((item) => this.bulkChange(item, action, user));
    return {
      rows: eligible.map(({ id, revision }) => ({ id, revision })),
      selected: items.length,
      skipped: items.length - eligible.length,
      withdrawals: new Set(eligible.filter(hasOpenListing).map(({ publishedListingId }) => publishedListingId)).size,
    };
  }

  async applyBulk({ rows, action, confirmWithdrawal }: InventoryBulkApplyInput, user: RequestUser) {
    const expected = new Map(rows.map(({ id, revision }) => [id, revision]));
    const ids = [...expected.keys()];
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT id FROM "InventoryItem" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`);
        const items = await tx.inventoryItem.findMany({ where: { ...this.scope(user), id: { in: ids } }, include: bulkListing, orderBy: { id: 'asc' } });
        if (items.length !== ids.length || new Set(items.map(({ organizationId }) => organizationId)).size !== 1)
          throw new ForbiddenException('Select properties from one authorized firm only');
        let count = 0;
        for (const item of items) {
          if (item.revision !== expected.get(item.id)) continue;
          const change = this.bulkChange(item, action, user);
          if (!change) continue;
          if (hasOpenListing(item) && !confirmWithdrawal) throw new ConflictException('Confirm withdrawal of the linked listings before applying');
          await tx.inventoryItem.update({ where: { id: item.id }, data: { ...this.fields(change, item), revision: { increment: 1 } } });
          if (hasOpenListing(item)) await this.withdrawLinked(tx, item);
          count++;
        }
        if (count)
          await tx.auditLog.create({
            data: {
              actorId: user.id,
              actorRole: user.delegatedActor ? 'SUB_BROKER_ADMIN' : user.role,
              organizationId: items[0].organizationId,
              action: 'inventory.bulk_update',
              entity: 'InventoryItem',
              entityId: items[0].id,
              meta: { action, count, skipped: ids.length - count, ids },
            },
          });
        return { count, skipped: ids.length - count };
      },
      { timeout: 30_000 },
    );
  }

  async bulkUpdate(ids: string[], input: Pick<InventoryInput, 'status' | 'availability'>, user: RequestUser) {
    const unique = [...new Set(ids)];
    const count = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "InventoryItem" WHERE id IN (${Prisma.join(unique)}) ORDER BY id FOR UPDATE`);
      const items = await tx.inventoryItem.findMany({
        where: { ...this.scope(user), id: { in: unique }, NOT: pendingSurvey },
        select: { id: true, organizationId: true, publishedListingId: true, ...bulkListing },
      });
      if (items.length !== unique.length || new Set(items.map((i) => i.organizationId)).size !== 1)
        throw new ForbiddenException('Select properties from one authorized firm only');
      if (
        (user.delegatedActor || user.rolePermissions) &&
        !(user.rolePermissions ?? user.delegatedPermissions)?.includes('inventory:publish') &&
        items.some(hasOpenListing)
      )
        throw new ForbiddenException('Editing these properties also requires permission to withdraw their listings');
      for (const item of items) await this.withdrawLinked(tx, item);
      return tx.inventoryItem.updateMany({
        where: { id: { in: unique }, organizationId: items[0].organizationId },
        data: {
          ...input,
          ...(input.availability ? { availabilityAt: new Date() } : {}),
          ...((input.availability && input.availability !== 'AVAILABLE') || (input.status && input.status !== 'ACTIVE') ? { directoryMonth: null } : {}),
          revision: { increment: 1 },
        },
      });
    });
    await this.audit.log(user, 'inventory.bulk_update', 'InventoryItem', unique.join(',').slice(0, 100), { count: count.count, ...input });
    return count;
  }
  async matching(requirement: BrokerRequirementInput, user: RequestUser) {
    await this.modules.assertPath('/inventory', user.role);
    const rows = await this.prisma.inventoryItem.findMany({
      where: {
        ...this.scope(user),
        status: { not: 'INACTIVE' },
        NOT: pendingSurvey,
        availability: { in: ['UNKNOWN', 'AVAILABLE'] },
        purpose: requirement.purpose ?? '__unknown__',
      },
      include,
    });
    const matches = rows
      .map((r) => {
        const item = ledgerJson(r);
        const match = ledgerMatch(requirement, item);
        return match ? { item, ...match } : null;
      })
      .filter((m) => m !== null);
    return { available: matches.filter((m) => m.availability === 'AVAILABLE'), unknown: matches.filter((m) => m.availability === 'UNKNOWN') };
  }
}
