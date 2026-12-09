import test from 'node:test';
import assert from 'node:assert/strict';
import { BILLING_PLAN_TIERS, MODULE_MINIMUM_PLAN, minimumPlanForModule, planIncludesModule } from '../billing-entitlements';
import { PLATFORM_MODULES } from '../modules';

test('approved module gates refer to registered modules', () => {
  const registered = new Set(PLATFORM_MODULES.map((module) => module.key));
  for (const key of Object.keys(MODULE_MINIMUM_PLAN)) assert.ok(registered.has(key), key);
});

test('all higher tiers cumulatively include lower-tier modules', () => {
  for (const [module, minimum] of Object.entries(MODULE_MINIMUM_PLAN)) {
    for (const tier of BILLING_PLAN_TIERS) {
      assert.equal(planIncludesModule(tier, module), BILLING_PLAN_TIERS.indexOf(tier) >= BILLING_PLAN_TIERS.indexOf(minimum), `${tier}:${module}`);
    }
  }
});

test('core CRM and customer discovery/community remain on Free', () => {
  for (const module of [
    'inventory',
    'leads',
    'inbox',
    'team',
    'kyc',
    'today',
    'consumer',
    'billing',
    'broker_referrals',
    'tenant_requirements',
    'slot_booking',
    'locality_reviews',
    'commute',
    'flatmates',
    'fair_rent',
    'compare_shortlist',
    'referrals',
    'web_push',
  ]) {
    assert.equal(minimumPlanForModule(module), 'FREE', module);
    assert.equal(planIncludesModule('FREE', module), true, module);
  }
});

test('an existing custom plan is never silently downgraded by an unknown code', () => {
  assert.equal(planIncludesModule('LEGACY_ENTERPRISE', 'cobroking'), true);
  assert.equal(planIncludesModule('my-custom-plan', 'campaigns'), true);
  assert.equal(planIncludesModule('', 'campaigns'), false);
  assert.equal(planIncludesModule(' starter ', 'deals'), true);
  assert.equal(planIncludesModule(' starter ', 'campaigns'), false);
});
