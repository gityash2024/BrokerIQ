import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { AnalyticsService } from '../src/modules/insights/analytics.service';
import type { RequestUser } from '../src/common/decorators';

/** Isolated PostgreSQL evidence: source totals and drill-downs must agree without exposing private record text. */
describe('Analytics scoped data (PostgreSQL)', () => {
  const db = new PrismaService();
  const service = new AnalyticsService(db);
  const uid = randomUUID();
  const range = { from: '2026-12-01', to: '2026-12-02' };
  let orgId: string, otherOrgId: string, admin: RequestUser, agent: RequestUser, second: RequestUser, foreign: RequestUser;
  let liveLead: string, deletedLead: string, otherLead: string;
  const at = new Date('2026-11-30T18:30:00.000Z');
  beforeAll(async () => {
    orgId = (await db.organization.create({ data: { name: 'Analytics isolated records', slug: `analytics-${uid}` } })).id;
    otherOrgId = (await db.organization.create({ data: { name: 'Separate analytics scope', slug: `analytics-other-${uid}` } })).id;
    const member = async (name: string, role: 'BROKER_ADMIN' | 'BROKER_AGENT', firm = orgId): Promise<RequestUser> => {
      const row = await db.user.create({ data: { name, email: `${name}.${uid}@e2e.test`, role, organizationId: firm } });
      return { id: row.id, role: row.role, email: row.email, orgId: firm };
    };
    admin = await member('Analytics admin', 'BROKER_ADMIN');
    agent = await member('Analytics agent', 'BROKER_AGENT');
    second = await member('Second agent', 'BROKER_AGENT');
    foreign = await member('Foreign agent', 'BROKER_AGENT', otherOrgId);
    const lead = async (suffix: string, assignedToId: string | null, extra: object = {}, organizationId = orgId) =>
      db.lead.create({
        data: {
          organizationId,
          name: `Private client ${suffix}`,
          phone: `private-${uid}-${suffix}`,
          assignedToId,
          source: 'MANUAL',
          stage: 'WON',
          notes: 'private owner phone or address',
          createdAt: at,
          ...extra,
        },
      });
    liveLead = (await lead('live', agent.id, { firstResponseAt: at })).id;
    deletedLead = (await lead('deleted', agent.id, { deletedAt: new Date(), firstResponseAt: new Date(at.getTime() + 60_000) })).id;
    otherLead = (await lead('other', second.id, { stage: 'NEW', source: 'HOUSING', firstResponseAt: new Date(at.getTime() - 1) })).id;
    await lead('unassigned', null, { stage: 'CONTACTED', createdAt: new Date('2026-12-01T18:29:59.999Z') });
    await lead('nextday', null, { stage: 'NEW', createdAt: new Date('2026-12-01T18:30:00.000Z') });
    await lead('foreign', foreign.id, {}, otherOrgId);
    await db.siteVisit.createMany({
      data: [
        { organizationId: orgId, leadId: liveLead, assignedToId: agent.id, scheduledAt: at, status: 'COMPLETED' },
        { organizationId: orgId, leadId: otherLead, assignedToId: second.id, scheduledAt: at, status: 'COMPLETED' },
        { organizationId: orgId, leadId: liveLead, assignedToId: second.id, scheduledAt: at, status: 'CONFIRMED' },
        { organizationId: orgId, leadId: deletedLead, assignedToId: agent.id, scheduledAt: at, status: 'COMPLETED' },
      ],
    });
    await db.followUp.createMany({
      data: [
        { organizationId: orgId, leadId: liveLead, assignedToId: agent.id, dueAt: at, status: 'PENDING' },
        { organizationId: orgId, leadId: otherLead, assignedToId: second.id, dueAt: at, status: 'DONE' },
        { organizationId: orgId, leadId: liveLead, assignedToId: second.id, dueAt: at, status: 'PENDING' },
        { organizationId: orgId, leadId: deletedLead, assignedToId: agent.id, dueAt: at, status: 'PENDING' },
      ],
    });
    await db.deal.createMany({
      data: [
        {
          organizationId: orgId,
          leadId: liveLead,
          agentId: agent.id,
          title: 'private deal title',
          dealValue: 5000,
          commissionAmount: 500,
          commissionReceived: 100,
          status: 'CLOSED',
          closedAt: at,
        },
        {
          organizationId: orgId,
          leadId: deletedLead,
          agentId: agent.id,
          title: 'financial history',
          dealValue: 1000,
          commissionAmount: 100,
          commissionReceived: 20,
          status: 'CLOSED',
          closedAt: at,
        },
        {
          organizationId: orgId,
          leadId: liveLead,
          agentId: second.id,
          title: 'other agent deal',
          dealValue: 2000,
          commissionAmount: 200,
          status: 'CLOSED',
          closedAt: at,
        },
      ],
    });
    const invoice = async (
      number: string,
      total: number,
      paidAmount: number,
      status: 'SENT' | 'PAID' | 'DRAFT' | 'CANCELLED',
      createdById = agent.id,
      leadId: string | null = liveLead,
    ) =>
      db.clientInvoice.create({
        data: {
          organizationId: orgId,
          number,
          clientName: 'Private invoice contact',
          clientPhone: 'private-phone',
          items: [{ description: 'private address' }],
          subtotal: total,
          total,
          paidAmount,
          status,
          createdById,
          leadId,
          publicToken: randomUUID(),
          dueDate: at,
          createdAt: at,
        },
      });
    await invoice('PARTIAL', 1000, 250, 'SENT');
    await invoice('PAID', 1000, 1000, 'PAID');
    await invoice('DRAFT', 5000, 0, 'DRAFT');
    await invoice('CANCELLED', 5000, 0, 'CANCELLED');
    await invoice('SECOND', 400, 100, 'SENT', second.id, otherLead);
    await invoice('DELETED', 700, 0, 'SENT', agent.id, deletedLead);
    await db.inventoryItem.createMany({
      data: [
        {
          organizationId: orgId,
          createdById: agent.id,
          assignedToId: agent.id,
          ownerName: 'private-owner',
          houseNo: 'private-house',
          availability: 'AVAILABLE',
          createdAt: at,
        },
        { organizationId: orgId, createdById: second.id, assignedToId: second.id, availability: 'UNKNOWN', createdAt: at },
      ],
    });
  });
  afterAll(async () => {
    // These deliberately overdue analytics fixtures must not become eligible
    // inputs for another suite's global invoice-reminder worker.
    await db.clientInvoice.updateMany({ where: { organizationId: orgId }, data: { dueDate: null } });
    await db.$disconnect();
  });

  it('keeps assigned listing counters visible but hides private slugs and navigation while a Half grant is effective', async () => {
    const locality = await db.locality.findFirstOrThrow();
    const listing = await db.listing.create({
      data: {
        organizationId: orgId,
        postedById: second.id,
        postedByType: 'BROKER',
        title: 'Private unit 813 owner contact',
        slug: `private-unit-813-${uid}`,
        purpose: 'RENT',
        category: 'RESIDENTIAL',
        propertyType: 'APARTMENT',
        localityId: locality.id,
        price: 30000,
        status: 'ACTIVE',
      },
    });
    const origin = await db.inventoryItem.create({
      data: {
        organizationId: orgId,
        createdById: second.id,
        assignedToId: agent.id,
        publishedListingId: listing.id,
        houseNo: '813',
        availability: 'AVAILABLE',
      },
    });
    let delegationId: string | undefined;
    try {
      await db.inventoryDetailAccess.create({
        data: { inventoryId: origin.id, agentId: agent.id, status: 'APPROVED', accessMode: 'HALF', expiresAt: new Date(Date.now() + 3600000) },
      });
      const half = (await service.summary(agent, range)).topListings.find((row) => row.id === listing.id);
      expect(half).toMatchObject({ slug: '', detailsRestricted: true, title: `#${listing.refNo}` });
      expect(JSON.stringify(half)).not.toContain('private-unit-813');
      expect(JSON.stringify(half)).not.toContain('owner contact');
      await db.inventoryDetailAccess.update({ where: { inventoryId_agentId: { inventoryId: origin.id, agentId: agent.id } }, data: { accessMode: 'FULL' } });
      expect((await service.summary(agent, range)).topListings.find((row) => row.id === listing.id)).toMatchObject({
        slug: listing.id,
        detailsRestricted: false,
      });
      await db.inventoryDetailAccess.update({ where: { inventoryId_agentId: { inventoryId: origin.id, agentId: agent.id } }, data: { accessMode: 'HALF' } });
      const delegation = await db.inventorySectorDelegation.create({
        data: {
          batchId: randomUUID(),
          organizationId: orgId,
          agentId: agent.id,
          reviewedById: admin.id,
          sector: 'Sector 46',
          selectionVersion: 'reviewed-test-snapshot',
          expiresAt: new Date(Date.now() + 3600000),
          items: { create: { inventoryId: origin.id, inventoryRevision: 1 } },
        },
      });
      delegationId = delegation.id;
      expect((await service.summary(agent, range)).topListings.find((row) => row.id === listing.id)).toMatchObject({
        slug: listing.id,
        detailsRestricted: false,
      });
      await db.inventorySectorDelegation.update({ where: { id: delegation.id }, data: { revokedAt: new Date() } });
      expect((await service.summary(agent, range)).topListings.find((row) => row.id === listing.id)).toMatchObject({ slug: '', detailsRestricted: true });
      expect((await service.summary(foreign, range)).topListings.some((row) => row.id === listing.id)).toBe(false);
    } finally {
      if (delegationId) await db.inventorySectorDelegation.delete({ where: { id: delegationId } });
      await db.inventoryItem.delete({ where: { id: origin.id } });
      await db.listing.delete({ where: { id: listing.id } });
    }
  });

  it('uses one live-lead cohort for totals/source/stage/daily/agent conversion, including IST boundaries and zero response', async () => {
    const r = await service.summary(admin, range);
    expect(r.totals).toMatchObject({ leads: 4, won: 1, assigned: 2, unassigned: 2, responses: 1, medianFirstResponseMin: 0, avgFirstResponseMin: 0 });
    expect(r.bySource.reduce((n, s) => n + s.total, 0)).toBe(r.totals.leads);
    expect(r.byStage.reduce((n, s) => n + s.count, 0)).toBe(r.totals.leads);
    expect(r.daily.map((d) => d.count)).toEqual([3, 1]);
    expect(r.agents.find((a) => a.id === agent.id)).toMatchObject({ leads: 1, won: 1 });
    expect(r.agents.every((a) => a.won <= a.leads)).toBe(true);
    const list = await service.records(admin, { ...range, kind: 'leads', pageSize: 2 });
    expect(list.total).toBe(4);
    expect(list.items).toHaveLength(2);
    expect(list.totalPages).toBe(2);
    expect(JSON.stringify(list)).not.toMatch(/Private client|private owner|private-/);
  });
  it('matches the canonical Agent lead/task/deal/invoice scopes, preserving deleted-lead financial history', async () => {
    const r = await service.summary(agent, range);
    expect(r.scope).toBe('OWN');
    expect(r.totals.leads).toBe(1);
    expect(r.visits).toEqual([{ status: 'COMPLETED', count: 1 }]);
    expect(r.followUps).toEqual([{ status: 'PENDING', count: 1 }]);
    expect(r.deals).toMatchObject({ count: 2, commission: 600, received: 120, pending: 480 });
    expect(r.invoices).toMatchObject({ count: 2, total: 2000, received: 1250, outstanding: 750, overdue: 750, overdueCount: 1 });
    expect(r.inventory).toEqual([{ status: 'AVAILABLE', count: 1 }]);
    for (const kind of ['visits', 'followUps', 'deals', 'invoices'] as const) {
      const rows = await service.records(agent, { ...range, kind });
      const expected = kind === 'deals' ? 2 : kind === 'invoices' ? 2 : 1;
      expect(rows.total).toBe(expected);
      expect(JSON.stringify(rows)).not.toMatch(/Private invoice|private address|private deal title/);
    }
  });
  it('filters source/stage/agent without expanding record visibility or leaking another firm', async () => {
    const r = await service.summary(admin, { ...range, source: 'HOUSING', agentId: second.id });
    expect(r.totals).toMatchObject({ leads: 1, won: 0, conversionRate: 0 });
    expect((await service.records(admin, { ...range, kind: 'leads', source: 'HOUSING' })).total).toBe(1);
    expect((await service.records(admin, { ...range, kind: 'leads', status: 'UNASSIGNED' })).total).toBe(2);
    expect((await service.records(admin, { ...range, kind: 'leads', status: 'ASSIGNED' })).total).toBe(2);
    await expect(service.summary(agent, { ...range, agentId: second.id })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.summary(admin, { ...range, agentId: foreign.id })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.records(admin, { ...range, kind: 'leads', status: 'invalid' })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('does not query or expose modules without their view grants after delegated role normalization', async () => {
    const restricted = { ...admin, delegatedActor: true, delegatedPermissions: ['reports:view', 'leads:view'] };
    const r = await service.summary(restricted, range);
    expect(r.permissions).toEqual({ leads: true, inventory: false, deals: false, team: false });
    expect(r.inventory).toEqual([]);
    expect(r.deals.count).toBe(0);
    expect(r.invoices.count).toBe(0);
    expect(r.agents).toEqual([]);
    expect(r.topListings).toEqual([]);
    await expect(service.records(restricted, { ...range, kind: 'invoices' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.summary(restricted, { ...range, agentId: agent.id })).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('pages legacy percentage-only commission with paise rounding and preserves explicit zero, source scope and stored history', async () => {
    const firm = (await db.organization.create({ data: { name: 'Legacy commission scoped fixture', slug: `analytics-legacy-${uid}` } })).id;
    const member = await db.user.create({
      data: { name: 'Legacy commission agent', email: `legacy.${uid}@e2e.test`, role: 'BROKER_AGENT', organizationId: firm },
    });
    const legacyLead = await db.lead.create({
      data: { organizationId: firm, name: 'Legacy private client', phone: `legacy-${uid}`, assignedToId: member.id, source: 'MANUAL', createdAt: at },
    });
    const base = {
      organizationId: firm,
      leadId: legacyLead.id,
      agentId: member.id,
      title: 'Private legacy title',
      status: 'CLOSED' as const,
      closedAt: at,
      commissionReceived: 0,
    };
    await db.deal.createMany({
      data: [
        ...Array.from({ length: 251 }, () => ({ ...base, dealValue: 1000.24, commissionPct: 2.5, commissionAmount: null })),
        { ...base, dealValue: 1000, commissionPct: 2.5, commissionAmount: 0 },
        { ...base, dealValue: 200, commissionPct: null, commissionAmount: null },
        { ...base, agentId: second.id, dealValue: 999999, commissionPct: 99, commissionAmount: null },
      ],
    });
    const actor = { id: member.id, role: 'BROKER_AGENT' as const, email: member.email, orgId: firm };
    const summary = await service.summary(actor, range);
    expect(summary.deals).toMatchObject({ count: 253, commission: 6277.51, received: 0, pending: 6277.51 });
    expect((await service.summary(actor, { ...range, source: 'HOUSING' })).deals.commission).toBe(0);
    const records = await service.records(actor, { ...range, kind: 'deals', pageSize: 50 });
    expect(records.total).toBe(253);
    expect(records.items.every((row) => row.amount === 25.01 || row.amount === 0)).toBe(true);
    expect(await db.deal.count({ where: { organizationId: firm, agentId: member.id, commissionAmount: null, commissionPct: 2.5 } })).toBe(251);
  });
});
