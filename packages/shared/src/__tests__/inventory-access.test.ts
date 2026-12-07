import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { defaultRoleModuleGrants, hasDelegatedAccess, roleModulePermissions } from '../delegated-access';
import { inventoryAccessGrantSchema, inventorySectorAccessGrantSchema } from '../inventory-access';

test('Agent export requires an explicit module grant while regular default editing remains available', () => {
  assert.equal(hasDelegatedAccess({ role: 'BROKER_AGENT' }, 'inventory', 'export'), false);
  assert.equal(hasDelegatedAccess({ role: 'BROKER_AGENT' }, 'leads', 'export'), false);
  assert.equal(hasDelegatedAccess({ role: 'BROKER_AGENT' }, 'inventory', 'edit'), true);
  assert.equal(hasDelegatedAccess({ role: 'BROKER_AGENT', rolePermissions: ['inventory:view', 'inventory:export'] }, 'inventory', 'export'), true);
  assert.equal(hasDelegatedAccess({ role: 'BROKER_AGENT', rolePermissions: ['inventory:export'] }, 'leads', 'export'), false);
  assert.equal(hasDelegatedAccess({ role: 'BROKER_ADMIN' }, 'inventory', 'export'), true);
});
test('Agent permission editors do not silently preselect export but retain it as an explicit option', () => {
  assert.ok(!defaultRoleModuleGrants(undefined, 'BROKER_AGENT').some((grant) => grant.endsWith(':export')));
  assert.ok(
    roleModulePermissions(undefined, 'BROKER_AGENT')
      .find((module) => module.key === 'inventory')!
      .actions.includes('export'),
  );
  assert.ok(defaultRoleModuleGrants(undefined, 'BROKER_ADMIN').includes('inventory:export'));
});
test('legacy detail grants stay read-only for twelve hours and selectable durations are bounded', () => {
  assert.deepEqual(inventoryAccessGrantSchema.parse({ agentIds: ['agent'] }), {
    agentIds: ['agent'],
    durationHours: 12,
    editAllowed: false,
    accessMode: 'FULL',
  });
  for (const durationHours of [5, 10])
    assert.equal(inventoryAccessGrantSchema.parse({ agentIds: ['agent'], durationHours, editAllowed: true }).durationHours, durationHours);
  for (const durationHours of [0, -1, 1.5, 169]) assert.equal(inventoryAccessGrantSchema.safeParse({ agentIds: ['agent'], durationHours }).success, false);
});
test('sector grants require an explicit preview version and cannot accept permanent assignment fields', () => {
  const input = { sector: 'Sector 46', agentIds: ['agent'], durationHours: 5, selectionVersion: 'a'.repeat(64) };
  assert.equal(inventorySectorAccessGrantSchema.safeParse(input).success, true);
  for (const accessMode of ['HALF', 'FULL']) assert.equal(inventorySectorAccessGrantSchema.safeParse({ ...input, accessMode }).success, false);
  assert.equal(inventoryAccessGrantSchema.parse({ agentIds: ['agent'], accessMode: 'HALF' }).accessMode, 'HALF');
  assert.equal(inventorySectorAccessGrantSchema.safeParse({ ...input, selectionVersion: undefined }).success, false);
  assert.equal(inventorySectorAccessGrantSchema.safeParse({ ...input, assignedToId: 'agent' }).success, false);
});
