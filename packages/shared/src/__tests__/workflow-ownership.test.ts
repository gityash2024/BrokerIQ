import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { defaultModulePolicies, moduleForPath } from '../modules';
import { brokerCatalogDestinations } from '../workspace-navigation';
import { workflowOwnerForPath } from '../workflow-ownership';

test('legacy actions have owners while their existing access policy still applies', () => {
  const cases = {
    '/owner/properties/p/update': 'owners',
    '/broker/reviews': 'marketplace',
    '/broker/share-kit/listing': 'inventory',
    '/broker/social-posts': 'social_autopost',
    '/webhooks/social/buffer/callback': 'social_autopost',
    '/webhooks/exotel/firm/status': 'leads',
    '/calls/call/recording': 'leads',
    '/me/data': 'account',
    '/me/work-email/verify': 'consumer',
    '/me/notification-images/opaque.jpg': 'notifications',
  };
  for (const [route, owner] of Object.entries(cases)) {
    assert.equal(workflowOwnerForPath(route, 'api'), owner, route);
    assert.equal(moduleForPath(route, 'api'), 'legacy', route);
  }
  assert.equal(workflowOwnerForPath('/me/tokens', 'api'), 'visit_tokens');
  assert.equal(moduleForPath('/me/tokens', 'api'), 'consumer');
  assert.equal(workflowOwnerForPath('/unknown', 'api'), null);
  assert.equal(workflowOwnerForPath('/feedback/mine', 'api'), 'feedback');
  assert.equal(moduleForPath('/feedback/mine', 'api'), null);
});

test('existing jobs and public token routes have explicit ownership', () => {
  assert.equal(workflowOwnerForPath('owners.renewal-notification', 'job'), 'owners');
  assert.equal(workflowOwnerForPath('cobroking.notice', 'job'), 'cobroking');
  assert.equal(workflowOwnerForPath('connector.housing.poll', 'job'), 'automation');
  assert.equal(workflowOwnerForPath('unknown.job', 'job'), null);
  assert.equal(workflowOwnerForPath('/o/report-token?origin=link'), 'owner_reports');
  assert.equal(workflowOwnerForPath('/sign/token/'), 'agreement_esign');
  assert.equal(workflowOwnerForPath('/sign/token/unrelated'), null);
});

test('catalogue destinations respect module state, role and explicit firm grants', () => {
  const policies = defaultModulePolicies();
  policies.cobroking = { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] };
  policies.social_autopost = { state: 'HIDDEN', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] };
  const destinations = (user: Parameters<typeof brokerCatalogDestinations>[0]) => brokerCatalogDestinations(user, policies);
  assert.ok(destinations({ role: 'BROKER_ADMIN' }).some((link) => link.nativeHref === '/owners'));
  assert.ok(!destinations({ role: 'BROKER_AGENT', rolePermissions: [] }).some((link) => link.module === 'owners'));
  assert.ok(destinations({ role: 'BROKER_AGENT', rolePermissions: ['cobroking:view'] }).some((link) => link.nativeHref === '/network'));
  assert.deepEqual(destinations({ role: 'BROKER_AGENT', rolePermissions: [] }), []);
  assert.deepEqual(
    destinations({ role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['owners:view', 'social_autopost:view'] }).map((link) => link.module),
    ['owners'],
  );
  assert.ok(!destinations({ role: 'BROKER_ADMIN' }).some((link) => ['social_autopost', 'broker_referrals'].includes(link.module)));
  assert.deepEqual(destinations({ role: 'USER' }), []);
});
