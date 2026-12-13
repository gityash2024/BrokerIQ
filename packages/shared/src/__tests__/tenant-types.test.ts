import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergePropertyDetails, propertyDetailsSchema, propertyTenantTypes, togglePropertyTenantType, TENANT_TYPES } from '../property-fields';
import { clientPropertyShare, inventoryFactGroups, inventoryHighlights, readableValue } from '../inventory-presentation';

test('multiple allowed tenants validate alongside legacy single records and reject invalid combinations', () => {
  assert.equal(propertyDetailsSchema.safeParse({ tenantType: 'FAMILY' }).success, true);
  assert.equal(propertyDetailsSchema.safeParse({ tenantTypes: ['FAMILY', 'GIRLS'] }).success, true);
  for (const values of [['FAMILY', 'FAMILY'], ['ANY', 'BOYS'], ['PRIVATE OWNER']])
    assert.equal(propertyDetailsSchema.safeParse({ tenantTypes: values }).success, false);
  for (const choice of TENANT_TYPES) assert.deepEqual(propertyTenantTypes({ tenantType: choice }), [choice]);
  assert.deepEqual(propertyTenantTypes({ tenantType: 'FAMILY', tenantTypes: [] }), []);
});
test('old single-choice echoes preserve multiple choices and explicit changes or clearing remain authoritative', () => {
  const original = { tenantType: 'FAMILY', tenantTypes: ['FAMILY', 'GIRLS'], privateImportNote: 'source retained', petFriendly: true };
  assert.deepEqual(mergePropertyDetails(original, { tenantType: 'FAMILY', petFriendly: false }), { ...original, petFriendly: false });
  assert.deepEqual(mergePropertyDetails(original, { tenantType: 'BOYS' }).tenantTypes, ['BOYS']);
  assert.deepEqual(mergePropertyDetails(original, { tenantType: null }).tenantTypes, []);
  assert.deepEqual(mergePropertyDetails(original, { tenantTypes: ['GIRLS', 'COMPANY'] }), {
    ...original,
    tenantType: 'GIRLS',
    tenantTypes: ['GIRLS', 'COMPANY'],
  });
  assert.deepEqual(mergePropertyDetails(original, { tenantTypes: [] }), { ...original, tenantType: null, tenantTypes: null });
  assert.deepEqual(mergePropertyDetails({ tenantType: 'Historic source text', privateImportNote: 'original' }, { petFriendly: false }), {
    tenantType: 'Historic source text',
    privateImportNote: 'original',
    petFriendly: false,
  });
});
test('Any toggles exclusively while multiple specific choices can be added and removed', () => {
  assert.deepEqual(togglePropertyTenantType(['FAMILY'], 'GIRLS'), ['FAMILY', 'GIRLS']);
  assert.deepEqual(togglePropertyTenantType(['FAMILY', 'GIRLS'], 'FAMILY'), ['GIRLS']);
  assert.deepEqual(togglePropertyTenantType(['FAMILY', 'GIRLS'], 'ANY'), ['ANY']);
  assert.deepEqual(togglePropertyTenantType(['ANY'], 'COMPANY'), ['COMPANY']);
});
test('client messages omit tenant suitability while internal facts retain it and dates remain omitted from sharing', () => {
  const text = clientPropertyShare({
    details: { tenantType: 'FAMILY', tenantTypes: ['FAMILY', 'GIRLS'], possessionDate: '2026-12-10' },
    createdAt: '2026-12-08T04:00:00Z',
  });
  assert.doesNotMatch(text, /Allowed tenants|Family|Girls|Created:|Possession date:/);
  const hidden = clientPropertyShare({ details: { tenantType: 'Call private-owner 9876543210 house813', possessionDate: 'not a recorded date' } });
  assert.doesNotMatch(hidden, /private-owner|9876543210|house813|Allowed tenants|Possession date|Created:/);
  const groups = inventoryFactGroups({ details: { tenantType: 'FAMILY', tenantTypes: ['FAMILY', 'GIRLS'] } } as any);
  assert.equal(groups.flatMap((group) => group.facts).filter((fact) => ['Allowed tenants', 'Tenant type'].includes(fact.label)).length, 1);
  for (const tenantType of TENANT_TYPES) {
    for (const details of [{ tenantType }, { tenantTypes: [tenantType] }]) {
      const item = { details };
      const label = readableValue(tenantType);
      assert.doesNotMatch(clientPropertyShare(item), /Allowed tenants|Tenant type/);
      assert.ok(!clientPropertyShare(item).includes(label), `${tenantType} must remain internal`);
      assert.ok(inventoryHighlights(item).some((fact) => fact.key === 'tenant' && fact.label === label));
      assert.deepEqual(item.details, details);
    }
  }
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTranslator } from '../i18n/translate';
import { inventoryTenantLabel, inventoryCreatedLabel, inventoryPossessionLabel } from '../inventory-presentation';
for (const language of ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', 'or', 'pa', 'as', 'ur']) {
  test(`allowed tenant labels and dated metadata retain facts in ${language}`, () => {
    const dictionary = JSON.parse(readFileSync(join(__dirname, '../i18n/locales', `${language}.json`), 'utf8'));
    const translate = makeTranslator(dictionary);
    for (const key of ['Allowed tenants', ...TENANT_TYPES, 'Created: {n}', 'Possession date: {n}', 'Possession date not recorded'])
      assert.ok(dictionary[key], key);
    const label = inventoryTenantLabel({ details: { tenantTypes: ['FAMILY', 'BOYS'] } }, translate);
    assert.ok(label.includes(dictionary.FAMILY === 'FAMILY' ? 'Family' : dictionary.FAMILY));
    const item = { createdAt: '2026-12-08T04:00:00Z', availableSince: null, details: { possessionDate: '2026-12-10' } } as any;
    assert.ok(translate(inventoryCreatedLabel(item)).includes('08/12/2026'));
    assert.ok(translate(inventoryPossessionLabel(item)).includes('10/12/2026'));
  });
}

test('property grades are optional, constrained and survive sparse edits', () => {
  for (const propertyGrade of ['A+—Ultra Luxury', 'A—Luxury', 'B—Premium', 'C—Standard', 'D—Economy']) {
    assert.equal(propertyDetailsSchema.safeParse({ propertyGrade }).success, true);
    assert.equal(mergePropertyDetails({ propertyGrade }, { petFriendly: true }).propertyGrade, propertyGrade);
    assert.ok(
      inventoryFactGroups({ details: { propertyGrade } } as any).some((group) =>
        group.facts.some((f) => f.label === 'Property grade' && f.value === propertyGrade),
      ),
    );
  }
  assert.equal(propertyDetailsSchema.safeParse({ propertyGrade: 'guessed luxury' }).success, false);
  assert.equal(propertyDetailsSchema.safeParse({}).success, true);
  assert.equal(mergePropertyDetails({ propertyGrade: 'Grade 1—Luxury' }, { propertyGrade: null }).propertyGrade, null);
});
