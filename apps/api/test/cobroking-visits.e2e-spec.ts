import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { CoBrokingNetworksService } from '../src/modules/cobroking/cobroking-networks.service';
import { CoBrokingService } from '../src/modules/cobroking/cobroking.service';
import { CoBrokingVisitsService } from '../src/modules/cobroking/cobroking-visits.service';
import { ModulesService } from '../src/core/features/modules.service';
import { NotificationsService } from '../src/core/notifications/notifications.service';
import type { RequestUser } from '../src/common/decorators';
describe('Co-broking visits require both firms agreement before dispatch', () => {
  let app: INestApplication,
    db: PrismaService,
    svc: CoBrokingVisitsService,
    net: CoBrokingNetworksService,
    co: CoBrokingService,
    owner: RequestUser,
    buyer: RequestUser,
    agent: RequestUser,
    foreign: RequestUser,
    networkId: string,
    localityId: string;
  const stamp = randomUUID();
  let phone = 100;
  beforeAll(async () => {
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    svc = app.get(CoBrokingVisitsService);
    net = app.get(CoBrokingNetworksService);
    co = app.get(CoBrokingService);
    jest.spyOn(app.get(NotificationsService), 'notifyOrg').mockResolvedValue(undefined as never);
    const actors: RequestUser[] = [];
    for (const label of ['owner', 'buyer', 'foreign']) {
      const org = await db.organization.create({ data: { name: 'Visit workflow QA ' + label, slug: 'visit-' + label + '-' + stamp, onboarded: true } }),
        u = await db.user.create({ data: { name: label, email: label + '-visit-' + stamp + '@e2e.test', role: 'BROKER_ADMIN', organizationId: org.id } });
      actors.push({ id: u.id, role: u.role, orgId: org.id, email: u.email! });
    }
    [owner, buyer, foreign] = actors;
    const u = await db.user.create({
      data: { name: 'Visit Agent', email: 'agent-visit-' + stamp + '@e2e.test', role: 'BROKER_AGENT', organizationId: buyer.orgId },
    });
    agent = { id: u.id, role: u.role, orgId: u.organizationId, email: u.email! };
    await app.get(ModulesService).save('cobroking', { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] }, { ...owner, role: 'SUPER_ADMIN' });
    await db.featureFlag.upsert({ where: { key: 'cobroking' }, create: { key: 'cobroking', enabled: true }, update: { enabled: true } });
    networkId = (await net.create(owner, 'Visit workflow QA')).id;
    const org = await db.organization.findUniqueOrThrow({ where: { id: buyer.orgId! } });
    await net.invite(owner, networkId, org.slug);
    await net.membership(buyer, networkId, 'accept');
    localityId = (await db.locality.findFirstOrThrow()).id;
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });
  async function fixture(actor: RequestUser = buyer) {
    const listing = await db.listing.create({
        data: {
          slug: 'visit-listing-' + randomUUID(),
          title: 'PRIVATE OWNER EXACT HOUSE',
          contactPhone: '9700001122',
          address: 'PRIVATE EXACT UNIT',
          organizationId: owner.orgId,
          postedById: owner.id,
          postedByType: 'BROKER',
          localityId,
          purpose: 'RENT',
          category: 'RESIDENTIAL',
          propertyType: 'APARTMENT',
          price: 45000,
          status: 'ACTIVE',
          coBroking: true,
        },
      }),
      lead = await db.lead.create({
        data: { organizationId: buyer.orgId!, name: 'PRIVATE CLIENT', phone: '9710' + String(++phone).padStart(6, '0'), assignedToId: actor.id },
      });
    const sub = await net.submit(owner, networkId, listing.id);
    await net.review(owner, networkId, sub.id, 'approve');
    const r = await co.request(buyer, { listingId: listing.id, leadId: lead.id, networkId, sharePct: 40 });
    await co.respond(owner, r.id, 'accept');
    const input = {
      clientMutationId: randomUUID(),
      requestId: r.id,
      leadId: lead.id,
      scheduledAt: new Date(Date.now() + 3 * 3600000).toISOString(),
      durationMinutes: 60,
      priority: 'NORMAL' as const,
      dispatchMode: 'ASSISTED' as const,
      payoutPaise: 150000,
      payerOrgId: buyer.orgId!,
      terms: 'Agreed visit service payout after owner clearance',
      clientContactApproved: true,
    };
    const visit = await svc.create(actor, input);
    return { listing, lead, r, input, visit };
  }
  it('keeps a new visit in Draft with neither firm approval or dispatch due time', async () => {
    const f = await fixture();
    expect(f.visit.state).toBe('DRAFT');
    expect(f.visit.requesterApproved).toBe(false);
    expect(f.visit.propertyApproved).toBe(false);
    expect(f.visit.dueAt).toBeNull();
    const t = JSON.stringify(await svc.detail(owner, f.visit.id));
    expect(t).not.toContain(f.lead.id);
    expect(t).not.toContain(f.lead.phone);
    expect(t).not.toContain('PRIVATE EXACT');
    expect(t).not.toContain('9700001122');
  });
  it('requires two distinct firm approvals and records each once on repeated taps', async () => {
    const f = await fixture();
    const first = await svc.approve(buyer, f.visit.id, 1);
    expect(first.state).toBe('DRAFT');
    expect(first.requesterApproved).toBe(true);
    expect(first.propertyApproved).toBe(false);
    await svc.approve(buyer, f.visit.id, 1);
    const second = await svc.approve(owner, f.visit.id, 1);
    expect(second.state).toBe('READY');
    expect(second.dueAt).toBe(new Date(new Date(f.input.scheduledAt).getTime() - 120 * 60000).toISOString());
    await svc.approve(owner, f.visit.id, 1);
    expect(await db.auditLog.count({ where: { entityId: f.visit.id, action: 'cobroke.visit.terms.approve' } })).toBe(2);
  });
  it('serializes simultaneous approvals without losing either party or creating offers', async () => {
    const f = await fixture();
    await Promise.all([svc.approve(buyer, f.visit.id, 1), svc.approve(owner, f.visit.id, 1)]);
    const row = await db.coBrokeVisit.findUniqueOrThrow({ where: { id: f.visit.id } });
    expect(row.state).toBe('READY');
    expect(row.requesterApprovedById).toBe(buyer.id);
    expect(row.propertyApprovedById).toBe(owner.id);
    expect(await db.coBrokeVisitOffer.count({ where: { visitId: row.id } })).toBe(0);
  });
  it('concurrent creation retries preserve one visit/financial proposal and audit', async () => {
    const f = await fixture(),
      results = await Promise.all(Array.from({ length: 4 }, () => svc.create(buyer, f.input)));
    expect(new Set(results.map((x) => x.id))).toEqual(new Set([f.visit.id]));
    expect(await db.auditLog.count({ where: { entityId: f.visit.id, action: 'cobroke.visit.create' } })).toBe(1);
    await expect(svc.create(buyer, { ...f.input, payoutPaise: 160000 })).rejects.toThrow('another visit');
  });
  it('rejects an unrelated paying firm and another firm’s lead without leaving records', async () => {
    const f = await fixture(),
      count = await db.coBrokeVisit.count({ where: { requestId: f.r.id } });
    await expect(svc.create(buyer, { ...f.input, clientMutationId: randomUUID(), payerOrgId: foreign.orgId! })).rejects.toThrow('participating');
    const lead = await db.lead.create({ data: { organizationId: foreign.orgId!, name: 'Private foreign client', phone: '9720000000' } });
    await expect(svc.create(buyer, { ...f.input, clientMutationId: randomUUID(), leadId: lead.id })).rejects.toThrow();
    expect(await db.coBrokeVisit.count({ where: { requestId: f.r.id } })).toBe(count);
  });
  it('Agent can prepare an assigned-lead draft but cannot approve, revise or cancel financial terms', async () => {
    const f = await fixture(agent);
    for (const action of [
      () => svc.approve({ ...agent, role: 'BROKER_ADMIN' }, f.visit.id, 1),
      () => svc.revise(agent, f.visit.id, 1, { payoutPaise: 20000, payerOrgId: buyer.orgId!, terms: 'changed', clientContactApproved: false }),
      () => svc.cancel(agent, f.visit.id, 'Agent cannot cancel firm terms'),
    ])
      await expect(action()).rejects.toThrow('Broker Admin');
  });
  it('a changed amount/payer invalidates both approvals, old offers and stale editors', async () => {
    const f = await fixture();
    await svc.approve(buyer, f.visit.id, 1);
    await svc.approve(owner, f.visit.id, 1);
    await db.coBrokeVisitOffer.create({
      data: {
        visitId: f.visit.id,
        userId: owner.id,
        organizationId: owner.orgId!,
        visitRevision: 1,
        round: 1,
        termsSnapshot: { payoutPaise: 150000, payerOrgId: buyer.orgId! },
        expiresAt: new Date(Date.now() + 120000),
      },
    });
    const next = await svc.revise(owner, f.visit.id, 1, {
      payoutPaise: 200000,
      payerOrgId: owner.orgId!,
      terms: 'New reviewed proposal',
      clientContactApproved: false,
    });
    expect(next.revision).toBe(2);
    expect(next.state).toBe('DRAFT');
    expect(next.requesterApproved || next.propertyApproved).toBe(false);
    expect((await db.coBrokeVisitOffer.findFirstOrThrow({ where: { visitId: f.visit.id } })).state).toBe('CANCELLED');
    await expect(svc.approve(buyer, f.visit.id, 1)).rejects.toThrow('Terms changed');
  });
  it('revoked approval authority cannot be reused by the other firm', async () => {
    const f = await fixture();
    await svc.approve(buyer, f.visit.id, 1);
    await db.user.update({ where: { id: buyer.id }, data: { delegatedPermissions: ['$role-permissions', 'cobroking:view'] } });
    try {
      await expect(svc.approve(owner, f.visit.id, 1)).rejects.toThrow('permission');
      expect((await db.coBrokeVisit.findUniqueOrThrow({ where: { id: f.visit.id } })).state).toBe('DRAFT');
    } finally {
      await db.user.update({ where: { id: buyer.id }, data: { delegatedPermissions: [] } });
    }
  });
  it('rescheduling invalidates accepted and pending offer revisions while preserving their snapshots', async () => {
    const f = await fixture();
    await svc.approve(buyer, f.visit.id, 1);
    await svc.approve(owner, f.visit.id, 1);
    const offer = await db.coBrokeVisitOffer.create({
      data: {
        visitId: f.visit.id,
        userId: owner.id,
        organizationId: owner.orgId!,
        visitRevision: 1,
        round: 1,
        state: 'ACCEPTED',
        acceptedAt: new Date(),
        termsSnapshot: { payoutPaise: 150000 },
        expiresAt: new Date(Date.now() + 120000),
      },
    });
    await db.coBrokeVisit.update({
      where: { id: f.visit.id },
      data: { state: 'ACCEPTED', acceptedUserId: owner.id, acceptedOrgId: owner.orgId, acceptedAt: new Date() },
    });
    const next = await svc.reschedule(buyer, f.visit.id, 1, new Date(Date.now() + 4 * 3600000).toISOString(), 'URGENT');
    expect(next.revision).toBe(2);
    expect(next.acceptedUserId).toBeNull();
    expect(next.state).toBe('READY');
    const retained = await db.coBrokeVisitOffer.findUniqueOrThrow({ where: { id: offer.id } });
    expect(retained.state).toBe('CANCELLED');
    expect(retained.termsSnapshot).toEqual({ payoutPaise: 150000 });
  });
  it('foreign firms cannot view or manage a visit and reassigned Agents lose requester access', async () => {
    const f = await fixture(agent);
    await expect(svc.detail(foreign, f.visit.id)).rejects.toThrow();
    await expect(svc.approve(foreign, f.visit.id, 1)).rejects.toThrow();
    await db.lead.update({ where: { id: f.lead.id }, data: { assignedToId: buyer.id } });
    await expect(svc.detail(agent, f.visit.id)).rejects.toThrow();
  });
  it('retains Admin cancellation authority when the listing is withdrawn; no new dispatch becomes ready', async () => {
    const f = await fixture();
    await db.listing.update({ where: { id: f.listing.id }, data: { status: 'ARCHIVED' } });
    await expect(svc.approve(owner, f.visit.id, 1)).rejects.toThrow();
    expect((await svc.cancel(buyer, f.visit.id, 'Property withdrawn; preserve record')).state).toBe('CANCELLED');
    expect((await svc.cancel(buyer, f.visit.id, 'Repeated cancellation')).state).toBe('CANCELLED');
    expect(await db.auditLog.count({ where: { entityId: f.visit.id, action: 'cobroke.visit.cancel' } })).toBe(1);
  });
});
