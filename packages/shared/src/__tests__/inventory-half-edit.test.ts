import { test } from 'node:test';
import assert from 'node:assert/strict';
import { halfPropertyNumberPatch } from '../inventory-half-edit';

test('Half editor sends only changed numeric fields and never hidden values', () => {
  const baseline = { monthlyRent: 30000, area: 1200, bhk: 2, houseNo: 'hidden', ownerPhone: 'private', contacts: [{ phone: 'private' }] };
  const patch = halfPropertyNumberPatch({ ...baseline, monthlyRent: '31000', houseNo: null, ownerPhone: null, contacts: [], notes: 'private' }, baseline);
  assert.deepEqual(patch, { monthlyRent: 31000 });
});
test('Half editor retains blank optional fields and validates numeric inputs before saving', () => {
  assert.deepEqual(halfPropertyNumberPatch({ monthlyRent: '', area: null }, { monthlyRent: null, area: null }), {});
  assert.deepEqual(halfPropertyNumberPatch({ monthlyRent: '' }, { monthlyRent: 30000 }), { monthlyRent: null });
  for (const input of [{ area: -1 }, { bhk: 1.5 }, { monthlyRent: 'invalid' }, { area: Infinity }, { bhk: 101 }])
    assert.throws(() => halfPropertyNumberPatch(input, {}));
});
