import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { CoBrokingService } from '../src/modules/cobroking/cobroking.service';
import { CoBrokingNetworksService } from '../src/modules/cobroking/cobroking-networks.service';
import { NotificationsService } from '../src/core/notifications/notifications.service';
import type { RequestUser } from '../src/common/decorators';

/** Private PostgreSQL fixtures; notification provider is intercepted. */
describe('Co-broking privacy and atomic request lifecycle', () => {
  let app: INestApplication, db: PrismaService, svc: CoBrokingService;
  let owner: RequestUser, buyer: RequestUser, agent: RequestUser, outsider: RequestUser, localityId: string;
  const stamp = Date.now().toString(36);
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    svc = app.get(CoBrokingService);
    jest.spyOn(app.get(NotificationsService), 'notifyOrg').mockResolvedValue(undefined as never);
    const actors: RequestUser[] = [];
    for (const name of ['Owner', 'Requester', 'Foreign']) {
      const org = await db.organization.create({
        data: { name: 'Co-broking QA ' + name, slug: 'cobroke-' + name.toLowerCase() + '-' + stamp, phone: '9700012345', onboarded: true },
      });
      const user = await db.user.create({
        data: { name, email: name.toLowerCase() + '-cobroke-' + stamp + '@e2e.test', role: 'BROKER_ADMIN', organizationId: org.id },
      });
      actors.push({ id: user.id, role: user.role, orgId: org.id, email: user.email! });
    }
    [owner, buyer, outsider] = actors;
    const u = await db.user.create({
      data: { name: 'Assigned co-broking agent', role: 'BROKER_AGENT', email: 'agent-cobroke-' + stamp + '@e2e.test', organizationId: buyer.orgId },
    });
    agent = { id: u.id, role: u.role, orgId: u.organizationId, email: u.email! };
    localityId = (await db.locality.findFirstOrThrow()).id;
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });
  async function listing() {
    return db.listing.create({
      data: {
        title: 'Co-broking scoped property',
        slug: 'cobroke-' + stamp + '-' + Math.random().toString(36).slice(2),
        localityId,
        purpose: 'RENT',
        category: 'RESIDENTIAL',
        propertyType: 'APARTMENT',
        postedByType: 'BROKER',
        postedById: owner.id,
        organizationId: owner.orgId,
        status: 'ACTIVE',
        price: 45000,
        coBroking: true,
        coBrokingSharePct: 40,
        contactPhone: 'PRIVATE-OWNER-CONTACT',
        address: 'PRIVATE-EXACT-UNIT',
      },
    });
  }
  it('withdrawn inventory origins cannot enter network discovery or new requests', async () => {
    const l = await listing();
    await db.inventoryItem.create({
      data: { organizationId: owner.orgId!, createdById: owner.id, status: 'ACTIVE', availability: 'RENTED', publishedListingId: l.id },
    });
    expect((await svc.network(buyer, {})).items.some((x) => x.id === l.id)).toBe(false);
    await expect(svc.request(buyer, { listingId: l.id })).rejects.toThrow();
  });
  it('incoming requests never disclose requester lead identity or private listing contacts', async () => {
    const l = await listing(),
      lead = await db.lead.create({ data: { organizationId: buyer.orgId!, name: 'Private buyer lead', phone: '9700000001' } });
    const r = await svc.request(buyer, { listingId: l.id, leadId: lead.id });
    const incoming = (await svc.list(owner, 'incoming')).find((x) => x.id === r.id)!;
    expect(incoming.lead).toBeNull();
    expect(incoming.leadId).toBeNull();
    expect(incoming.listing).not.toHaveProperty('contactPhone');
    expect(incoming.listing).not.toHaveProperty('address');
  });
  it('Agent cannot attach another member’s lead', async () => {
    const l = await listing(),
      lead = await db.lead.create({ data: { organizationId: buyer.orgId!, name: 'Not assigned to this Agent', phone: '9700000002', assignedToId: buyer.id } });
    await expect(svc.request(agent, { listingId: l.id, leadId: lead.id })).rejects.toThrow();
  });
  it('simultaneous identical requests produce one row and one audit', async () => {
    const l = await listing();
    const all = await Promise.all(Array.from({ length: 6 }, () => svc.request(buyer, { listingId: l.id })));
    expect(new Set(all.map((x) => x.id)).size).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: all[0].id, action: 'cobroke.request' } })).toBe(1);
  });
  it('simultaneous acceptance is replay-safe with one approval audit', async () => {
    const l = await listing(),
      r = await svc.request(buyer, { listingId: l.id });
    const all = await Promise.all(Array.from({ length: 4 }, () => svc.respond(owner, r.id, 'accept')));
    expect(all.every((x) => x.status === 'ACCEPTED')).toBe(true);
    expect(await db.auditLog.count({ where: { entityId: r.id, action: 'cobroke.accept' } })).toBe(1);
    await expect(svc.respond(outsider, r.id, 'cancel')).rejects.toThrow();
  });
  it('acceptance does not keep contacts open after the listing firm is suspended', async () => {
    const l = await listing(),
      r = await svc.request(buyer, { listingId: l.id });
    await svc.respond(owner, r.id, 'accept');
    await db.organization.update({ where: { id: owner.orgId! }, data: { status: 'SUSPENDED' } });
    try {
      expect((await svc.list(buyer, 'outgoing')).find((x) => x.id === r.id)!.ownerOrg).not.toHaveProperty('phone');
    } finally {
      await db.organization.update({ where: { id: owner.orgId! }, data: { status: 'ACTIVE' } });
    }
  });
  it('rejects malformed price/page filters rather than reaching Prisma with NaN or overflow', async () => {
    await expect(svc.network(buyer, { minPrice: 'NaN' })).rejects.toMatchObject({ status: 400 });
    await expect(svc.network(buyer, { page: '1e100' })).rejects.toMatchObject({ status: 400 });
  });
  it('requires mutual Admin opt-in and scoped submission approval before masked discovery', async () => {
    const networks = app.get(CoBrokingNetworksService),
      l = await listing();
    const circle = await networks.create(owner, 'Private approved partners');
    await expect(networks.marketplace(buyer, circle.id)).rejects.toThrow();
    const slug = (await db.organization.findUniqueOrThrow({ where: { id: buyer.orgId! } })).slug;
    await networks.invite(owner, circle.id, slug);
    await expect(networks.marketplace(buyer, circle.id)).rejects.toThrow();
    await expect(networks.membership(agent, circle.id, 'accept')).rejects.toThrow();
    await Promise.all([networks.membership(buyer, circle.id, 'accept'), networks.membership(buyer, circle.id, 'accept')]);
    expect(await db.auditLog.count({ where: { entityId: circle.id, action: 'cobroke.network.accept' } })).toBe(1);
    const submission = await networks.submit(owner, circle.id, l.id);
    expect((await networks.marketplace(buyer, circle.id)).items).toHaveLength(0);
    await networks.review(owner, circle.id, submission.id, 'approve');
    const cards = (await networks.marketplace(buyer, circle.id)).items;
    expect(cards).toHaveLength(1);
    expect(cards[0].title).not.toBe(l.title);
    expect(cards[0]).not.toHaveProperty('slug');
    expect(cards[0]).not.toHaveProperty('contactPhone');
    expect(cards[0]).not.toHaveProperty('coverUrl');
    expect(cards[0]).not.toHaveProperty('address');
    await expect(networks.marketplace(outsider, circle.id)).rejects.toThrow();
    await expect(networks.create(agent, 'Agent-managed network')).rejects.toThrow();
  });
  it('revoked membership immediately removes contact access and prevents new acceptance', async () => {
    const networks = app.get(CoBrokingNetworksService),
      l = await listing(),
      circle = await networks.create(owner, 'Revocation boundary');
    const slug = (await db.organization.findUniqueOrThrow({ where: { id: buyer.orgId! } })).slug;
    const member = await networks.invite(owner, circle.id, slug);
    await networks.membership(buyer, circle.id, 'accept');
    const submission = await networks.submit(owner, circle.id, l.id);
    await networks.review(owner, circle.id, submission.id, 'approve');
    const r = await svc.request(buyer, { listingId: l.id, networkId: circle.id });
    await svc.respond(owner, r.id, 'accept');
    let out = (await svc.list(buyer, 'outgoing')).find((x) => x.id === r.id)!;
    expect(out.contactsAvailable).toBe(true);
    expect(out.listing.slug).toBeNull();
    await networks.membership(owner, circle.id, 'revoke', member.id);
    out = (await svc.list(buyer, 'outgoing')).find((x) => x.id === r.id)!;
    expect(out.contactsAvailable).toBe(false);
    expect(out.ownerOrg).not.toHaveProperty('phone');
    await expect(networks.marketplace(buyer, circle.id)).rejects.toThrow();
    await expect(svc.respond(owner, r.id, 'accept')).rejects.toThrow();
    await svc.respond(buyer, r.id, 'cancel');
    expect((await db.coBrokeRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('CANCELLED');
  });
  it('frozen network and withdrawn submissions do not expose records through the old public request scope', async () => {
    const networks = app.get(CoBrokingNetworksService),
      l = await listing(),
      circle = await networks.create(owner, 'Freeze boundary');
    const slug = (await db.organization.findUniqueOrThrow({ where: { id: buyer.orgId! } })).slug;
    await networks.invite(owner, circle.id, slug);
    await networks.membership(buyer, circle.id, 'accept');
    const submission = await networks.submit(owner, circle.id, l.id);
    await networks.review(owner, circle.id, submission.id, 'approve');
    await svc.request(buyer, { listingId: l.id, networkId: circle.id });
    await expect(svc.request(buyer, { listingId: l.id })).rejects.toThrow('another sharing scope');
    await networks.review(owner, circle.id, submission.id, 'withdraw');
    expect((await networks.marketplace(buyer, circle.id)).items).toHaveLength(0);
    await expect(svc.request(buyer, { listingId: l.id, networkId: circle.id })).rejects.toThrow();
    await networks.membership(owner, circle.id, 'freeze');
    await expect(networks.marketplace(buyer, circle.id)).rejects.toThrow();
  });
});
