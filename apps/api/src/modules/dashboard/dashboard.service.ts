import { inventoryDetailScope } from '../inventory/inventory-access.service';
import { liveTaskLeadWhere } from '../whatsapp/inbox-scope';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, LeadSource, LeadStage, VisitStatus } from '@prisma/client';
import {
  agentTargets,
  agentAssignmentColumns,
  canViewAgentAssignmentDashboard,
  moduleAllowed,
  type AgentAssignmentDashboard,
  type AgentAssignmentKind,
  type AgentAssignmentRecords,
  type AgentAssignmentRecordsQuery,
  dashboardMonthPeriod,
  dashboardPeriod,
  INTEGRATIONS,
  type PerformanceQuery,
  type DashboardChart,
  type DashboardData,
  type DashboardMetric,
  type DashboardQuery,
} from '@brokeriq/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../core/settings/settings.service';
import { ModulesService } from '../../core/features/modules.service';
import type { RequestUser } from '../../common/decorators';
import { activeFirmAgents, assignedDashboardAgentIds } from '../../common/assignment-dashboard';

@Injectable()
export class DashboardService {
  constructor(
    private readonly db: PrismaService,
    private readonly settings: SettingsService,
    private readonly modules: ModulesService,
  ) {}
  private metric(key: string, label: string, value: DashboardMetric['value'], href: string, definition: string): DashboardMetric {
    return { key, label, value, href, definition };
  }
  private chart(
    key: string,
    title: string,
    kind: DashboardChart['kind'],
    scope: DashboardChart['scope'],
    rows: { label: string; value: number; href: string }[],
  ): DashboardChart {
    return { key, title, kind, scope, points: rows.map((r, i) => ({ key: String(i), ...r })) };
  }
  private async agentAssignmentScope(user: RequestUser) {
    const organizationId = user.orgId;
    const delegated = user.delegatedActor === true;
    const permissions = user.delegatedPermissions ?? [];
    if (
      !organizationId ||
      user.role !== 'BROKER_ADMIN' ||
      !canViewAgentAssignmentDashboard({ role: delegated ? 'SUB_BROKER_ADMIN' : user.role, delegatedPermissions: permissions })
    )
      throw new ForbiddenException('Access to agent assignments is required');

    const policies = await this.modules.all();
    if (!moduleAllowed(policies, 'today', 'BROKER_ADMIN') || !moduleAllowed(policies, 'team', 'BROKER_ADMIN'))
      throw new ForbiddenException('Assignment dashboard is unavailable');
    const granted = (module: string) =>
      (!delegated || permissions.includes(module + ':view')) && (!user.rolePermissions || user.rolePermissions.includes(module + ':view'));
    if (!granted('today') || !granted('team')) throw new ForbiddenException('Assignment dashboard is unavailable');
    const leads = moduleAllowed(policies, 'leads', 'BROKER_ADMIN') && granted('leads');
    const inventory = moduleAllowed(policies, 'inventory', 'BROKER_ADMIN') && granted('inventory');
    if (!leads && !inventory) throw new ForbiddenException('Assignment dashboard is unavailable');

    const selected = delegated ? await assignedDashboardAgentIds(this.db, organizationId, user.id) : undefined;
    return { organizationId, delegated, selected, leads, inventory };
  }

