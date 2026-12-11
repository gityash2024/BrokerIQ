import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  analyticsQuerySchema,
  analyticsRecordsQuerySchema,
  hasDelegatedAccess,
  invoiceMoney,
  invoiceOutstanding,
  LEAD_STAGES,
  type AnalyticsRecord,
  type AnalyticsRecords,
  type AnalyticsSummary,
} from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { RequestUser } from '../../common/decorators';
import { requireOrg } from '../../common/utils';
import { activeInventoryGrant, inventoryDetailScope, sectorInventoryScope } from '../inventory/inventory-access.service';

const DAY = 86_400_000;
const IST = 330 * 60_000;
const istDay = (d: Date) => new Date(d.getTime() + IST).toISOString().slice(0, 10);

/** Date-only inputs are inclusive IST days. Timestamp clients keep their exact bounds. */
export function analyticsRange(from?: string, to?: string, now = new Date()) {
  const parse = (value: string, end: boolean) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const day = new Date(`${value}T00:00:00.000Z`);
      if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value) throw new BadRequestException('Invalid calendar date');
      return new Date(day.getTime() - IST + (end ? DAY - 1 : 0));
    }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))
      throw new BadRequestException('Use a calendar date or an ISO timestamp with timezone');
    const clock = value.slice(11, 19).split(':').map(Number);
    if (clock[0] > 23 || clock[1] > 59 || clock[2] > 59) throw new BadRequestException('Invalid timestamp');
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime())) throw new BadRequestException('Invalid timestamp');
    const calendarDay = value.slice(0, 10);
    const day = new Date(`${calendarDay}T00:00:00.000Z`);
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== calendarDay) throw new BadRequestException('Invalid calendar date');
    return parsed;
  };
  const end = to ? parse(to, true) : now;
  const start = from ? parse(from, false) : new Date(end.getTime() - 30 * DAY);
  if (start > end || end.getTime() - start.getTime() > 3 * 366 * DAY) throw new BadRequestException('Select an ordered date range of at most three years');
  return { start, end };
}

