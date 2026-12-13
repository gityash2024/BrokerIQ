import test from 'node:test';
import assert from 'node:assert/strict';
import { PROPERTY_GRADES, canEditPropertyGrade, normalizePropertyGrade, propertyGradeAliases } from '../property-grades';
import { mergePropertyDetails, preparePropertyDetails, propertyDetailsSchema } from '../property-fields';
import { clientPropertyShare, inventoryHighlights } from '../inventory-presentation';

test('manual grades map old values without assigning unknown properties', () => {
  const pairs = [
    ['Grade 1—Luxury', 'A—Luxury'],
    ['Grade 2—Premium', 'B—Premium'],
    ['Grade 3—Standard', 'C—Standard'],
  ];
  for (const [old, next] of pairs) {
    assert.equal(normalizePropertyGrade(old), next);
    assert.equal(propertyDetailsSchema.parse({ propertyGrade: old }).propertyGrade, next);
    assert.equal(mergePropertyDetails({ propertyGrade: old, lift: true }, { petFriendly: true }).propertyGrade, next);
    assert.equal(preparePropertyDetails({ propertyGrade: old }).propertyGrade, next);
    assert.deepEqual(propertyGradeAliases(next), [next, old]);
  }
  for (const grade of PROPERTY_GRADES) assert.equal(propertyDetailsSchema.parse({ propertyGrade: grade }).propertyGrade, grade);
  assert.equal(normalizePropertyGrade('unknown luxury'), null);
  assert.equal(propertyDetailsSchema.safeParse({ propertyGrade: 'guessed luxury' }).success, false);
  assert.deepEqual(mergePropertyDetails({ lift: true }, { petFriendly: true }), { lift: true, petFriendly: true });
  assert.equal(mergePropertyDetails({ propertyGrade: 'A—Luxury' }, { propertyGrade: null }).propertyGrade, null);
});

test('internal short badges expose full labels accessibly; client messages omit all grades and tenant eligibility', () => {
  for (const grade of PROPERTY_GRADES) {
    const item = { purpose: 'RENT', monthlyRent: 32000, details: { propertyGrade: grade, tenantTypes: ['FAMILY'], lift: true } };
    assert.deepEqual(
      inventoryHighlights(item).find((fact) => fact.key === 'grade'),
      { key: 'grade', label: grade.split('—')[0], description: grade },
    );
    const message = clientPropertyShare(item as any);
    assert.ok(message.includes('₹32,000'));
    assert.ok(message.includes('Lift: Yes'));
    assert.doesNotMatch(message, /Ultra Luxury|Luxury|Premium|Standard|Economy|grade|Family|tenants/i);
  }
  assert.equal(
    inventoryHighlights({ details: {} }).some((fact) => fact.key === 'grade'),
    false,
  );
});

test('grade changes require a firm administrator and both view/edit grants', () => {
  assert.equal(canEditPropertyGrade({ role: 'BROKER_ADMIN' }), true);
  assert.equal(canEditPropertyGrade({ role: 'SUPER_ADMIN' }), true);
  for (const role of ['BROKER_AGENT', 'USER', 'PROPERTY_OWNER'])
    assert.equal(canEditPropertyGrade({ role, rolePermissions: ['inventory:view', 'inventory:edit'] }), false);
  for (const grants of [[], ['inventory:view'], ['inventory:edit']]) {
    assert.equal(canEditPropertyGrade({ role: 'SUB_BROKER_ADMIN', delegatedPermissions: grants }), false);
    assert.equal(canEditPropertyGrade({ role: 'BROKER_ADMIN', delegatedActor: true, delegatedPermissions: grants }), false);
  }
  assert.equal(canEditPropertyGrade({ role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['inventory:view', 'inventory:edit'] }), true);
  assert.equal(canEditPropertyGrade({ role: 'BROKER_ADMIN', delegatedActor: true, delegatedPermissions: ['inventory:view', 'inventory:edit'] }), true);
  assert.equal(canEditPropertyGrade({ role: 'BROKER_ADMIN', rolePermissions: ['inventory:view'] }), false);
});