  async agentAssignments(user: RequestUser): Promise<AgentAssignmentDashboard> {
    const { organizationId, delegated, selected, leads, inventory } = await this.agentAssignmentScope(user);
    const agents = await this.db.user.findMany({
      where: { ...activeFirmAgents(organizationId), ...(selected ? { id: { in: selected } } : {}) },
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    const columns = agentAssignmentColumns.map(({ key }) => key).filter((key) => (key === 'properties' ? inventory : leads));
    const scope = delegated ? 'MANAGED_AGENTS' : 'FIRM';
    if (!agents.length) return { scope, columns, agents: [] };

    const assigned = { organizationId, assignedToId: { in: agents.map(({ id }) => id) } };
    const records = { ...assigned, deletedAt: null };
    const tasks = { ...assigned, lead: { organizationId, deletedAt: null } };
    const [assignedLeads, requirements, properties, followUps, visits] = await Promise.all([
      leads ? this.db.lead.groupBy({ by: ['assignedToId'], where: records, _count: { _all: true } }) : [],
      leads ? this.db.brokerRequirement.groupBy({ by: ['assignedToId'], where: records, _count: { _all: true } }) : [],
      inventory ? this.db.inventoryItem.groupBy({ by: ['assignedToId'], where: records, _count: { _all: true } }) : [],
      leads ? this.db.followUp.groupBy({ by: ['assignedToId'], where: tasks, _count: { _all: true } }) : [],
      leads ? this.db.siteVisit.groupBy({ by: ['assignedToId'], where: tasks, _count: { _all: true } }) : [],
    ]);
    const byType = { leads: assignedLeads, requirements, properties, followUps, visits };
    const totals = new Map(columns.map((key) => [key, new Map(byType[key].map((row) => [row.assignedToId, row._count._all]))]));
    return {
      scope,
      columns,
      agents: agents.map((agent) => ({
        ...agent,
        counts: Object.fromEntries(columns.map((key): [AgentAssignmentKind, number] => [key, totals.get(key)?.get(agent.id) ?? 0])),
      })),
    };
  }

  async agentAssignmentDetails(user: RequestUser, agentId: string, { kind, page }: AgentAssignmentRecordsQuery): Promise<AgentAssignmentRecords> {
    const { organizationId, selected, leads, inventory } = await this.agentAssignmentScope(user);
    if (kind === 'properties' ? !inventory : !leads) throw new ForbiddenException('Module access is required');
    if (selected && !selected.includes(agentId)) throw new NotFoundException('Agent not found');
    const agent = await this.db.user.findFirst({
      where: { ...activeFirmAgents(organizationId), id: agentId },
      select: { id: true, name: true },
    });
    if (!agent) throw new NotFoundException('Agent not found');

    const assigned = { organizationId, assignedToId: agentId };
    const records = { ...assigned, deletedAt: null };
    const tasks = { ...assigned, lead: { organizationId, deletedAt: null } };
    const size = 20;
    const pagination = { skip: (page - 1) * size, take: size + 1 };
    let items: AgentAssignmentRecords['items'];
    switch (kind) {
      case 'leads': {
        const rows = await this.db.lead.findMany({
          ...pagination,
          where: records,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            name: true,
            stage: true,
            notes: true,
            lastActivityAt: true,
            activities: {
              where: { organizationId },
              take: 1,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              select: { content: true, createdAt: true, type: true },
            },
          },
        });
        items = rows.map((row) => {
          const latest = row.activities[0];
          return {
            id: row.id,
            recordId: row.id,
            title: row.name,
            status: row.stage,
            summary: (latest?.content || row.notes || latest?.type)?.slice(0, 240),
            at: (latest?.createdAt ?? row.lastActivityAt)?.toISOString(),
          };
        });
        break;
      }
      case 'requirements': {
        const rows = await this.db.brokerRequirement.findMany({
          ...pagination,
          where: records,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, title: true, contactName: true, status: true, updatedAt: true },
        });
        items = rows.map((row) => ({
          id: row.id,
          recordId: row.id,
          title: row.title || row.contactName || 'Requirement',
          status: row.status,
          at: row.updatedAt.toISOString(),
        }));
        break;
      }
      case 'properties': {
        const rows = await this.db.inventoryItem.findMany({
          ...pagination,
          where: records,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, houseNo: true, sector: true, propertyType: true, availability: true, status: true, sourceType: true, updatedAt: true },
        });
        items = rows.map((row) => ({
          id: row.id,
          recordId: row.id,
          title: [row.houseNo ? 'House ' + row.houseNo : row.propertyType?.replaceAll('_', ' '), row.sector].filter(Boolean).join(' · ') || 'Property',
          status: row.sourceType === 'SURVEY' && row.status === 'DRAFT' ? 'SURVEY_PENDING' : row.availability,
          at: row.updatedAt.toISOString(),
        }));
        break;
      }
      case 'followUps': {
        const rows = await this.db.followUp.findMany({
          ...pagination,
          where: tasks,
          orderBy: [{ dueAt: 'desc' }, { id: 'desc' }],
          select: { id: true, leadId: true, note: true, type: true, status: true, dueAt: true, lead: { select: { name: true } } },
        });
        items = rows.map((row) => ({
          id: row.id,
          recordId: row.leadId,
          title: row.lead.name,
          status: row.status,
          summary: row.note?.slice(0, 240) || row.type,
          at: row.dueAt.toISOString(),
        }));
        break;
      }
      case 'visits': {
        const rows = await this.db.siteVisit.findMany({
          ...pagination,
          where: tasks,
          orderBy: [{ scheduledAt: 'desc' }, { id: 'desc' }],
          select: { id: true, leadId: true, note: true, status: true, scheduledAt: true, lead: { select: { name: true } } },
        });
        items = rows.map((row) => ({
          id: row.id,
          recordId: row.leadId,
          title: row.lead.name,
          status: row.status,
          summary: row.note?.slice(0, 240),
          at: row.scheduledAt.toISOString(),
        }));
        break;
      }
    }
    return { agent, items: items.slice(0, size), hasMore: items.length > size };
  }

  async performance(user: RequestUser, query: PerformanceQuery) {
    const agent = user.role === 'BROKER_AGENT';
    if (user.role !== 'SUPER_ADMIN' && (!user.orgId || (query.organizationId && query.organizationId !== user.orgId)))
      throw new ForbiddenException('Firm membership required');
    if (!agent) await this.modules.assertPath('/broker/team', user.role);
    const organizationId = user.role === 'SUPER_ADMIN' ? query.organizationId : user.orgId!;
    const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    if (query.range === 'CUSTOM' && query.to && query.to > today) throw new BadRequestException('Future reporting dates are not supported');
    const monthly = dashboardMonthPeriod(today);
    let period = dashboardPeriod({ days: query.range === 'YEAR' ? 365 : 90 });
    if (query.range === 'CUSTOM') period = dashboardPeriod({ days: 30, from: query.from, to: query.to });
    if (query.range === 'MONTH') period = { ...period, from: monthly.month + '-01', start: monthly.start };
    if (query.range === 'ALL') period = { ...period, from: '1970-01-01', start: new Date('1970-01-01T00:00:00Z') };
    const members = await this.db.user.findMany({
      where: {
        ...(agent ? { id: user.id } : {}),
        ...(organizationId ? { organizationId } : {}),
        role: { in: ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'] },
        status: 'ACTIVE',
        deletedAt: null,
        organization: { status: 'ACTIVE' },
      },
      select: { id: true, name: true, role: true, avatarUrl: true, organizationId: true, organization: { select: { name: true } } },
    });
    const ids = members.map((member) => member.id);
    const organizations = [...new Set(members.map((member) => member.organizationId!))];
    const dateRange = { gte: period.start, lt: period.end };
    const [wins, activities, leads, monthlyWins, settings] = await Promise.all([
      this.db.lead.groupBy({
        by: ['assignedToId'],
        where: { organizationId: { in: organizations }, assignedToId: { in: ids }, deletedAt: null, stage: 'WON', stageChangedAt: dateRange },
        _count: { _all: true },
      }),
      this.db.activity.groupBy({
        by: ['userId'],
        where: { organizationId: { in: organizations }, userId: { in: ids }, createdAt: dateRange },
        _count: { _all: true },
      }),
      this.db.lead.groupBy({
        by: ['assignedToId'],
        where: { organizationId: { in: organizations }, assignedToId: { in: ids }, deletedAt: null, createdAt: dateRange },
        _count: { _all: true },
      }),
      this.db.lead.groupBy({
        by: ['assignedToId'],
        where: {
          organizationId: { in: organizations },
          assignedToId: { in: ids },
          deletedAt: null,
          stage: 'WON',
          stageChangedAt: { gte: monthly.start, lt: monthly.end },
        },
        _count: { _all: true },
      }),
      this.db.orgSetting.findMany({ where: { organizationId: { in: organizations }, key: 'agent_targets' }, select: { organizationId: true, value: true } }),
    ]);
    const targetMap = new Map(settings.map((setting) => [setting.organizationId, setting.value as Record<string, unknown>]));
    const winMap = new Map(wins.map((row) => [row.assignedToId, row._count._all]));
    const monthMap = new Map(monthlyWins.map((row) => [row.assignedToId, row._count._all]));
    const activityMap = new Map(activities.map((row) => [row.userId, row._count._all]));
    const leadMap = new Map(leads.map((row) => [row.assignedToId, row._count._all]));
    const rows = members
      .map((member) => {
        const targets = agentTargets(targetMap.get(member.organizationId!)?.[member.id]);
        const monthWon = monthMap.get(member.id) ?? 0;
        return {
          id: member.id,
          name: member.name,
          avatarUrl: member.avatarUrl,
          role: member.role,
          organizationId: member.organizationId,
          organizationName: member.organization?.name,
          wonLeads: winMap.get(member.id) ?? 0,
          activities: activityMap.get(member.id) ?? 0,
          receivedLeads: leadMap.get(member.id) ?? 0,
          monthlyWonLeads: monthWon,
          targets,
          monthlyFulfillment: targets.monthlyDeals ? Math.min(100, Math.round((monthWon / targets.monthlyDeals) * 100)) : null,
        };
      })
      .sort((a, b) => b.wonLeads - a.wonLeads || b.activities - a.activities || a.id.localeCompare(b.id));
    let rank = 0;
    const items = rows.map((row, index) => {
      if (!index || row.wonLeads !== rows[index - 1].wonLeads || row.activities !== rows[index - 1].activities) rank = index + 1;
      return { ...row, rank: agent ? null : rank };
    });
    return {
      items,
      scope: agent ? 'SELF' : organizationId ? 'FIRM' : 'ALL_FIRMS',
      period: { from: period.from, to: period.to, timezone: 'Asia/Kolkata' },
      targetMonth: monthly.month,
      definition: 'Ranked by leads marked Won, then logged activities in the selected period. Goal fulfillment uses the current calendar month.',
    };
  }
  async metrics(role: DashboardData['role'], q: DashboardQuery, user: RequestUser): Promise<DashboardData> {
    let p: ReturnType<typeof dashboardPeriod>;
    try {
      p = dashboardPeriod(q);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const result: DashboardData = {
      role,
      generatedAt: new Date().toISOString(),
      period: { from: p.from, to: p.to, timezone: 'Asia/Kolkata' },
      metrics: [],
      charts: [],
    };
    const d = { gte: p.start, lt: p.end };
    // Table/column names below are fixed call-site constants, values are bound parameters.
    const series = async (
      table: 'User' | 'Listing' | 'Lead' | 'Enquiry',
      field: 'createdAt' | 'publishedAt',
      scope: Prisma.Sql,
      href: string,
      title: string,
      key: string,
    ) => {
      const rows = await this.db.$queryRaw<{ day: string; count: bigint }[]>(
        Prisma.sql`SELECT to_char(${Prisma.raw('"' + field + '"')} AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS day,COUNT(*) AS count FROM ${Prisma.raw('"' + table + '"')} WHERE ${Prisma.raw('"' + field + '"')} >= ${p.start} AND ${Prisma.raw('"' + field + '"')} < ${p.end} AND ${scope} GROUP BY 1 ORDER BY 1`,
      );
      const counts = new Map(rows.map((r) => [r.day, Number(r.count)]));
      const points = [];
      for (let at = p.start.getTime(); at < p.end.getTime(); at += 86400000) {
        const day = new Date(at + 330 * 60000).toISOString().slice(0, 10);
        points.push({ label: day, value: counts.get(day) ?? 0, href: href + (href.includes('?') ? '&' : '?') + new URLSearchParams({ from: day, to: day }) });
      }
      return this.chart(key, title, 'line', 'period', points);
    };
    if (role === 'admin') {
      const [firms, customers, inventory, listings, pending, review, failed, states, integrations] = await Promise.all([
        this.db.organization.count({ where: { status: 'ACTIVE' } }),
        this.db.user.count({ where: { role: 'USER', status: 'ACTIVE', deletedAt: null } }),
        this.db.inventoryItem.count({ where: { deletedAt: null } }),
        this.db.listing.count({ where: { status: 'ACTIVE', purpose: 'RENT', deletedAt: null } }),
        this.db.listing.count({ where: { status: 'PENDING_REVIEW', deletedAt: null } }),
        this.db.sourceEntry.count({ where: { reviewState: 'NEEDS_REVIEW' } }),
        this.db.job.count({ where: { status: 'FAILED' } }),
        this.db.sourceEntry.groupBy({ by: ['reviewState'], _count: { _all: true } }),
        this.settings.platformOverview(),
      ]);
      const brokerAccounts = await this.db.user.count({
        where: { role: 'BROKER_ADMIN', status: 'ACTIVE', deletedAt: null, organization: { status: 'ACTIVE' } },
      });
      result.metrics = [
        this.metric('brokers', 'Broker accounts', brokerAccounts, '/admin/users?role=BROKER_ADMIN', 'Current active broker administrators'),
        this.metric('firms', 'Active firms', firms, '/admin/brokers', 'Current active broker firms'),
        this.metric('customers', 'Customers', customers, '/admin/users', 'Current active customer accounts'),
        this.metric('inventory', 'Private inventory', inventory, '/admin/inventory', 'Non-archived private ledger records; never a count of public listings'),
        this.metric('listings', 'Public rentals', listings, '/admin/listings?status=ACTIVE', 'Active public rental listings'),
        this.metric('pending', 'Awaiting approval', pending, '/admin/moderation', 'Listings pending Admin review'),
        this.metric('review', 'Sources to review', review, '/admin/inventory', 'Source entries requiring review'),
        this.metric('failed', 'Failed jobs', failed, '/admin/health', 'Current failed jobs'),
      ];
      result.charts = await Promise.all([
        series('User', 'createdAt', Prisma.sql`role='USER' AND "deletedAt" IS NULL`, '/admin/users', 'Customer signups', 'signups'),
        series('Listing', 'publishedAt', Prisma.sql`"deletedAt" IS NULL AND purpose='RENT'`, '/admin/listings', 'First publications', 'publications'),
        series('Enquiry', 'createdAt', Prisma.sql`TRUE`, '/admin/enquiries', 'Enquiries received', 'enquiries'),
      ]);
      result.charts.push(
        this.chart(
          'review',
          'Source review states',
          'donut',
          'current',
          states.map((r) => ({ label: r.reviewState.replace(/_/g, ' '), value: r._count._all, href: '/admin/inventory?reviewState=' + r.reviewState })),
        ),
      );
      result.integrations = integrations
        .filter((i) => ['smtp', 'housing_api', 'whatsapp_platform', 'openrouter'].includes(i.key))
        .map((i) => ({
          key: i.key,
          name: INTEGRATIONS.find((def) => def.key === i.key)?.name ?? i.key,
          configured: i.configured,
          tested: i.lastTestOk === true,
        }));
    } else if (role === 'broker') {
      if (!user.orgId) throw new ForbiddenException('Firm membership required');
      const org = user.orgId;
      const assigned = user.role === 'BROKER_AGENT' ? { assignedToId: user.id } : {};
      const policies = await this.modules.all();
      const on = (key: string) =>
        policies[key]?.state === 'ACTIVE' &&
        policies[key].roles.some((role) => role === user.role) &&
        (!user.delegatedActor || user.delegatedPermissions?.includes(key + ':view')) &&
        (!user.rolePermissions || user.rolePermissions.includes(key + ':view'));
      const [availability, sectors, requirements, leads, overdue, visits, sources, stages, pendingReview] = await Promise.all([
        on('inventory')
          ? this.db.inventoryItem.groupBy({
              by: ['availability'],
              where: {
                organizationId: org,
                deletedAt: null,
                ...(user.role === 'BROKER_AGENT' ? { OR: [{ createdById: user.id }, { assignedToId: user.id }] } : {}),
              },
              _count: { _all: true },
            })
          : null,
        on('inventory')
          ? this.db.inventoryItem.groupBy({
              by: ['sector'],
              where: {
                organizationId: org,
                deletedAt: null,
                ...(user.role === 'BROKER_AGENT' ? { OR: [{ createdById: user.id }, { assignedToId: user.id }] } : {}),
              },
              _count: { _all: true },
              orderBy: { _count: { sector: 'desc' } },
              take: 8,
            })
          : null,
        on('leads')
          ? this.db.brokerRequirement.count({
              where: {
                organizationId: org,
                deletedAt: null,
                status: 'OPEN',
                intent: 'DEMAND',
                ...(user.role === 'BROKER_AGENT' ? { OR: [{ createdById: user.id }, { assignedToId: user.id }] } : {}),
              },
            })
          : null,
        on('leads') ? this.db.lead.count({ where: { organizationId: org, ...assigned, deletedAt: null, createdAt: d } }) : null,
        on('leads')
          ? this.db.followUp.count({
              where: { organizationId: org, ...assigned, lead: liveTaskLeadWhere(org, user), status: 'PENDING', dueAt: { lt: new Date() } },
            })
          : null,
        on('leads')
          ? this.db.siteVisit.count({
              where: { organizationId: org, ...assigned, lead: liveTaskLeadWhere(org, user), status: { in: ['SCHEDULED', 'CONFIRMED'] }, scheduledAt: d },
            })
          : null,
        on('leads')
          ? this.db.lead.groupBy({ by: ['source'], where: { organizationId: org, ...assigned, deletedAt: null, createdAt: d }, _count: { _all: true } })
          : null,
        on('leads') ? this.db.lead.groupBy({ by: ['stage'], where: { organizationId: org, ...assigned, deletedAt: null }, _count: { _all: true } }) : null,
        on('inbox')
          ? this.db.sourceEntry.count({
              where: { batch: { organizationId: org, ...(user.role === 'BROKER_AGENT' ? { createdById: user.id } : {}) }, reviewState: 'NEEDS_REVIEW' },
            })
          : null,
      ]);
      const periodHref = '/broker/leads?' + new URLSearchParams({ from: p.from, to: p.to });
      const n = (key: string) => (availability ? (availability.find((r) => r.availability === key)?._count._all ?? 0) : null);
      if (user.role === 'BROKER_AGENT') {
        const monthPeriod = dashboardMonthPeriod(new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10));
        const month = monthPeriod.month;
        const monthHref =
          '/broker/leads?' + new URLSearchParams({ from: month + '-01', to: new Date(monthPeriod.end.getTime() - 1 + 330 * 60000).toISOString().slice(0, 10) });
        const monthly = { gte: monthPeriod.start, lt: monthPeriod.end };
        const own = { organizationId: org, assignedToId: user.id, deletedAt: null };
        const [activeLeads, wonDeals, wonMonth, leadsMonth, targetSetting, response] = await Promise.all([
          this.db.lead.count({
            where: {
              organizationId: org,
              assignedToId: user.id,
              deletedAt: null,
              stage: { in: ['NEW', 'CONTACTED', 'FOLLOW_UP', 'INTERESTED', 'PHOTOS_SHARED', 'SITE_VISIT', 'SHORTLISTED', 'NEGOTIATION'] },
            },
          }),
          this.db.lead.count({ where: { ...own, stage: 'WON', stageChangedAt: d } }),
          this.db.lead.count({ where: { ...own, stage: 'WON', stageChangedAt: monthly } }),
          this.db.lead.count({ where: { ...own, createdAt: monthly } }),
          this.db.orgSetting.findUnique({ where: { organizationId_key: { organizationId: org, key: 'agent_targets' } } }),
          this.db.$queryRaw<
            { eligible: bigint; met: bigint }[]
          >`SELECT COUNT(*) FILTER (WHERE "firstResponseAt" IS NOT NULL OR "createdAt" <= (NOW() AT TIME ZONE 'UTC') - INTERVAL '15 minutes') AS eligible, COUNT(*) FILTER (WHERE "firstResponseAt" IS NOT NULL AND "firstResponseAt" >= "createdAt" AND "firstResponseAt" <= "createdAt" + INTERVAL '15 minutes') AS met FROM "Lead" WHERE "organizationId"=${org} AND "assignedToId"=${user.id} AND "deletedAt" IS NULL AND "createdAt">=${p.start} AND "createdAt"<${p.end}`,
        ]);
        const targets = agentTargets((targetSetting?.value as Record<string, unknown> | null)?.[user.id]);
        const eligible = Number(response[0]?.eligible ?? 0);
        const sla = eligible ? `${Math.round((Number(response[0]?.met ?? 0) / eligible) * 100)}%` : null;
        result.metrics = [
          this.metric(
            'myActiveLeads',
            'My active leads',
            activeLeads,
            '/broker/leads?stage=NEW,CONTACTED,FOLLOW_UP,INTERESTED,PHOTOS_SHARED,SITE_VISIT,SHORTLISTED,NEGOTIATION',
            'Assigned open leads in active pipeline',
          ),
          this.metric('newLeads', 'New assigned leads', leads, periodHref, 'Leads assigned to you in selected period'),
          this.metric('overdue', 'Overdue follow-ups', overdue, '/broker/follow-ups', 'Pending follow-ups due before now'),
          this.metric('visits', 'My site visits', visits, '/broker/visits', 'Scheduled/confirmed visits for your leads'),
          this.metric(
            'wonDeals',
            'Won leads',
            on('leads') ? wonDeals : null,
            periodHref + '&stage=WON&dateField=stageChangedAt',
            'Assigned leads marked Won in the selected period',
          ),
          this.metric(
            'targetLeads',
            'Leads target (monthly)',
            targets.monthlyLeads === undefined ? 'Not set' : targets.monthlyLeads === 0 ? 'No monthly target' : `${leadsMonth}/${targets.monthlyLeads}`,
            monthHref,
            `New assigned leads in ${month}; target configured by your firm Admin`,
          ),
          this.metric(
            'targetDeals',
            'Won leads target (monthly)',
            targets.monthlyDeals === undefined ? 'Not set' : targets.monthlyDeals === 0 ? 'No monthly target' : `${wonMonth}/${targets.monthlyDeals}`,
            monthHref + '&stage=WON&dateField=stageChangedAt',
            `Assigned leads marked Won in ${month}; target configured by your firm Admin`,
          ),
          this.metric(
            'slaHealth',
            'First response SLA',
            on('leads') ? sla : null,
            periodHref + '&responseSla=eligible',
            eligible ? 'Eligible leads answered within 15 minutes; unanswered overdue leads count as missed' : 'No eligible leads in the selected period',
          ),
        ];
        if (on('leads'))
          result.charts.push(
            await series(
              'Lead',
              'createdAt',
              Prisma.sql`"organizationId"=${org} AND "deletedAt" IS NULL AND "assignedToId"=${user.id}`,
              '/broker/leads',
              'My assigned leads',
              'leads',
            ),
          );
        if (stages)
          result.charts.push(
            this.chart(
              'pipeline',
              'My lead pipeline',
              'bar',
              'current',
              stages.map((r) => ({ label: r.stage.replace(/_/g, ' '), value: r._count._all, href: '/broker/leads?stage=' + r.stage })),
            ),
          );
        if (sources)
          result.charts.push(
            this.chart(
              'sources',
              'My lead sources',
              'bar',
              'period',
              sources.map((r) => ({ label: r.source.replace(/_/g, ' '), value: r._count._all, href: '/broker/leads?source=' + r.source })),
            ),
          );
      } else {
        result.metrics = [
          this.metric(
            'inventory',
            'Inventory records',
            availability?.reduce((s, r) => s + r._count._all, 0) ?? null,
            '/broker/inventory',
            'Current non-archived ledger records',
          ),
          this.metric(
            'available',
            'Available properties',
            n('AVAILABLE'),
            '/broker/inventory?availability=AVAILABLE',
            'Current records with explicitly confirmed availability',
          ),
          this.metric('unknown', 'Availability to check', n('UNKNOWN'), '/broker/inventory?availability=UNKNOWN', 'Current records with unknown availability'),
          this.metric('requirements', 'Open requirements', requirements, '/broker/leads/requirements', 'Current open client requirements'),
          this.metric('newLeads', 'New leads', leads, periodHref, 'Leads created in the selected period'),
          this.metric('overdue', 'Overdue follow-ups', overdue, '/broker/follow-ups', 'Pending follow-ups due before now'),
          this.metric('visits', 'Planned visits', visits, '/broker/visits', 'Scheduled/confirmed visits within the selected period'),
          this.metric('sourceReviews', 'Sources to review', pendingReview, '/broker/imports', 'Current source entries awaiting your review'),
        ];
        if (on('leads'))
          result.charts.push(
            await series('Lead', 'createdAt', Prisma.sql`"organizationId"=${org} AND "deletedAt" IS NULL`, '/broker/leads', 'New leads', 'leads'),
          );
        if (!user.delegatedActor && on('consumer'))
          result.charts.push(await series('Enquiry', 'createdAt', Prisma.sql`"organizationId"=${org}`, '/broker/leads', 'Rental enquiries', 'enquiries'));
        if (availability)
          result.charts.push(
            this.chart(
              'availability',
              'Inventory availability',
              'donut',
              'current',
              availability.map((r) => ({
                label: r.availability.replace(/_/g, ' '),
                value: r._count._all,
                href: '/broker/inventory?availability=' + r.availability,
              })),
            ),
          );
        if (sectors)
          result.charts.push(
            this.chart(
              'localities',
              'Inventory by locality',
              'bar',
              'current',
              sectors.map((r) => ({
                label: r.sector ?? 'Not recorded',
                value: r._count._all,
                href: '/broker/inventory?sector=' + encodeURIComponent(r.sector ?? ''),
              })),
            ),
          );
        if (sources)
          result.charts.push(
            this.chart(
              'sources',
              'Lead sources',
              'bar',
              'period',
              sources.map((r) => ({ label: r.source.replace(/_/g, ' '), value: r._count._all, href: '/broker/leads?source=' + r.source })),
            ),
          );
        if (stages)
          result.charts.push(
            this.chart(
              'pipeline',
              'Current pipeline',
              'bar',
              'current',
              stages.map((r) => ({ label: r.stage.replace(/_/g, ' '), value: r._count._all, href: '/broker/leads?stage=' + r.stage })),
            ),
          );
      }
    } else {
      const [saved, searches, enquiries, visits, states] = await Promise.all([
        this.db.savedListing.count({ where: { userId: user.id, listing: { status: 'ACTIVE', deletedAt: null } } }),
        this.db.savedSearch.count({ where: { userId: user.id } }),
        this.db.enquiry.count({ where: { userId: user.id, createdAt: d } }),
        this.db.siteVisit.count({ where: { tenantUserId: user.id, status: { in: ['SCHEDULED', 'CONFIRMED'] }, scheduledAt: { gte: new Date() } } }),
        this.db.siteVisit.groupBy({ by: ['status'], where: { tenantUserId: user.id, scheduledAt: d }, _count: { _all: true } }),
      ]);
      result.metrics = [
        this.metric('saved', 'Saved rentals', saved, '/user/account/saved', 'Your saved listings still active'),
        this.metric('searches', 'Saved searches', searches, '/user/account/searches', 'Your saved searches'),
        this.metric('enquiries', 'Enquiries sent', enquiries, '/user/account/enquiries', 'Your enquiries within the selected period'),
        this.metric('visits', 'Upcoming visits', visits, '/user/account/visits', 'Your future scheduled or confirmed visits'),
      ];
      result.charts = [
        await series('Enquiry', 'createdAt', Prisma.sql`"userId"=${user.id}`, '/user/account/enquiries', 'Your enquiries', 'enquiries'),
        this.chart(
          'visits',
          'Your visit activity',
          'bar',
          'period',
          states.map((r) => ({ label: r.status.replace(/_/g, ' '), value: r._count._all, href: '/user/account/visits?status=' + r.status })),
        ),
      ];
    }
    const base = role === 'admin' ? '/admin' : role === 'broker' ? '/broker' : '/user/account';
    for (const chart of result.charts)
      for (const point of chart.points) {
        const from = chart.kind === 'line' ? point.label : p.from,
          to = chart.kind === 'line' ? point.label : p.to;
        point.href = base + '/activity?' + new URLSearchParams({ chart: chart.key, value: point.label, from, to });
      }
    return result;
  }
  async records(role: DashboardData['role'], q: DashboardQuery, user: RequestUser, chart: string, value: string, page = 1) {
    let period: ReturnType<typeof dashboardPeriod>;
    try {
      period = dashboardPeriod(q);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const date = { gte: period.start, lt: period.end };
    const skip = (page - 1) * 30;
    const paging = { take: 30, skip };
    const group = value.replace(/ /g, '_');
    if (
      (chart === 'sources' && !Object.values(LeadSource).includes(group as LeadSource)) ||
      (chart === 'pipeline' && !Object.values(LeadStage).includes(group as LeadStage)) ||
      (chart === 'visits' && !Object.values(VisitStatus).includes(group as VisitStatus))
    )
      throw new BadRequestException('Invalid category');
    if (role === 'broker') {
      if (!user.orgId) throw new ForbiddenException('Firm membership required');
      if (['availability', 'localities'].includes(chart)) {
        await this.modules.assertPath('/inventory', user.role);
        const where: Prisma.InventoryItemWhereInput = {
          organizationId: user.orgId,
          deletedAt: null,
          ...(chart === 'availability' ? { availability: group } : { sector: value === 'Not recorded' ? null : value }),
        };
        const [rows, total] = await Promise.all([
          this.db.inventoryItem.findMany({
            where,
            ...paging,
            orderBy: { createdAt: 'desc' },
            select: { id: true, houseNo: true, sector: true, createdAt: true, availability: true },
          }),
          this.db.inventoryItem.count({ where }),
        ]);
        const fullIds =
          user.role === 'BROKER_AGENT'
            ? new Set(
                (
                  await this.db.inventoryItem.findMany({
                    where: { id: { in: rows.map((row) => row.id) }, organizationId: user.orgId, deletedAt: null, ...inventoryDetailScope(user.id) },
                    select: { id: true },
                  })
                ).map((row) => row.id),
              )
            : new Set(rows.map((row) => row.id));
        return {
          total,
          page,
          items: rows.map((r) => ({
            id: r.id,
            label: fullIds.has(r.id) ? 'House ' + (r.houseNo ?? 'not recorded') : r.sector || 'Property',
            detail: [r.sector, r.availability].filter(Boolean).join(' · '),
            at: r.createdAt,
            href: '/broker/inventory/' + r.id,
          })),
        };
      }
      if (['leads', 'sources', 'pipeline'].includes(chart)) {
        await this.modules.assertPath('/leads', user.role);
        const where: Prisma.LeadWhereInput = {
          organizationId: user.orgId,
          ...(user.role === 'BROKER_AGENT' ? { assignedToId: user.id } : {}),
          deletedAt: null,
          ...(chart !== 'pipeline' ? { createdAt: date } : {}),
          ...(chart === 'sources' ? { source: group as any } : {}),
          ...(chart === 'pipeline' ? { stage: group as any } : {}),
        };
        const [rows, total] = await Promise.all([
          this.db.lead.findMany({
            where,
            ...paging,
            orderBy: { createdAt: 'desc' },
            select: { id: true, name: true, stage: true, source: true, createdAt: true },
          }),
          this.db.lead.count({ where }),
        ]);
        return {
          total,
          page,
          items: rows.map((r) => ({ id: r.id, label: r.name, detail: r.source + ' · ' + r.stage, at: r.createdAt, href: '/broker/leads/' + r.id })),
        };
      }
    }
    if (role === 'admin' && chart === 'signups') {
      const where: Prisma.UserWhereInput = { role: 'USER', deletedAt: null, createdAt: date };
      const [rows, total] = await Promise.all([
        this.db.user.findMany({ where, ...paging, orderBy: { createdAt: 'desc' }, select: { id: true, name: true, email: true, createdAt: true } }),
        this.db.user.count({ where }),
      ]);
      return {
        total,
        page,
        items: rows.map((r) => ({ id: r.id, label: r.name, detail: r.email, at: r.createdAt, href: '/admin/users?q=' + encodeURIComponent(r.email) })),
      };
    }
    if (role === 'admin' && chart === 'publications') {
      const where: Prisma.ListingWhereInput = { deletedAt: null, purpose: 'RENT', publishedAt: date };
      const [rows, total] = await Promise.all([
        this.db.listing.findMany({
          where,
          ...paging,
          orderBy: { publishedAt: 'desc' },
          select: { id: true, title: true, slug: true, status: true, publishedAt: true },
        }),
        this.db.listing.count({ where }),
      ]);
      return {
        total,
        page,
        items: rows.map((r) => ({ id: r.id, label: r.title, detail: r.status, at: r.publishedAt, href: '/admin/listings?q=' + encodeURIComponent(r.slug) })),
      };
    }
    if (role === 'admin' && chart === 'review') {
      const where: Prisma.SourceEntryWhereInput = { reviewState: group };
      const [rows, total] = await Promise.all([
        this.db.sourceEntry.findMany({
          where,
          ...paging,
          orderBy: { createdAt: 'desc' },
          select: { id: true, pageNo: true, reviewState: true, batchId: true, createdAt: true },
        }),
        this.db.sourceEntry.count({ where }),
      ]);
      return {
        total,
        page,
        items: rows.map((r) => ({
          id: r.id,
          label: 'Source entry' + (r.pageNo ? ' · Page ' + r.pageNo : ''),
          detail: r.reviewState,
          at: r.createdAt,
          href: '/admin/inventory',
        })),
      };
    }
    if (chart === 'enquiries') {
      if (role === 'broker' && user.role === 'BROKER_AGENT') throw new ForbiddenException('Use your assigned leads');
      const where: Prisma.EnquiryWhereInput = {
        createdAt: date,
        ...(role === 'broker' ? { organizationId: user.orgId! } : role === 'user' ? { userId: user.id } : {}),
      };
      const [rows, total] = await Promise.all([
        this.db.enquiry.findMany({
          where,
          ...paging,
          orderBy: { createdAt: 'desc' },
          select: { id: true, name: true, status: true, createdAt: true, listing: { select: { slug: true, title: true } } },
        }),
        this.db.enquiry.count({ where }),
      ]);
      return {
        total,
        page,
        items: rows.map((r) => ({
          id: r.id,
          label: r.listing?.title ?? 'Property enquiry',
          detail: r.status,
          at: r.createdAt,
          href: role === 'user' ? '/user/account/enquiries' : role === 'broker' ? '/broker/leads' : '/admin/enquiries',
        })),
      };
    }
    if (role === 'user' && chart === 'visits') {
      const where: Prisma.SiteVisitWhereInput = { tenantUserId: user.id, scheduledAt: date, status: group as any };
      const [rows, total] = await Promise.all([
        this.db.siteVisit.findMany({
          where,
          ...paging,
          orderBy: { scheduledAt: 'desc' },
          select: { id: true, address: true, status: true, scheduledAt: true },
        }),
        this.db.siteVisit.count({ where }),
      ]);
      return {
        total,
        page,
        items: rows.map((r) => ({ id: r.id, label: r.address ?? 'Site visit', detail: r.status, at: r.scheduledAt, href: '/user/account/visits' })),
      };
    }
    throw new BadRequestException('Unknown chart');
  }
}
