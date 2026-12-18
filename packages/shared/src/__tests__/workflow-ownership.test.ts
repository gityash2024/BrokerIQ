import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { defaultModulePolicies, moduleForPath } from '../modules';
import { brokerCatalogDestinations, brokerWorkspaceGroups } from '../workspace-navigation';
import { workflowOwnerForPath } from '../workflow-ownership';

test('legacy actions have owners while their existing access policy still applies', () => {
  const cases = {
    '/owner/properties/p/update': 'owners',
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

test('tracked listing shares use inventory to create and the public marketplace to open', () => {
  assert.equal(moduleForPath('/broker/share-kit/listing', 'api'), 'inventory');
  assert.equal(workflowOwnerForPath('/broker/share-kit/listing', 'api'), 'inventory');
  assert.equal(moduleForPath('/public/share-kit/code', 'api'), 'consumer');
  assert.equal(workflowOwnerForPath('/public/share-kit/code', 'api'), 'inventory');
  assert.equal(moduleForPath('/public/share/code', 'api'), 'consumer');
});

test('Marketplace client reviews are available in the Broker Admin workspace when enabled', () => {
  assert.equal(moduleForPath('/broker/reviews', 'web'), 'marketplace');
  assert.equal(moduleForPath('/broker/reviews/review', 'api'), 'marketplace');
  const policies = defaultModulePolicies();
  const links = (role: 'BROKER_ADMIN' | 'BROKER_AGENT') => brokerWorkspaceGroups(policies, role).flatMap(({ links }) => links);
  expectClientReviews(false);
  policies.marketplace = { state: 'ACTIVE', roles: ['BROKER_ADMIN', 'BROKER_AGENT'] };
  expectClientReviews(true);

  function expectClientReviews(adminVisible: boolean) {
    assert.equal(
      links('BROKER_ADMIN').some(({ href }) => href === '/broker/reviews'),
      adminVisible,
    );
    assert.equal(
      links('BROKER_AGENT').some(({ href }) => href === '/broker/reviews'),
      false,
    );
  }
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

test('native photo and visiting card tools appear only for an enabled role', () => {
  const policies = defaultModulePolicies();
  const admin = { role: 'BROKER_ADMIN' };
  const agent = { role: 'BROKER_AGENT', rolePermissions: ['visiting_card:view', 'photo_branding:view'] };
  const paths = (user: typeof agent | typeof admin) => brokerCatalogDestinations(user, policies, true).map((link) => link.nativeHref);
  assert.ok(!paths(admin).includes('/photo-branding'));
  policies.photo_branding.state = 'ACTIVE';
  policies.visiting_card.state = 'ACTIVE';
  assert.ok(paths(admin).includes('/photo-branding'));
  assert.ok(paths(admin).includes('/visiting-card'));
  assert.ok(paths(agent).includes('/visiting-card'));
  assert.ok(!paths(agent).includes('/photo-branding'));
  assert.ok(!brokerCatalogDestinations(admin, policies).some((link) => link.nativeHref === '/photo-branding'));
});
