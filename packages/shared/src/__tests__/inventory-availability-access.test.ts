import test from 'node:test';
import assert from 'node:assert/strict';
import { ASSIGNED_INVENTORY_EDIT_GRANT, canEditAssignedInventory, hasAssignedInventoryEditGrant } from '../inventory-availability-access';
import { defaultRoleModuleGrants, roleModulePermissions } from '../delegated-access';

test('assigned-property full-field editing is an explicit Agent grant, never a new default or role elevation', () => {
  assert.equal(defaultRoleModuleGrants(undefined, 'BROKER_AGENT').includes(ASSIGNED_INVENTORY_EDIT_GRANT), false);
  assert.ok(
    roleModulePermissions(undefined, 'BROKER_AGENT')
      .find((module) => module.key === 'inventory')
      ?.actions.includes('confirm_availability'),
  );
  assert.equal(hasAssignedInventoryEditGrant({ role: 'BROKER_AGENT' }), false);
  const actor = { id: 'agent', role: 'BROKER_AGENT', rolePermissions: ['inventory:view', ASSIGNED_INVENTORY_EDIT_GRANT] };
  assert.equal(canEditAssignedInventory(actor, { assignedToId: 'agent', canEdit: true, detailAccessMode: 'FULL' }), true);
  for (const item of [
    { assignedToId: 'other', canEdit: true, detailAccessMode: 'FULL' },
    { assignedToId: 'agent', canEdit: false, detailAccessMode: 'FULL' },
    { assignedToId: 'agent', canEdit: true, detailAccessMode: 'HALF' },
    { assignedToId: null, canEdit: true, detailAccessMode: 'FULL' },
  ])
    assert.equal(canEditAssignedInventory(actor, item), false);
});
