import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { normalizeNativeIntent, notificationDestination } from '../notification-links';
import { savedSearchHref, savedSearchParams } from '../saved-searches';

test('saved filters retain intent and constraints across web, notification and native links', () => {
  const filters = {
    purpose: 'SALE',
    category: 'COMMERCIAL',
    q: 'Corner office',
    localities: 'sector-46,sector-47',
    minPrice: 5000000,
    maxArea: 1300,
    officeHub: 'cyber-city',
    commuteMode: 'metro',
    maxCommute: '25',
    verified: true,
    visitVerified: false,
    page: 5,
    pageSize: 60,
    unknown: 'ignored',
  };
  const href = savedSearchHref(filters);
  assert.equal(href.split('?')[0], '/buy');
  const native = normalizeNativeIntent(href);
  assert.equal(native.split('?')[0], '/(user)/search');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(native.split('?')[1])), savedSearchParams(filters));
  assert.equal(notificationDestination(href, 'USER', true), native);
  assert.equal(notificationDestination(href, 'USER', false), href);
  assert.equal(savedSearchHref({ category: 'COMMERCIAL', furnishing: 'FURNISHED' }), '/user/commercial?furnishing=FURNISHED');
  assert.equal(normalizeNativeIntent(savedSearchHref({ purpose: 'SALE', category: 'PLOT' })), '/(user)/search?purpose=SALE&category=PLOT');
});
