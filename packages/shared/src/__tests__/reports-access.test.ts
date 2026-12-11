import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultModulePolicies } from '../modules';
import { delegableModules, hasDelegatedAccess, roleModulePermissions } from '../delegated-access';
test('Reports exposes only separate view/export grants when activated, without authorizing existing delegated users', () => {
  const policies = defaultModulePolicies();
  assert.equal(
    delegableModules(policies).some((x) => x.key === 'reports'),
    false,
  );
  policies.reports = { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'SUPER_ADMIN'] };
  assert.deepEqual(delegableModules(policies).find((x) => x.key === 'reports')?.actions, ['view', 'export']);
  assert.deepEqual(roleModulePermissions(policies, 'BROKER_ADMIN').find((x) => x.key === 'reports')?.actions, ['view', 'export']);
  assert.equal(hasDelegatedAccess({ role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['team:view'] }, 'reports', 'view'), false);
  assert.equal(hasDelegatedAccess({ role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['reports:view'] }, 'reports', 'view'), true);
  assert.equal(hasDelegatedAccess({ role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['reports:view'] }, 'reports', 'view', 'export'), false);
  assert.equal(hasDelegatedAccess({ role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['reports:view', 'reports:export'] }, 'reports', 'view', 'export'), true);
});
