import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { CoBrokingNetworksService } from '../src/modules/cobroking/cobroking-networks.service';
import { CoBrokingShortlistsService } from '../src/modules/cobroking/cobroking-shortlists.service';
import { ModulesService } from '../src/core/features/modules.service';
import { NotificationsService } from '../src/core/notifications/notifications.service';
import type { RequestUser } from '../src/common/decorators';

describe('Approved network client options preserve privacy and current authority', () => {
  let app: INestApplication,
    db: PrismaService,
    svc: CoBrokingShortlistsService,
    net: CoBrokingNetworksService,
    owner: RequestUser,
    buyer: RequestUser,
    agent: RequestUser,
    foreign: RequestUser,
    networkId: string,
    localityId: string;
  const stamp = randomUUID();
  let phoneSequence = 0;
  beforeAll(async () => {
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    svc = app.get(CoBrokingShortlistsService);
    net = app.get(CoBrokingNetworksService);
    jest.spyOn(app.get(NotificationsService), 'notifyOrg').mockResolvedValue(undefined as never);
    const actors: RequestUser[] = [];
    for (const label of ['owner', 'buyer', 'foreign']) {
      const o = await db.organization.create({ data: { name: 'Shortlist QA ' + label, slug: 'shortlist-' + label + '-' + stamp, onboarded: true } }),
        u = await db.user.create({ data: { name: label, email: label + '-' + stamp + '@e2e.test', role: 'BROKER_ADMIN', organizationId: o.id } });
      actors.push({ id: u.id, role: u.role, orgId: o.id, email: u.email! });
    }
    [owner, buyer, foreign] = actors;
    const u = await db.user.create({
      data: { name: 'Assigned options agent', email: 'agent-' + stamp + '@e2e.test', role: 'BROKER_AGENT', organizationId: buyer.orgId },
    });
    agent = { id: u.id, role: u.role, orgId: u.organizationId, email: u.email! };
    await app.get(ModulesService).save('cobroking', { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] }, { ...owner, role: 'SUPER_ADMIN' });
    await db.featureFlag.upsert({ where: { key: 'cobroking' }, create: { key: 'cobroking', enabled: true }, update: { enabled: true } });
    networkId = (await net.create(owner, 'Private QA options')).id;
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
    const l = await db.listing.create({
      data: {
        slug: 'options-' + randomUUID(),
        title: 'PRIVATE EXACT HOUSE AND OWNER',
        address: 'PRIVATE UNIT 932',
        contactName: 'PRIVATE OWNER',
        contactPhone: '9700900099',
        preferredTenants: ['FAMILY'],
        localityId,
        purpose: 'RENT',
        category: 'RESIDENTIAL',
        propertyType: 'BUILDER_FLOOR',
        postedByType: 'BROKER',
        postedById: owner.id,
        organizationId: owner.orgId,
        status: 'ACTIVE',
        price: 45000,
        bedrooms: 2,
        coBroking: true,
      },
    });
    const sub = await net.submit(owner, networkId, l.id);
    await net.review(owner, networkId, sub.id, 'approve');
    const lead = await db.lead.create({
      data: { organizationId: buyer.orgId!, name: 'PRIVATE CLIENT', phone: '9700' + String(++phoneSequence).padStart(6, '0'), assignedToId: actor.id },
    });
    const input = { networkId, leadId: lead.id, title: 'INTERNAL ONLY CLIENT NAME', listingIds: [l.id], validityDays: 7, clientMutationId: randomUUID() };
    const link = await svc.create(actor, input);
    return { l, sub, lead, input, link };
  }
  it('projects only masked approved facts; never title/address/contact/tenant/grade or lead identity', async () => {
    const f = await fixture(),
      r = await request(app.getHttpServer()).get('/api/public/cobroking-options/' + f.link.id);
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
    expect(r.headers['cache-control']).toContain('no-store');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['x-robots-tag']).toContain('noindex');
    expect(r.body.title).toBe('Property options');
    expect(r.body.items).toHaveLength(1);
    const t = JSON.stringify(r.body);
    for (const secret of ['PRIVATE', '9700900099', f.lead.phone, f.lead.id, f.l.id, owner.orgId!, buyer.orgId!]) expect(t).not.toContain(secret);
    for (const key of ['title', 'address', 'contactPhone', 'ownerId', 'preferredTenants', 'propertyGrade', 'coverUrl', 'listingId'])
      expect(r.body.items[0]).not.toHaveProperty(key);
  });
  it('returns current price and excludes withdrawn private origins without deleting history', async () => {
    const f = await fixture();
    await db.listing.update({ where: { id: f.l.id }, data: { price: 47000 } });
    expect((await svc.publicRead(f.link.id)).items[0].price).toBe(47000);
    const old = await svc.publicRead(f.link.id);
    await db.inventoryItem.create({
      data: { organizationId: owner.orgId!, createdById: owner.id, publishedListingId: f.l.id, status: 'ACTIVE', availability: 'RENTED' },
    });
    expect((await svc.publicRead(f.link.id)).items).toEqual([]);
    await expect(svc.select(f.link.id, { keys: [old.items[0].key], expectedRevision: old.revision })).rejects.toThrow('no longer available');
    expect(await db.coBrokeShortlistItem.count({ where: { shortlistId: f.link.id } })).toBe(1);
  });
  it('concurrent create retries return one token and one transactional audit', async () => {
    const f = await fixture();
    const all = await Promise.all(Array.from({ length: 4 }, () => svc.create(buyer, f.input)));
    expect(new Set(all.map((x) => x.id))).toEqual(new Set([f.link.id]));
    expect(await db.auditLog.count({ where: { entityId: f.link.id, action: 'cobroke.shortlist.create' } })).toBe(1);
    await expect(svc.create(buyer, { ...f.input, title: 'A different review' })).rejects.toThrow('another shortlist');
  });
  it('two client editors cannot silently overwrite choices from the same revision', async () => {
    const f = await fixture(),
      r = await svc.publicRead(f.link.id),
      results = await Promise.allSettled([
        svc.select(f.link.id, { keys: [r.items[0].key], expectedRevision: r.revision }),
        svc.select(f.link.id, { keys: [], expectedRevision: r.revision }),
      ]);
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((x) => x.status === 'rejected')).toHaveLength(1);
    expect(await db.auditLog.count({ where: { entityId: f.link.id, action: 'cobroke.shortlist.select' } })).toBe(1);
  });
  it('client selections are visible only to the authorized firm and current assigned Agent', async () => {
    const f = await fixture(agent),
      r = await svc.publicRead(f.link.id);
    await svc.select(f.link.id, { keys: [r.items[0].key], expectedRevision: r.revision });
    expect((await svc.detail(agent, f.link.id)).items[0].selected).toBe(true);
    expect((await svc.detail(buyer, f.link.id)).items[0].selected).toBe(true);
    await expect(svc.detail(foreign, f.link.id)).rejects.toThrow();
    await expect(svc.revoke(foreign, f.link.id)).rejects.toThrow();
    await db.lead.update({ where: { id: f.lead.id }, data: { assignedToId: buyer.id } });
    await expect(svc.detail(agent, f.link.id)).rejects.toThrow();
    await expect(svc.publicRead(f.link.id)).rejects.toThrow();
  });
  it('permission revocation is enforced on existing links without relying on a JWT snapshot', async () => {
    const f = await fixture(agent);
    await db.user.update({ where: { id: agent.id }, data: { delegatedPermissions: ['$role-permissions', 'leads:view'] } });
    try {
      await expect(svc.publicRead(f.link.id)).rejects.toThrow('permission');
      await expect(svc.create(agent, { ...f.input, clientMutationId: randomUUID() })).rejects.toThrow('permission');
    } finally {
      await db.user.update({ where: { id: agent.id }, data: { delegatedPermissions: [] } });
    }
  });
  it('revoking lead view also closes a previously created client link', async () => {
    const f = await fixture(agent);
    await db.user.update({ where: { id: agent.id }, data: { delegatedPermissions: ['$role-permissions', 'cobroking:view', 'cobroking:create'] } });
    try {
      await expect(svc.publicRead(f.link.id)).rejects.toThrow('lead view');
    } finally {
      await db.user.update({ where: { id: agent.id }, data: { delegatedPermissions: [] } });
    }
  });
  it('revoke is idempotent and stops public reads and selection', async () => {
    const f = await fixture(),
      r = await svc.publicRead(f.link.id);
    await svc.revoke(buyer, f.link.id);
    await svc.revoke(buyer, f.link.id);
    await expect(svc.publicRead(f.link.id)).rejects.toThrow();
    await expect(svc.select(f.link.id, { keys: [], expectedRevision: r.revision })).rejects.toThrow();
    expect(await db.auditLog.count({ where: { entityId: f.link.id, action: 'cobroke.shortlist.revoke' } })).toBe(1);
  });
  it('expired and malformed tokens end safely; raw bearer tokens are not included in audit metadata', async () => {
    const f = await fixture();
    await db.coBrokeShortlist.update({ where: { id: f.link.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await request(app.getHttpServer())
      .get('/api/public/cobroking-options/' + f.link.id)
      .expect(404);
    await request(app.getHttpServer()).get('/api/public/cobroking-options/not-a-token').expect(404);
    for (const row of await db.auditLog.findMany({ where: { entityId: f.link.id } })) expect(JSON.stringify(row.meta)).not.toContain(f.link.id);
  });
  it('submission withdrawal immediately removes its client option and cannot be bypassed with an old key', async () => {
    const f = await fixture(),
      r = await svc.publicRead(f.link.id);
    await net.review(owner, networkId, f.sub.id, 'withdraw');
    expect((await svc.publicRead(f.link.id)).items).toEqual([]);
    await expect(svc.select(f.link.id, { keys: [r.items[0].key], expectedRevision: r.revision })).rejects.toThrow();
  });
  it('inactive partner firms and frozen networks stop the live shared projections', async () => {
    const f = await fixture();
    await db.organization.update({ where: { id: owner.orgId! }, data: { status: 'SUSPENDED' } });
    try {
      await expect(svc.publicRead(f.link.id)).rejects.toThrow();
    } finally {
      await db.organization.update({ where: { id: owner.orgId! }, data: { status: 'ACTIVE' } });
    }
    await net.membership(owner, networkId, 'freeze');
    await expect(svc.publicRead(f.link.id)).rejects.toThrow();
  });
});
