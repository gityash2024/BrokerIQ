import { Test } from '@nestjs/testing';
import { env } from '../src/config/env';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { ModulesService } from '../src/core/features/modules.service';
import { SettingsService } from '../src/core/settings/settings.service';
import { SocialPublishingService } from '../src/modules/growth/social-publishing.service';
import { MetricoolProviderService } from '../src/modules/growth/metricool-provider.service';
import { MetricoolRequestError, type MetricoolPayload } from '../src/modules/growth/metricool.client';
import { ROLE_PERMISSIONS_MARKER, type SocialDraftInput } from '@brokeriq/shared';

/** Isolated PostgreSQL fixtures; every external provider transport is intercepted. */
describe('Firm social publishing lifecycle', () => {
  let app: INestApplication, db: PrismaService, svc: SocialPublishingService, settings: SettingsService, provider: MetricoolProviderService;
  let admin: { id: string; orgId: string }, agent: { id: string; orgId: string }, other: { id: string; orgId: string }, listingId: string, brandId: string;
  const requests: MetricoolPayload[] = [];
  let fail = false;
  let oldPolicy: unknown;
  const stamp = Date.now().toString(36);
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    svc = app.get(SocialPublishingService);
    settings = app.get(SettingsService);
    provider = app.get(MetricoolProviderService);
    const modules = app.get(ModulesService);
    oldPolicy = (await modules.all()).social_autopost;
    await modules.save(
      'social_autopost',
      { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] },
      { id: 'social-policy', role: 'SUPER_ADMIN', orgId: null, email: 'social@e2e.test' },
    );
    const org = await db.organization.create({ data: { name: 'Social isolated workflow', slug: 'social-' + stamp, onboarded: true } }),
      org2 = await db.organization.create({ data: { name: 'Other social test firm', slug: 'social-other-' + stamp } });
    const u = await db.user.create({ data: { name: 'Social Admin', role: 'BROKER_ADMIN', organizationId: org.id, email: stamp + 'social@e2e.test' } }),
      a = await db.user.create({ data: { name: 'Social Agent', role: 'BROKER_AGENT', organizationId: org.id, email: stamp + 'agent@e2e.test' } }),
      o = await db.user.create({ data: { name: 'Other social Admin', role: 'BROKER_ADMIN', organizationId: org2.id, email: stamp + 'other@e2e.test' } });
    admin = { id: u.id, orgId: org.id };
    agent = { id: a.id, orgId: org.id };
    other = { id: o.id, orgId: org2.id };
    await settings.save('metricool', { enabled: true, fields: { apiToken: 'isolated-provider-token', userId: '1234' } }, { orgId: org.id, userId: u.id });
    jest
      .spyOn(provider, 'discover')
      .mockResolvedValue([{ externalId: '4567', name: 'Isolated verified brand', networks: ['facebook', 'instagram', 'linkedin'] }]);
    jest.spyOn(provider, 'create').mockImplementation(async (_c, _b, p) => {
      requests.push(p);
      if (fail) throw new MetricoolRequestError(false);
      return {
        id: String(1000 + requests.length),
        uuid: p.uuid,
        text: p.text,
        media: p.media,
        providers: p.providers.map((x) => ({ ...x, status: 'PENDING' })),
      };
    });
    jest.spyOn(provider, 'find').mockImplementation(async () =>
      requests.map((p, i) => ({
        id: String(1001 + i),
        uuid: p.uuid,
        text: p.text,
        media: p.media,
        providers: p.providers.map((x) => ({ ...x, status: 'PUBLISHED' })),
      })),
    );
    jest.spyOn(provider, 'read').mockImplementation(async (_c, _b, id) => {
      const p = requests[Number(id) - 1001];
      return { id, uuid: p.uuid, text: p.text, media: p.media, providers: p.providers.map((x) => ({ ...x, status: 'PENDING' })) };
    });
    jest.spyOn(provider, 'remove').mockResolvedValue(undefined);
    const brands = await svc.discover(admin, 'metricool');
    brandId = brands.brands[0].id;
    const loc = await db.locality.findFirstOrThrow();
    listingId = (
      await db.listing.create({
        data: {
          organizationId: org.id,
          postedById: u.id,
          postedByType: 'BROKER',
          slug: 'social-property-' + stamp,
          title: 'Social review listing',
          purpose: 'RENT',
          category: 'RESIDENTIAL',
          propertyType: 'BUILDER_FLOOR',
          localityId: loc.id,
          price: 42000,
          bedrooms: 2,
          status: 'ACTIVE',
          address: 'Private exact unit',
          contactPhone: '9999999999',
          preferredTenants: ['FAMILY'],
        },
      })
    ).id;
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    if (oldPolicy)
      await app.get(ModulesService).save('social_autopost', oldPolicy, { id: admin.id, role: 'SUPER_ADMIN', orgId: null, email: 'social@e2e.test' });
    await app?.close();
  });
  beforeEach(() => {
    fail = false;
  });
  const input = (): SocialDraftInput => ({
    clientMutationId: randomUUID(),
    brandId,
    listingId,
    title: 'Property announcement',
    text: 'Reviewed public caption',
    networks: ['facebook'],
    mediaIds: [],
    scheduledAt: null,
    timezone: 'Asia/Kolkata',
  });
  async function approved(who = admin) {
    let p = await svc.save(who, input());
    p = await svc.transition(who, p.id, p.revision, 'submit');
    return svc.transition(admin, p.id, p.revision, 'approve');
  }
  it('projects safe property facts without tenant types, exact address or contact', async () => {
    const p = await svc.property(admin, listingId);
    expect(p.caption).not.toMatch(/Private exact unit|9999999999|FAMILY/);
    expect(p.caption).toContain('42,000');
  });
  it('does not project private document URLs into a social preview', async () => {
    const m = await db.listingMedia.create({
      data: { listingId, url: new URL('/api/media/kyc/private-proof', env().PUBLIC_API_URL).toString(), kind: 'PHOTO' },
    });
    try {
      await expect(svc.property(admin, listingId)).rejects.toThrow(/Unsupported/);
    } finally {
      await db.listingMedia.delete({ where: { id: m.id } });
    }
  });
  it('keeps brands and drafts firm scoped', async () => {
    expect((await svc.brands(other)).brands).toHaveLength(0);
    await expect(svc.property(other, listingId)).rejects.toThrow();
    const p = await svc.save(admin, input());
    await expect(svc.get(other, p.id)).rejects.toThrow();
    await expect(svc.save(other, input())).rejects.toThrow();
  });
  it('Agent can draft, but cannot approve or publish by default', async () => {
    let p = await svc.save(agent, input());
    p = await svc.transition(agent, p.id, p.revision, 'submit');
    await expect(svc.transition(agent, p.id, p.revision, 'approve')).rejects.toThrow();
    p = await svc.transition(admin, p.id, p.revision, 'approve');
    await expect(svc.transition(agent, p.id, p.revision, 'queue')).rejects.toThrow();
  });
  it('concurrent replay of one save key creates one draft; changed input conflicts', async () => {
    const data = input(),
      p = await Promise.all([svc.save(admin, data), svc.save(admin, data)]);
    expect(p[0].id).toBe(p[1].id);
    await expect(svc.save(admin, { ...data, text: 'Different' })).rejects.toThrow(/save key/);
  });
  it('concurrent workers create one provider post and acceptance is not published', async () => {
    const p = await approved();
    await svc.transition(admin, p.id, p.revision, 'queue');
    const before = requests.length;
    await Promise.all([svc.dispatch(p.id, p.revision), svc.dispatch(p.id, p.revision)]);
    expect(requests.length - before).toBe(1);
    expect((await svc.get(admin, p.id)).status).toBe('SCHEDULED');
    expect(await db.socialPublishAttempt.count({ where: { publicationId: p.id } })).toBe(1);
  });
  it('uncertain acceptance blocks blind retry and reconciles by immutable UUID', async () => {
    const p = await approved();
    await svc.transition(admin, p.id, p.revision, 'queue');
    fail = true;
    const before = requests.length;
    await svc.dispatch(p.id, p.revision);
    expect((await svc.get(admin, p.id)).status).toBe('UNCERTAIN');
    await svc.dispatch(p.id, p.revision);
    expect(requests.length - before).toBe(1);
    await expect(svc.save(admin, { ...input(), expectedRevision: p.revision }, p.id)).rejects.toThrow();
    expect((await svc.refresh(admin, p.id, p.revision)).status).toBe('PUBLISHED');
  });
  it('a changed live price stops a queued post before the provider boundary', async () => {
    const p = await approved();
    await svc.transition(admin, p.id, p.revision, 'queue');
    await db.listing.update({ where: { id: listingId }, data: { price: 43000 } });
    const before = requests.length;
    await svc.dispatch(p.id, p.revision);
    expect(requests.length).toBe(before);
    expect((await svc.get(admin, p.id)).status).toBe('NEEDS_REVIEW');
    await db.listing.update({ where: { id: listingId }, data: { price: 42000 } });
  });
  it('withdrawn listing is unavailable even when searching its exact title', async () => {
    await db.listing.update({ where: { id: listingId }, data: { status: 'DRAFT' } });
    expect(await svc.properties(admin, 'Social review listing')).toHaveLength(0);
    await expect(svc.save(admin, input())).rejects.toThrow();
    await db.listing.update({ where: { id: listingId }, data: { status: 'ACTIVE' } });
  });
  it('lost creator permissions stop publishing after approval', async () => {
    const p = await approved(agent);
    await svc.transition(admin, p.id, p.revision, 'queue');
    await db.user.update({ where: { id: agent.id }, data: { delegatedPermissions: [ROLE_PERMISSIONS_MARKER, 'social_autopost:view'] } });
    const before = requests.length;
    await svc.dispatch(p.id, p.revision);
    expect(requests.length).toBe(before);
    expect((await svc.get(admin, p.id)).status).toBe('NEEDS_REVIEW');
    await db.user.update({ where: { id: agent.id }, data: { delegatedPermissions: [] } });
  });
  it('future schedules do not send early; local cancellation prevents delivery', async () => {
    let p = await svc.save(admin, { ...input(), scheduledAt: new Date(Date.now() + 3600000).toISOString() });
    p = await svc.transition(admin, p.id, p.revision, 'submit');
    p = await svc.transition(admin, p.id, p.revision, 'approve');
    await svc.transition(admin, p.id, p.revision, 'queue');
    const before = requests.length;
    await svc.dispatch(p.id, p.revision);
    expect(requests.length).toBe(before);
    await svc.transition(admin, p.id, p.revision, 'cancel');
    await svc.dispatch(p.id, p.revision);
    expect(requests.length).toBe(before);
    expect((await svc.get(admin, p.id)).status).toBe('CANCELLED');
  });
  it('credential rotation invalidates previous verified brands', async () => {
    const p = await approved();
    await svc.transition(admin, p.id, p.revision, 'queue');
    await settings.save('metricool', { fields: { apiToken: 'rotated-isolated-token', userId: '1234' } }, { orgId: admin.orgId });
    const before = requests.length;
    await svc.dispatch(p.id, p.revision);
    expect(requests.length).toBe(before);
    expect((await svc.get(admin, p.id)).status).toBe('NEEDS_REVIEW');
    await svc.discover(admin, 'metricool');
  });
  it('brand/channel delegation is explicit and changing it invalidates approval', async () => {
    let b = (await svc.brands(admin)).brands[0];
    await svc.grant(admin, brandId, {
      userId: agent.id,
      networks: ['facebook'],
      canApprove: true,
      canPublish: true,
      enabled: true,
      expectedBrandRevision: b.revision,
    });
    let p = await svc.save(agent, input());
    p = await svc.transition(agent, p.id, p.revision, 'submit');
    p = await svc.transition(agent, p.id, p.revision, 'approve');
    await svc.transition(agent, p.id, p.revision, 'queue');
    b = (await svc.brands(admin)).brands[0];
    await svc.grant(admin, brandId, {
      userId: agent.id,
      networks: ['facebook'],
      canApprove: false,
      canPublish: false,
      enabled: true,
      expectedBrandRevision: b.revision,
    });
    const before = requests.length;
    await svc.dispatch(p.id, p.revision);
    expect(requests.length).toBe(before);
    expect((await svc.get(admin, p.id)).status).toBe('NEEDS_REVIEW');
  });
  it('edits invalidate approval and stale revisions cannot overwrite new content', async () => {
    const p = await approved(),
      data = { ...input(), expectedRevision: p.revision };
    const edited = await svc.save(admin, data, p.id);
    expect(edited).toMatchObject({ status: 'DRAFT', approvedById: null, revision: p.revision + 1 });
    await expect(svc.save(admin, data, p.id)).rejects.toThrow(/changed/);
    await expect(svc.transition(admin, p.id, edited.revision, 'queue')).rejects.toThrow();
  });
  it('provider cancellation is attempted only while every channel is pending', async () => {
    const p = await approved();
    await svc.transition(admin, p.id, p.revision, 'queue');
    await svc.dispatch(p.id, p.revision);
    expect((await svc.transition(admin, p.id, p.revision, 'cancel')).status).toBe('CANCELLED');
    expect(provider.remove).toHaveBeenCalled();
  });
});
