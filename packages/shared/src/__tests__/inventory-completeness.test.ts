import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { missingInventorySaveFields, missingSurveyCaptureFields } from '../inventory-completeness';
import { inventoryEditorPatch, inventoryInputSchema, prepareInventoryEditorInput, surveyUnitsInputSchema } from '../inventory';

const complete = {
  sector: 'Sector 45',
  houseNo: '45',
  purpose: 'RENT',
  category: 'RESIDENTIAL',
  propertyType: 'APARTMENT',
  roomKind: 'BHK',
  bhk: 2,
  furnishing: 'SEMI_FURNISHED',
  area: 1000,
  areaUnit: 'SQ_FT',
  monthlyRent: 30000,
} as const;
const key = '253dc33d-7d4a-4e00-9e52-af872c581594';

test('partial-save completeness reuses applicable fields without treating valid zero/false as malformed', () => {
  assert.deepEqual(missingInventorySaveFields(complete), []);
  assert.deepEqual(missingInventorySaveFields({ ...complete, houseNo: null, address: 'Recorded address' }, { survey: true }), ['House / plot no.']);
  assert.ok(missingInventorySaveFields({ ownerName: 'Recorded owner' }).includes('Sector / locality'));
  assert.ok(missingInventorySaveFields({ ...complete, monthlyRent: 0 }).includes('Monthly rent'));
  assert.deepEqual(missingInventorySaveFields({ ...complete, monthlyRent: 0 }, { halfAccess: true }), []);
  const land = {
    ...complete,
    category: 'LAND',
    propertyType: 'LAND',
    purpose: 'SALE',
    roomKind: null,
    bhk: null,
    furnishing: null,
    monthlyRent: null,
    totalSalePrice: 1000000,
  } as const;
  assert.deepEqual(missingInventorySaveFields(land), []);
});

test('partial confirmation preserves sparse patches and cannot authorize malformed values', () => {
  assert.equal(inventoryInputSchema.safeParse({ ownerName: 'Recorded owner', incompleteConfirmed: true }).success, true);
  assert.equal(inventoryInputSchema.safeParse({ monthlyRent: -1, incompleteConfirmed: true }).success, false);
  assert.equal(inventoryInputSchema.safeParse({ area: 900, incompleteConfirmed: true }).success, false);
  assert.equal(inventoryInputSchema.safeParse({ contacts: [{ phone: 'invalid' }], incompleteConfirmed: true }).success, false);
  assert.deepEqual(prepareInventoryEditorInput({ notes: 'Keep this', incompleteConfirmed: true }), { notes: 'Keep this', incompleteConfirmed: true });
  assert.deepEqual(inventoryEditorPatch({ ...complete, ownerName: 'Updated', incompleteConfirmed: true }, { ...complete, revision: 7 }), {
    ownerName: 'Updated',
    incompleteConfirmed: true,
    expectedRevision: 7,
  });
});

test('partial Survey capture is explicit, allows a name without phone, and retains invalid-phone and unit-identity validation', () => {
  assert.deepEqual(missingSurveyCaptureFields({ contacts: [{ phone: '' }] }), ['Sector / locality', 'House / plot no.', 'Owner phone']);
  assert.equal(surveyUnitsInputSchema.safeParse({ clientMutationId: key, units: [{}], contacts: [{ name: 'Recorded owner', role: 'OWNER' }] }).success, false);
  const partial = { clientMutationId: key, incompleteConfirmed: true, units: [{}], contacts: [{ name: 'Recorded owner', role: 'OWNER' }] };
  assert.equal(surveyUnitsInputSchema.safeParse(partial).success, true);
  assert.equal(surveyUnitsInputSchema.safeParse({ ...partial, contacts: [{ phone: 'abc', role: 'OWNER' }] }).success, false);
  assert.equal(surveyUnitsInputSchema.safeParse({ ...partial, units: [{}, {}] }).success, false);
  assert.equal(surveyUnitsInputSchema.safeParse({ ...partial, units: [{ configuration: '2_BHK' }, { configuration: '2_BHK' }] }).success, false);
  assert.equal(
    surveyUnitsInputSchema.safeParse({
      ...partial,
      units: [
        { configuration: '2_BHK', floor: '1' },
        { configuration: '2_BHK', floor: '2' },
      ],
    }).success,
    true,
  );
});
