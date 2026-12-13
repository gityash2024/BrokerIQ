import test from 'node:test';
import assert from 'node:assert/strict';
import { propertyRequirementMatch } from '../property-sharing-context';
import { ownerEditablePropertySchema, ownerPropertyValues } from '../inventory';

test('saved requirements distinguish matches, differences and unknowns without invented match scores', () => {
  assert.equal(propertyRequirementMatch(null, {}).score, null);
  assert.equal(propertyRequirementMatch({}, {}).score, null);
  const r = { purpose: 'RENT', bedrooms: [2], furnishing: 'FULLY_FURNISHED', maxBudget: 40000, localityNames: ['Sector 45'] };
  const item = { purpose: 'RENT', bhk: 2, furnishing: 'FULLY_FURNISHED', monthlyRent: 40000, sector: 'Sector 45' } as const;
  const exact = propertyRequirementMatch(r, item);
  assert.equal(exact.score, 100);
  assert.equal(exact.total, 5);
  assert.deepEqual(exact.unknown, []);
  const partial = propertyRequirementMatch(r, { ...item, bhk: null, monthlyRent: 41000 });
  assert.deepEqual(partial.unknown, ['BHK']);
  assert.deepEqual(partial.differences, ['Budget']);
  assert.equal(partial.score, 60);
  const area = propertyRequirementMatch({ minArea: 1000, maxArea: 1300 }, { area: 120, areaUnit: 'SQ_YD' });
  assert.equal(area.score, 100);
  assert.deepEqual(propertyRequirementMatch({ maxBudget: 40000 }, { purpose: 'SALE', monthlyRent: 10000 }).unknown, ['Budget']);
});

test('Owner submissions cannot view or change staff-only grades through the shared editor contract', () => {
  const input = { details: { propertyGrade: 'A+—Ultra Luxury', propertyAge: 2 } };
  assert.deepEqual(ownerEditablePropertySchema.parse(input).details, { propertyAge: 2 });
  assert.deepEqual(ownerPropertyValues(input).details, { propertyAge: 2 });
  assert.equal(input.details.propertyGrade, 'A+—Ultra Luxury');
});

import { PropertySharingReview, PropertySharingReviewRequired, readPropertySharingContext, type PropertySharingContext } from '../property-sharing-context';
const context = (date: string | null, id = 'property'): PropertySharingContext => ({
  items: [{ id, lastSharedAt: date, status: date ? 'SENT' : null, channel: 'WHATSAPP', match: propertyRequirementMatch(null, {}) }],
  hasRequirement: false,
  historyLimit: 1000,
  historyLimited: false,
});
test('duplicate acknowledgement is tied to the selected property and exact recorded share, with concurrent shares rechecked', async () => {
  const review = new PropertySharingReview();
  let date = '2026-12-13T10:00:00Z';
  const fetcher = async () => context(date);
  await review.refresh(fetcher, 'client', ['property'], false);
  assert.equal(review.snapshot().repeated, 1);
  assert.equal(review.snapshot().acknowledged, false);
  await assert.rejects(review.refresh(fetcher, 'client', ['property'], true), PropertySharingReviewRequired);
  review.acknowledge(true);
  await review.refresh(fetcher, 'client', ['property'], true);
  date = '2026-12-13T11:00:00Z';
  await assert.rejects(review.refresh(fetcher, 'client', ['property'], true), PropertySharingReviewRequired);
  assert.equal(review.snapshot().acknowledged, false);
  review.reset();
  assert.equal(review.snapshot().repeated, 0);
});
test('unavailable history permits explicit manual review but never masks denied or missing property access', async () => {
  const review = new PropertySharingReview(),
    unavailable = async (): Promise<PropertySharingContext> => {
      throw Object.assign(new Error('Unavailable'), { status: 503 });
    };
  await review.refresh(unavailable, 'client', ['property'], false);
  assert.equal(review.snapshot().unavailable, true);
  await assert.rejects(review.refresh(unavailable, 'client', ['property'], true), PropertySharingReviewRequired);
  review.acknowledge(true);
  await review.refresh(unavailable, 'client', ['property'], true);
  await assert.rejects(
    review.refresh(
      async () => {
        throw Object.assign(new Error('Denied'), { status: 403 });
      },
      'client',
      ['property'],
      true,
    ),
    /Denied/,
  );
  await assert.rejects(
    review.refresh(async () => context(null, 'different-property'), 'client', ['property'], true),
    /access changed/,
  );
  // A recovered provider with a newly discovered previous share needs a new acknowledgement.
  await assert.rejects(
    review.refresh(async () => context('2026-12-13T10:00:00Z'), 'client', ['property'], true),
    PropertySharingReviewRequired,
  );
});
test('large selections keep all history checks within bounded pages and do not duplicate property ids', async () => {
  const ids = Array.from({ length: 205 }, (_, i) => 'property-' + i),
    sizes: number[] = [];
  const result = await readPropertySharingContext(
    async (path) => {
      const page = new URL('https://local.invalid' + path).searchParams.get('ids')!.split(',');
      sizes.push(page.length);
      return { ...context(null), items: page.map((id) => context(null, id).items[0]) };
    },
    'client',
    [...ids, ids[0]],
  );
  assert.deepEqual(sizes, [100, 100, 5]);
  assert.equal(result.items.length, 205);
});

test('two different sharing records in the same millisecond require separate acknowledgement', async () => {
  const review = new PropertySharingReview();
  let message = 'first';
  const fetcher = async () => {
    const data = context('2026-12-13T10:00:00Z');
    data.items[0].lastSharedMessageId = message;
    return data;
  };
  await review.refresh(fetcher, 'client', ['property'], false);
  review.acknowledge(true);
  message = 'second';
  await assert.rejects(review.refresh(fetcher, 'client', ['property'], true), PropertySharingReviewRequired);
});
