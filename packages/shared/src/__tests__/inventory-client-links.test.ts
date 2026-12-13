import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inventoryClientLinkSchema } from '../inventory-client-links';
const base = { properties: [{ id: 'property-1', expectedRevision: 1 }], clientMutationId: 'd1962a2b-b69c-420f-8332-7c11b2b56191' };
test('client-link input defaults and bounded explicit settings never accept private payload fields', () => {
  const defaults = inventoryClientLinkSchema.parse(base);
  assert.equal(defaults.validityDays, 7);
  assert.equal(defaults.mediaMode, 'BOTH');
  for (const patch of [
    { validityDays: 0 },
    { validityDays: 31 },
    { properties: [] },
    { properties: [...base.properties, ...base.properties] },
    { ownerPhone: 'hidden' },
    { properties: [{ id: 'p', expectedRevision: 0 }] },
  ])
    assert.equal(inventoryClientLinkSchema.safeParse({ ...base, ...patch }).success, false);
  assert.equal(inventoryClientLinkSchema.parse({ ...base, mediaMode: 'DETAILS', validityDays: 1 }).mediaMode, 'DETAILS');
});