export function analyticsPermissions(user: RequestUser) {
  const actor = user.delegatedActor ? { ...user, role: 'SUB_BROKER_ADMIN', delegatedPermissions: user.delegatedPermissions ?? [] } : user;
  return {
    leads: hasDelegatedAccess(actor, 'leads', 'view'),
    inventory: hasDelegatedAccess(actor, 'inventory', 'view'),
    deals: hasDelegatedAccess(actor, 'deals', 'view'),
    team: user.role !== 'BROKER_AGENT' && hasDelegatedAccess(actor, 'team', 'view'),
  };
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  private async context(user: RequestUser, input: unknown) {
    const parsed = analyticsQuerySchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const q = parsed.data;
    const orgId = requireOrg(user);
    const range = analyticsRange(q.from, q.to);
    const permissions = analyticsPermissions(user);
    if ((q.source || q.stage) && !permissions.leads) throw new ForbiddenException('Lead view permission is required for these filters');
    if (q.agentId && user.role === 'BROKER_AGENT' && q.agentId !== user.id) throw new ForbiddenException('Only your own records are available');
    if (q.agentId && user.role !== 'BROKER_AGENT' && !permissions.team) throw new ForbiddenException('Team view permission is required');
    if (q.agentId) {
      const member = await this.prisma.user.findFirst({
        where: { id: q.agentId, organizationId: orgId, deletedAt: null, role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] } },
        select: { id: true },
      });
      if (!member) throw new BadRequestException('Select a member of this workspace');
    }
    const actorId = user.role === 'BROKER_AGENT' ? user.id : q.agentId;
    // Financial history survives a lead deletion. Operational leads/tasks use live-lead scope.
    const linkedLead: Prisma.LeadWhereInput = { organizationId: orgId, ...(q.source ? { source: q.source } : {}), ...(q.stage ? { stage: q.stage } : {}) };
    const liveLead = { ...linkedLead, deletedAt: null, ...(user.role === 'BROKER_AGENT' ? { assignedToId: user.id } : {}) };
    const lead: Prisma.LeadWhereInput = {
      ...liveLead,
      createdAt: { gte: range.start, lte: range.end },
      ...(actorId ? { assignedToId: actorId } : {}),
    };
    const visits: Prisma.SiteVisitWhereInput = {
      organizationId: orgId,
      lead: liveLead,
      scheduledAt: { gte: range.start, lte: range.end },
      ...(actorId ? { assignedToId: actorId } : {}),
    };
    const followUps: Prisma.FollowUpWhereInput = {
      organizationId: orgId,
      lead: liveLead,
      dueAt: { gte: range.start, lte: range.end },
      ...(actorId ? { assignedToId: actorId } : {}),
    };
    const deals: Prisma.DealWhereInput = {
      organizationId: orgId,
      status: 'CLOSED',
      closedAt: { gte: range.start, lte: range.end },
      ...(actorId ? { agentId: actorId } : {}),
      ...(q.source || q.stage ? { lead: linkedLead } : {}),
    };
    const inventory: Prisma.InventoryItemWhereInput = {
      organizationId: orgId,
      deletedAt: null,
      ...(q.agentId ? { assignedToId: q.agentId } : {}),
      ...(user.role === 'BROKER_AGENT'
        ? {
            OR: [
              { createdById: user.id },
              { assignedToId: user.id },
              { availability: 'AVAILABLE', status: 'ACTIVE', verificationStatus: 'VERIFIED', directoryMonth: { not: null } },
              { detailAccess: { some: activeInventoryGrant(user.id) } },
              sectorInventoryScope(user.id),
            ],
          }
        : {}),
    };
    const leadSql = Prisma.sql`l."organizationId" = ${orgId} AND l."deletedAt" IS NULL
      AND l."createdAt" BETWEEN ${range.start.toISOString()}::timestamp AND ${range.end.toISOString()}::timestamp
      ${actorId ? Prisma.sql`AND l."assignedToId" = ${actorId}` : Prisma.empty}
      ${q.source ? Prisma.sql`AND l.source = ${q.source}::"LeadSource"` : Prisma.empty}
      ${q.stage ? Prisma.sql`AND l.stage = ${q.stage}::"LeadStage"` : Prisma.empty}`;
    const invoiceSql = Prisma.sql`i."organizationId" = ${orgId} AND i.status IN ('SENT', 'PAID')
      AND i."createdAt" BETWEEN ${range.start.toISOString()}::timestamp AND ${range.end.toISOString()}::timestamp
      ${
        user.role === 'BROKER_AGENT'
          ? Prisma.sql`AND i."createdById" = ${user.id} AND (i."leadId" IS NULL OR EXISTS (
            SELECT 1 FROM "Lead" l WHERE l.id=i."leadId" AND l."organizationId"=i."organizationId"
            AND l."deletedAt" IS NULL AND l."assignedToId"=${user.id}))`
          : q.agentId
            ? Prisma.sql`AND i."createdById" = ${q.agentId}`
            : Prisma.empty
      }
      ${
        q.source || q.stage
          ? Prisma.sql`AND EXISTS (SELECT 1 FROM "Lead" l WHERE l.id=i."leadId" AND l."organizationId"=i."organizationId"
        ${q.source ? Prisma.sql`AND l.source=${q.source}::"LeadSource"` : Prisma.empty}
        ${q.stage ? Prisma.sql`AND l.stage=${q.stage}::"LeadStage"` : Prisma.empty})`
          : Prisma.empty
      }`;
    return { q, orgId, range, permissions, actorId, lead, liveLead, visits, followUps, deals, inventory, leadSql, invoiceSql };
  }

  /** Old deals may store only a percentage. Page the exceptional rows and use the payment ledger's exact paise rounding. */
  private async legacyCommission(db: Prisma.TransactionClient, scope: Prisma.DealWhereInput) {
    let cursor: string | undefined;
    let paise = 0;
    for (;;) {
      const rows = await db.deal.findMany({
        where: { AND: [scope, { commissionAmount: null, commissionPct: { not: null } }] },
        select: { id: true, dealValue: true, commissionPct: true },
        orderBy: { id: 'asc' },
        take: 250,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const row of rows) paise += Math.round(invoiceMoney((row.dealValue * row.commissionPct!) / 100) * 100);
      if (rows.length < 250) return paise / 100;
      cursor = rows[rows.length - 1].id;
    }
  }

  async summary(user: RequestUser, input: unknown): Promise<AnalyticsSummary> {
    const c = await this.context(user, input);
    const { q, orgId, range, permissions, actorId } = c;
    return this.prisma.$transaction(
      async (db) => {
        const [
          sources,
          stages,
          daily,
          response,
          assignments,
          visits,
          followUps,
          inventory,
          deals,
          legacyCommission,
          invoices,
          agentCounts,
          activityCounts,
          members,
          topListings,
        ] = await Promise.all([
          permissions.leads ? db.lead.groupBy({ by: ['source', 'stage'], where: c.lead, _count: { _all: true } }) : [],
          permissions.leads ? db.lead.groupBy({ by: ['stage'], where: c.lead, _count: { _all: true } }) : [],
          permissions.leads
            ? db.$queryRaw<
                { day: Date; count: bigint }[]
              >`SELECT date_trunc('day', l."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata') AS day, COUNT(*) AS count FROM "Lead" l WHERE ${c.leadSql} GROUP BY 1 ORDER BY 1`
            : [],
          permissions.leads
            ? db.$queryRaw<
                { avg: number | null; median: number | null; count: bigint }[]
              >`SELECT AVG(EXTRACT(EPOCH FROM (l."firstResponseAt" - l."createdAt"))/60)::float AS avg,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (l."firstResponseAt"-l."createdAt"))/60)::float AS median,
          COUNT(*) AS count FROM "Lead" l WHERE ${c.leadSql} AND l."firstResponseAt" >= l."createdAt"`
            : [],
          permissions.leads ? db.lead.groupBy({ by: ['assignedToId'], where: c.lead, _count: { _all: true } }) : [],
          permissions.leads ? db.siteVisit.groupBy({ by: ['status'], where: c.visits, _count: { _all: true } }) : [],
          permissions.leads ? db.followUp.groupBy({ by: ['status'], where: c.followUps, _count: { _all: true } }) : [],
          permissions.inventory ? db.inventoryItem.groupBy({ by: ['availability'], where: c.inventory, _count: { _all: true } }) : [],
          permissions.deals
            ? db.deal.aggregate({ where: c.deals, _sum: { dealValue: true, commissionAmount: true, commissionReceived: true }, _count: true })
            : null,
          permissions.deals ? this.legacyCommission(db, c.deals) : 0,
          permissions.deals
            ? db.$queryRaw<
                { count: number; total: number; received: number; outstanding: number; overdue: number; overdueCount: number }[]
              >`SELECT COUNT(*)::int AS count,
          COALESCE(SUM(i.total),0)::float AS total, COALESCE(SUM(i."paidAmount"),0)::float AS received,
          COALESCE(SUM(GREATEST(0, i.total-i."paidAmount")),0)::float AS outstanding,
          COALESCE(SUM(GREATEST(0,i.total-i."paidAmount")) FILTER (WHERE i.status='SENT' AND i."dueDate" < ${new Date().toISOString()}::timestamp),0)::float AS overdue,
          COUNT(*) FILTER (WHERE i.status='SENT' AND i."dueDate" < ${new Date().toISOString()}::timestamp AND i.total>i."paidAmount")::int AS "overdueCount"
          FROM "ClientInvoice" i WHERE ${c.invoiceSql}`
            : [],
          permissions.leads && permissions.team ? db.lead.groupBy({ by: ['assignedToId', 'stage'], where: c.lead, _count: { _all: true } }) : [],
          permissions.leads && permissions.team
            ? db.activity.groupBy({
                by: ['userId'],
                where: {
                  organizationId: orgId,
                  createdAt: { gte: range.start, lte: range.end },
                  lead: c.liveLead,
                  ...(actorId ? { userId: actorId } : {}),
                },
                _count: { _all: true },
              })
            : [],
          permissions.team
            ? db.user.findMany({
                where: { organizationId: orgId, deletedAt: null, status: 'ACTIVE', role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] } },
                select: { id: true, name: true },
                orderBy: [{ name: 'asc' }, { id: 'asc' }],
              })
            : [],
          permissions.inventory
            ? db.listing.findMany({
                where: {
                  organizationId: orgId,
                  deletedAt: null,
                  ...(actorId
                    ? { OR: [{ postedById: actorId }, { inventoryOrigin: { is: { OR: [{ createdById: actorId }, { assignedToId: actorId }] } } }] }
                    : {}),
                },
                orderBy: [{ enquiryCount: 'desc' }, { views: 'desc' }, { id: 'asc' }],
                take: 10,
                select: {
                  id: true,
                  title: true,
                  slug: true,
                  views: true,
                  enquiryCount: true,
                  shortlistCount: true,
                  status: true,
                  refNo: true,
                  inventoryOrigin: { select: { id: true } },
                },
              })
            : [],
        ]);
        const bySource = new Map<string, { source: string; total: number; won: number; conversion: number }>();
        for (const row of sources) {
          const source = bySource.get(row.source) ?? { source: row.source, total: 0, won: 0, conversion: 0 };
          source.total += row._count._all;
          if (row.stage === 'WON') source.won += row._count._all;
          bySource.set(row.source, source);
        }
        const total = stages.reduce((n, row) => n + row._count._all, 0);
        const won = stages.find((row) => row.stage === 'WON')?._count._all ?? 0;
        const unassigned = assignments.find((row) => row.assignedToId === null)?._count._all ?? 0;
        const dailyMap = new Map(daily.map((row) => [row.day.toISOString().slice(0, 10), Number(row.count)]));
        const dates: AnalyticsSummary['daily'] = [];
        for (let day = istDay(range.start), count = 0; day <= istDay(range.end) && count <= 1099; count++) {
          dates.push({ day: `${day}T00:00:00+05:30`, count: dailyMap.get(day) ?? 0 });
          day = new Date(Date.parse(`${day}T00:00:00.000Z`) + DAY).toISOString().slice(0, 10);
        }
        const metrics = new Map<string, { id: string; name: string; leads: number; won: number; activities: number }>(
          members.filter((m) => !actorId || m.id === actorId).map((m) => [m.id, { ...m, leads: 0, won: 0, activities: 0 }]),
        );
        for (const row of agentCounts) {
          const agent = row.assignedToId && metrics.get(row.assignedToId);
          if (agent) {
            agent.leads += row._count._all;
            if (row.stage === 'WON') agent.won += row._count._all;
          }
        }
        for (const row of activityCounts) {
          const agent = row.userId && metrics.get(row.userId);
          if (agent) agent.activities += row._count._all;
        }
        const commission = invoiceMoney((deals?._sum.commissionAmount ?? 0) + legacyCommission);
        const received = invoiceMoney(deals?._sum.commissionReceived ?? 0);
        const fullOrigins =
          user.role === 'BROKER_AGENT' && topListings.some((row) => row.inventoryOrigin)
            ? await db.inventoryItem.findMany({
                where: {
                  organizationId: orgId,
                  deletedAt: null,
                  id: { in: topListings.flatMap((row) => (row.inventoryOrigin ? [row.inventoryOrigin.id] : [])) },
                  AND: [inventoryDetailScope(user.id)],
                },
                select: { id: true },
              })
            : [];
        const fullOriginIds = new Set(fullOrigins.map((row) => row.id));
        return {
          range: { from: range.start.toISOString(), to: range.end.toISOString() },
          filters: q,
          scope: user.role === 'BROKER_AGENT' ? 'OWN' : 'FIRM',
          permissions,
          totals: {
            leads: total,
            won,
            assigned: total - unassigned,
            unassigned,
            conversionRate: total ? Math.round((won / total) * 1000) / 10 : 0,
            avgFirstResponseMin: response[0]?.avg == null ? null : Math.round(response[0].avg),
            medianFirstResponseMin: response[0]?.median == null ? null : Math.round(response[0].median),
            responses: Number(response[0]?.count ?? 0),
          },
          bySource: [...bySource.values()]
            .map((s) => ({ ...s, conversion: s.total ? Math.round((s.won / s.total) * 1000) / 10 : 0 }))
            .sort((a, b) => b.total - a.total || a.source.localeCompare(b.source)),
          byStage: stages.map((row) => ({ stage: row.stage, count: row._count._all })),
          daily: dates,
          visits: visits.map((row) => ({ status: row.status, count: row._count._all })),
          followUps: followUps.map((row) => ({ status: row.status, count: row._count._all })),
          inventory: inventory.map((row) => ({ status: row.availability, count: row._count._all })),
          deals: {
            count: deals?._count ?? 0,
            value: invoiceMoney(deals?._sum.dealValue ?? 0),
            commission,
            received,
            pending: invoiceOutstanding(commission, received),
          },
          invoices: {
            count: invoices[0]?.count ?? 0,
            total: invoiceMoney(invoices[0]?.total ?? 0),
            received: invoiceMoney(invoices[0]?.received ?? 0),
            outstanding: invoiceMoney(invoices[0]?.outstanding ?? 0),
            overdue: invoiceMoney(invoices[0]?.overdue ?? 0),
            overdueCount: invoices[0]?.overdueCount ?? 0,
          },
          agents: [...metrics.values()].sort((a, b) => b.won - a.won || b.leads - a.leads || a.id.localeCompare(b.id)),
          agentOptions: members,
          topListings: topListings.map(({ refNo, inventoryOrigin, ...l }) => {
            const restricted = user.role === 'BROKER_AGENT' && !!inventoryOrigin && !fullOriginIds.has(inventoryOrigin.id);
            return {
              ...l,
              title: user.role === 'BROKER_AGENT' ? `#${refNo}` : l.title,
              // Slugs can contain a private unit number. Listing detail also accepts
              // opaque IDs; a restricted origin never supplies a navigation target.
              slug: restricted ? '' : user.role === 'BROKER_AGENT' ? l.id : l.slug,
              detailsRestricted: restricted,
            };
          }),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async records(user: RequestUser, input: unknown): Promise<AnalyticsRecords> {
    const parsed = analyticsRecordsQuerySchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const q = parsed.data;
    const c = await this.context(user, q);
    const module = q.kind === 'inventory' ? 'inventory' : ['deals', 'invoices'].includes(q.kind) ? 'deals' : 'leads';
    if (!c.permissions[module]) throw new ForbiddenException('Record viewing permission is required');
    const statuses = {
      leads: [...LEAD_STAGES, 'ASSIGNED', 'UNASSIGNED'] as readonly string[],
      visits: ['SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'],
      followUps: ['PENDING', 'DONE', 'MISSED', 'CANCELLED'],
      deals: ['CLOSED'],
      invoices: ['SENT', 'PAID'],
      inventory: ['AVAILABLE', 'RENTED', 'UNKNOWN', 'SOLD', 'UNAVAILABLE'],
    };
    if (q.status && !statuses[q.kind].includes(q.status)) throw new BadRequestException('Invalid record status');
    return this.prisma.$transaction(
      async (db) => {
        const paging = { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
        let total = 0;
        let items: AnalyticsRecord[] = [];
        if (q.kind === 'leads') {
          const where: Prisma.LeadWhereInput = {
            AND: [
              c.lead,
              ...(q.status === 'ASSIGNED'
                ? [{ assignedToId: { not: null } }]
                : q.status === 'UNASSIGNED'
                  ? [{ assignedToId: null }]
                  : q.status
                    ? [{ stage: q.status as any }]
                    : []),
            ],
          };
          const rows = await db.lead.findMany({
            where,
            ...paging,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { id: true, reference: true, stage: true, createdAt: true },
          });
          total = await db.lead.count({ where });
          items = rows.map((r) => ({
            id: r.id,
            title: r.reference,
            status: r.stage,
            date: r.createdAt.toISOString(),
            webHref: `/broker/leads/${r.id}`,
            mobileHref: `/lead/${r.id}`,
          }));
        } else if (q.kind === 'visits') {
          const where: Prisma.SiteVisitWhereInput = { AND: [c.visits, ...(q.status ? [{ status: q.status as any }] : [])] };
          const rows = await db.siteVisit.findMany({
            where,
            ...paging,
            orderBy: [{ scheduledAt: 'desc' }, { id: 'desc' }],
            select: { id: true, leadId: true, scheduledAt: true, status: true, lead: { select: { reference: true } } },
          });
          total = await db.siteVisit.count({ where });
          items = rows.map((r) => ({
            id: r.id,
            title: r.lead.reference,
            status: r.status,
            date: r.scheduledAt.toISOString(),
            webHref: `/broker/leads/${r.leadId}`,
            mobileHref: `/lead/${r.leadId}`,
          }));
        } else if (q.kind === 'followUps') {
          const where: Prisma.FollowUpWhereInput = { AND: [c.followUps, ...(q.status ? [{ status: q.status as any }] : [])] };
          const rows = await db.followUp.findMany({
            where,
            ...paging,
            orderBy: [{ dueAt: 'desc' }, { id: 'desc' }],
            select: { id: true, leadId: true, dueAt: true, status: true, lead: { select: { reference: true } } },
          });
          total = await db.followUp.count({ where });
          items = rows.map((r) => ({
            id: r.id,
            title: r.lead.reference,
            status: r.status,
            date: r.dueAt.toISOString(),
            webHref: `/broker/leads/${r.leadId}`,
            mobileHref: `/lead/${r.leadId}`,
          }));
        } else if (q.kind === 'deals') {
          const rows = await db.deal.findMany({
            where: c.deals,
            ...paging,
            orderBy: [{ closedAt: 'desc' }, { id: 'desc' }],
            select: { id: true, status: true, closedAt: true, commissionAmount: true, commissionPct: true, dealValue: true },
          });
          total = await db.deal.count({ where: c.deals });
          items = rows.map((r) => ({
            id: r.id,
            title: r.id,
            status: r.status,
            date: r.closedAt!.toISOString(),
            amount: r.commissionAmount ?? (r.commissionPct != null ? invoiceMoney((r.dealValue * r.commissionPct) / 100) : 0),
            webHref: `/broker/deals?record=${encodeURIComponent(r.id)}`,
            mobileHref: `/deals?record=${encodeURIComponent(r.id)}`,
          }));
        } else if (q.kind === 'inventory') {
          const where: Prisma.InventoryItemWhereInput = { AND: [c.inventory, ...(q.status ? [{ availability: q.status }] : [])] };
          const rows = await db.inventoryItem.findMany({
            where,
            ...paging,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { id: true, propertyCode: true, availability: true, createdAt: true },
          });
          total = await db.inventoryItem.count({ where });
          items = rows.map((r) => ({
            id: r.id,
            title: r.propertyCode,
            status: r.availability,
            date: r.createdAt.toISOString(),
            webHref: `/broker/inventory/${r.id}`,
            mobileHref: `/inventory/${r.id}`,
          }));
        } else {
          const where = Prisma.sql`${c.invoiceSql} ${q.status ? Prisma.sql`AND i.status=${q.status}::"InvoiceStatus"` : Prisma.empty}`;
          const rows = await db.$queryRaw<
            { id: string; number: string; status: string; createdAt: Date; total: number }[]
          >`SELECT i.id,i.number,i.status,i."createdAt",i.total FROM "ClientInvoice" i WHERE ${where} ORDER BY i."createdAt" DESC,i.id DESC LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`;
          const count = await db.$queryRaw<{ count: number }[]>`SELECT COUNT(*)::int AS count FROM "ClientInvoice" i WHERE ${where}`;
          total = count[0]?.count ?? 0;
          items = rows.map((r) => ({
            id: r.id,
            title: r.number,
            status: r.status,
            date: r.createdAt.toISOString(),
            amount: r.total,
            webHref: `/broker/invoices?record=${encodeURIComponent(r.id)}`,
            mobileHref: `/invoices?record=${encodeURIComponent(r.id)}`,
          }));
        }
        return { items, total, page: q.page, pageSize: q.pageSize, totalPages: Math.ceil(total / q.pageSize) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
