import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { FeaturesService } from '../src/core/features/features.service';
import { ListingsService } from '../src/modules/listings/listings.service';
import { listingSearchSchema } from '@brokeriq/shared';

/** Existing customer flows must use the same live-public boundary and survive request retries. */
describe('Marketplace eligibility and saved-home retry integrity (PostgreSQL)', () => {
  let app: INestApplication, db: PrismaService;
  let org: string, brokerId: string, localityId: string, userId: string, token: string, otherToken: string;
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const req = () => request(app.getHttpServer());
  const auth = (t = token) => ({ Authorization: 'Bearer ' + t });
  const listing = async (name: string) =>
    db.listing.create({
      data: {
        slug: name + '-' + stamp,
        title: name,
        purpose: 'RENT',
        category: 'RESIDENTIAL',
        propertyType: 'APARTMENT',
        status: 'ACTIVE',
        localityId,
        price: 35000,
        bedrooms: 2,
        postedByType: 'BROKER',
        postedById: brokerId,
        organizationId: org,
        preferredTenants: [],
        amenities: [],
        pgSharing: [],
        pgRules: [],
        moderationFlags: [],
      },
    });
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    org = (await db.organization.create({ data: { name: 'Eligibility regression', slug: 'eligibility-' + stamp, verification: 'VERIFIED', onboarded: true } }))
      .id;
    brokerId = (
      await db.user.create({ data: { name: 'Publishing broker', email: 'publisher.' + stamp + '@e2e.test', role: 'BROKER_ADMIN', organizationId: org } })
    ).id;
    const actor = async (name: string) => {
      const user = await db.user.create({ data: { name, role: 'USER', email: name + stamp + '@e2e.test' }, include: { organization: true } });
      return { id: user.id, token: (await app.get(AuthService).issue(user)).accessToken };
    };
    const user = await actor('customer');
    userId = user.id;
    token = user.token;
    otherToken = (await actor('other')).token;
    localityId = (await db.locality.findFirstOrThrow({ where: { isActive: true } })).id;
    await db.featureFlag.deleteMany({ where: { key: { in: ['compare_shortlist', 'tenant_requirements'] } } });
    app.get(FeaturesService).invalidate();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('reuses one shortlist token on concurrent share requests', async () => {
    const shares = await Promise.all(Array.from({ length: 4 }, () => req().post('/api/me/shortlist/share').set(auth(otherToken)).expect(201)));
    expect(new Set(shares.map((r) => r.body.token)).size).toBe(1);
  });

  it('counts one saved relation despite concurrent retries and never decrements twice', async () => {
    const home = await listing('Retry-safe save');
    await Promise.all(
      Array.from({ length: 6 }, () =>
        req()
          .post('/api/listings/' + home.id + '/save')
          .set(auth())
          .expect(201),
      ),
    );
    expect(await db.savedListing.count({ where: { listingId: home.id, userId } })).toBe(1);
    expect((await db.listing.findUniqueOrThrow({ where: { id: home.id } })).shortlistCount).toBe(1);
    await Promise.all(
      Array.from({ length: 4 }, () =>
        req()
          .delete('/api/listings/' + home.id + '/save')
          .set(auth())
          .expect(200),
      ),
    );
    expect((await db.listing.findUniqueOrThrow({ where: { id: home.id } })).shortlistCount).toBe(0);
  });

  it('excludes a withdrawn origin from saved, compare, shortlist and requirement matches without deleting saved history', async () => {
    const hidden = await listing('Withdrawn origin'),
      live = await listing('Live option');
    const unit = await db.inventoryItem.create({
      data: { organizationId: org, createdById: brokerId, status: 'ACTIVE', availability: 'AVAILABLE', sector: 'Sector 43', publishedListingId: hidden.id },
    });
    await req()
      .post('/api/listings/' + hidden.id + '/save')
      .set(auth())
      .expect(201);
    const shared = (await req().post('/api/me/shortlist/share').set(auth()).expect(201)).body;
    const requirement = await db.tenantRequirement.create({
      data: { userId, name: 'Customer', phone: '+919700007121', bedrooms: [2], localityIds: [localityId], propertyTypes: [], shareWithBrokers: false },
    });
    // A stale public row must not bypass the current origin's eligibility, even before propagation.
    await db.inventoryItem.update({ where: { id: unit.id }, data: { availability: 'RENTED' } });
    await req()
      .get('/api/listings/' + hidden.id + '?track=0')
      .expect(404);
    const saved = (await req().get('/api/listings/saved').set(auth()).expect(200)).body;
    const compare = (
      await req()
        .get('/api/public/compare')
        .query({ ids: hidden.id + ',' + live.id })
        .expect(200)
    ).body;
    const view = (
      await req()
        .get('/api/public/shortlist/' + shared.token)
        .expect(200)
    ).body;
    const matches = (
      await req()
        .get('/api/requirements/' + requirement.id + '/matches')
        .set(auth())
        .expect(200)
    ).body;
    expect(saved.map((x: { id: string }) => x.id)).not.toContain(hidden.id);
    expect(compare.map((x: { id: string }) => x.id)).toEqual([live.id]);
    expect(view.listings.map((x: { id: string }) => x.id)).not.toContain(hidden.id);
    expect(matches.map((x: { id: string }) => x.id)).not.toContain(hidden.id);
    expect(matches.map((x: { id: string }) => x.id)).toContain(live.id);
    expect(await db.savedListing.count({ where: { listingId: hidden.id, userId } })).toBe(1);
    await req()
      .get('/api/requirements/' + requirement.id + '/matches')
      .set(auth(otherToken))
      .expect(404);
    await req()
      .patch('/api/requirements/' + requirement.id)
      .set(auth(otherToken))
      .send({ status: 'CLOSED' })
      .expect(404);
    await req()
      .delete('/api/requirements/' + requirement.id)
      .set(auth(otherToken))
      .expect(404);
    await req()
      .post('/api/listings/' + hidden.id + '/save')
      .set(auth(otherToken))
      .expect(404);
    await db.inventoryItem.update({ where: { id: unit.id }, data: { availability: 'AVAILABLE' } });
    const restored = (await req().get('/api/listings/saved').set(auth()).expect(200)).body;
    expect(restored.map((x: { id: string }) => x.id)).toContain(hidden.id);
    await db.inventoryItem.update({ where: { id: unit.id }, data: { availability: 'RENTED' } });
    await req()
      .delete('/api/listings/' + hidden.id + '/save')
      .set(auth())
      .expect(200);
  });

  it('does not accept saves for unpublished/deleted homes or expose a deleted shortlist owner', async () => {
    const draft = await listing('Private draft');
    await db.listing.update({ where: { id: draft.id }, data: { status: 'DRAFT' } });
    await req()
      .post('/api/listings/' + draft.id + '/save')
      .set(auth())
      .expect(404);
    const deleted = await listing('Removed home');
    await db.listing.update({ where: { id: deleted.id }, data: { deletedAt: new Date() } });
    await req()
      .post('/api/listings/' + deleted.id + '/save')
      .set(auth())
      .expect(404);
    const shared = (await req().post('/api/me/shortlist/share').set(auth()).expect(201)).body;
    await db.user.update({ where: { id: userId }, data: { deletedAt: new Date() } });
    await req()
      .get('/api/public/shortlist/' + shared.token)
      .expect(404);
  });

  it('aligns sale saved-search counts with public list and map visibility', async () => {
    const q = 'saved-sale-' + stamp;
    const now = new Date();
    const common = { latitude: 28.45, longitude: 77.05, publishedAt: now };
    const rent = await listing(q + ' rent');
    const live = await listing(q + ' sale');
    const withdrawn = await listing(q + ' withdrawn sale');
    await db.listing.update({ where: { id: rent.id }, data: common });
    await db.listing.updateMany({ where: { id: { in: [live.id, withdrawn.id] } }, data: { ...common, purpose: 'SALE' } });
    await db.inventoryItem.create({
      data: { organizationId: org, createdById: brokerId, status: 'ACTIVE', availability: 'SOLD', sector: 'Sector 43', publishedListingId: withdrawn.id },
    });
    const features = app.get(FeaturesService);
    const sale = jest.spyOn(features, 'rentalOnly').mockResolvedValue(false);
    const filters = { q, purpose: 'SALE', minPrice: 30000, maxPrice: 40000, bedrooms: '2' };
    try {
      const search = await req().get('/api/listings').query(filters).expect(200);
      const map = await req().get('/api/listings/map').query(filters).expect(200);
      expect(search.body.items.map((x: { id: string }) => x.id)).toEqual([live.id]);
      expect(map.body.map((x: { id: string }) => x.id)).toEqual([live.id]);
      const saved = listingSearchSchema.parse(filters);
      const since = new Date(now.getTime() - 1000);
      const listings = app.get(ListingsService);
      expect(await listings.countSavedSearchMatches(saved, since)).toBe(1);
      sale.mockResolvedValue(true);
      expect(await listings.countSavedSearchMatches(saved, since)).toBe(0);
      expect(await listings.countSavedSearchMatches({ ...saved, purpose: 'RENT' }, since)).toBe(1);
    } finally {
      sale.mockRestore();
    }
  });
});
