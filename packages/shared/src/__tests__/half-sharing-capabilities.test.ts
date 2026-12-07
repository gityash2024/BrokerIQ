import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requireHalfSharing } from '../require-half-sharing';

test('Half writes require a fresh versioned server capability including reviewed media', async () => {
  const supported = { version: 1, accessModes: ['FULL', 'HALF'], sectorMode: 'FULL', halfMediaReview: true };
  assert.equal(await requireHalfSharing(async () => supported), true);
  for (const value of [undefined, {}, { ...supported, version: 2 }, { ...supported, accessModes: ['FULL'] }, { ...supported, halfMediaReview: false }])
    await assert.rejects(requireHalfSharing(async () => value));
  for (const error of [{ status: 404 }, { status: 503 }, new Error('offline')])
    await assert.rejects(
      requireHalfSharing(async () => {
        throw error;
      }),
    );
});

import { inventoryAccessNeedsRefresh } from '../inventory';
test('cached timed access closes at its expiry and malformed deadlines fail closed', () => {
  const now = Date.now();
  assert.equal(inventoryAccessNeedsRefresh({ detailAccessExpiresAt: new Date(now + 1).toISOString() }, now), false);
  assert.equal(inventoryAccessNeedsRefresh({ detailAccessExpiresAt: new Date(now).toISOString() }, now), true);
  assert.equal(inventoryAccessNeedsRefresh({ detailAccessExpiresAt: 'invalid' }, now), true);
  assert.equal(inventoryAccessNeedsRefresh({ detailAccessExpiresAt: null }, now), false);
});
