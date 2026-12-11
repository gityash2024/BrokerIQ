import { projectVisitPropertyPrivacy } from '../leads/visit-property-privacy';
import { inboxChannelWhere, liveTaskLeadWhere } from '../whatsapp/inbox-scope';
import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentUser, Roles, type RequestUser } from '../../common/decorators';
import { requireOrg } from '../../common/utils';
import { AnalyticsService } from './analytics.service';

function startOfDay(d = new Date()) {
  const x = new Date(d.getTime() + 330 * 60_000);
  x.setUTCHours(0, 0, 0, 0);
  return new Date(x.getTime() - 330 * 60_000);
}
function endOfDay(d = new Date()) {
  return new Date(startOfDay(d).getTime() + 86_400_000 - 1);
}

@ApiTags('broker')
@Roles('BROKER_ADMIN', 'BROKER_AGENT')
@Controller('broker')
export class InsightsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analyticsService: AnalyticsService,
  ) {}

  /** Home screen for broker web + app. */
  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  async dashboard(@CurrentUser() user: RequestUser) {
    const orgId = requireOrg(user);
    const mine = user.role === 'BROKER_AGENT';
    const canView = (module: string) => !user.rolePermissions || user.rolePermissions.includes(module + ':view');
    const leadScope: Prisma.LeadWhereInput = {
      organizationId: orgId,
      deletedAt: null,
      ...(!canView('leads') ? { id: { in: [] } } : {}),
      ...(mine ? { assignedToId: user.id } : {}),
    };
    const inventoryScope: Prisma.InventoryItemWhereInput = {
      organizationId: orgId,
      deletedAt: null,
      ...(!canView('inventory') ? { id: { in: [] } } : {}),
      ...(mine ? { OR: [{ assignedToId: user.id }, { createdById: user.id }] } : {}),
    };
    const today0 = startOfDay();
    const today1 = endOfDay();
    const [
      newToday,
      open,
      unassigned,
      overdue,
      todayFollowUps,
      todayVisits,
      pipeline,
      recentLeads,
      sources7,
      wonMonth,
      activeListings,
      unread,
      totalInventory,
      activeInventory,
      sectorSpread,
      housingConnector,
    ] = await Promise.all([
      this.prisma.lead.count({ where: { ...leadScope, createdAt: { gte: today0 } } }),
      this.prisma.lead.count({ where: { ...leadScope, stage: { notIn: ['WON', 'LOST'] } } }),
      mine || !canView('leads')
        ? Promise.resolve(0)
        : this.prisma.lead.count({ where: { organizationId: orgId, deletedAt: null, assignedToId: null, stage: { notIn: ['WON', 'LOST'] } } }),
      this.prisma.followUp.count({
        where: {
          organizationId: orgId,
          lead: canView('leads') ? liveTaskLeadWhere(orgId, user) : { id: { in: [] } },
          status: 'PENDING',
          dueAt: { lt: new Date() },
          ...(mine ? { assignedToId: user.id } : {}),
        },
      }),
      this.prisma.followUp.findMany({
        where: {
          organizationId: orgId,
          lead: canView('leads') ? liveTaskLeadWhere(orgId, user) : { id: { in: [] } },
          status: 'PENDING',
          dueAt: { lte: today1 },
          ...(mine ? { assignedToId: user.id } : {}),
        },
        orderBy: { dueAt: 'asc' },
        take: 20,
        include: { lead: { select: { id: true, name: true, phone: true, stage: true, source: true } } },
      }),
      this.prisma.siteVisit.findMany({
        where: {
          organizationId: orgId,
          scheduledAt: { gte: today0, lte: today1 },
          status: { in: ['SCHEDULED', 'CONFIRMED'] },
          lead: canView('leads') ? liveTaskLeadWhere(orgId, user) : { id: { in: [] } },
          ...(mine ? { assignedToId: user.id } : {}),
        },
        orderBy: { scheduledAt: 'asc' },
        include: { lead: { select: { id: true, name: true, phone: true } }, listing: { select: { id: true, title: true, latitude: true, longitude: true } } },
      }),
      this.prisma.lead.groupBy({ by: ['stage'], where: leadScope, _count: { _all: true } }),
      this.prisma.lead.findMany({ where: leadScope, orderBy: { createdAt: 'desc' }, take: 8, include: { assignedTo: { select: { name: true } } } }),
      this.prisma.lead.groupBy({ by: ['source'], where: { ...leadScope, createdAt: { gte: new Date(Date.now() - 7 * 86400_000) } }, _count: { _all: true } }),
      this.prisma.deal.aggregate({
        where: {
          organizationId: orgId,
          status: 'CLOSED',
          ...(!canView('deals') ? { id: { in: [] } } : {}),
          closedAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
          ...(mine ? { agentId: user.id } : {}),
        },
        _sum: { commissionAmount: true, dealValue: true },
        _count: true,
      }),
      this.prisma.listing.count({
        where: {
          organizationId: orgId,
          ...(!canView('inventory') ? { id: { in: [] } } : {}),
          status: 'ACTIVE',
          deletedAt: null,
          ...(mine ? { postedById: user.id } : {}),
        },
      }),
      !canView('inbox') || (mine && user.agentChatEnabled === false)
        ? Promise.resolve({ _sum: { unreadCount: 0 }, _count: { _all: 0 } })
        : this.prisma.conversation.aggregate({
            where: {
              organizationId: orgId,
              unreadCount: { gt: 0 },
              OR: (['WHATSAPP', 'CHAT', 'SMS', 'EMAIL'] as const).map((channel) => inboxChannelWhere(orgId, user, channel)),
            },
            _sum: { unreadCount: true },
            _count: { _all: true },
          }),
      this.prisma.inventoryItem.count({ where: inventoryScope }),
      this.prisma.inventoryItem.count({ where: { ...inventoryScope, status: 'ACTIVE' } }),
      this.prisma.inventoryItem.groupBy({
        by: ['sector'],
        where: inventoryScope,
        _count: true,
        orderBy: { _count: { sector: 'desc' } },
        take: 6,
      }),
      mine || !canView('automation')
        ? Promise.resolve(null)
        : this.prisma.connectorState.findUnique({
            where: { organizationId_type: { organizationId: orgId, type: 'HOUSING_API' } },
            select: { status: true, lastSyncAt: true, leadsImported: true },
          }),
    ]);
    return {
      kpis: {
        newToday,
        open,
        unassigned,
        overdue,
        activeListings,
        totalInventory,
        activeInventory,
        unreadMessages: unread._sum.unreadCount ?? 0,
        unreadConversations: unread._count._all,
        wonThisMonth: wonMonth._count,
        commissionThisMonth: wonMonth._sum.commissionAmount ?? 0,
        dealValueThisMonth: wonMonth._sum.dealValue ?? 0,
      },
      todayFollowUps,
      todayVisits: await projectVisitPropertyPrivacy(this.prisma, todayVisits, user),
      pipeline: pipeline.map((p) => ({ stage: p.stage, count: p._count._all })),
      recentLeads,
      sources7d: sources7.map((s) => ({ source: s.source, count: s._count._all })),
      sectors: sectorSpread.map((s) => ({ sector: s.sector, count: s._count })),
      housingConnector,
    };
  }

  @Get('analytics')
  @Header('Cache-Control', 'private, no-store')
  analytics(@CurrentUser() user: RequestUser, @Query() q: unknown) {
    return this.analyticsService.summary(user, q);
  }

  @Get('analytics/records')
  @Header('Cache-Control', 'private, no-store')
  analyticsRecords(@CurrentUser() user: RequestUser, @Query() q: unknown) {
    return this.analyticsService.records(user, q);
  }
}
