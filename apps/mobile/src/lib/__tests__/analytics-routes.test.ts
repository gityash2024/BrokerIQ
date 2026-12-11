import { defaultModulePolicies, moduleAllowed } from '@brokeriq/shared';
import { nativeModuleKey } from '@/launch/routes';

it('maps native analytics and financial reports to the same reports policy as their broker web routes', () => {
  expect(nativeModuleKey('/analytics')).toBe('reports');
  expect(nativeModuleKey('/reports')).toBe('reports');
});

it('keeps corrected report and billing routes behind their own disabled and role policies', () => {
  const policies = defaultModulePolicies();
  expect(nativeModuleKey('/billing')).toBe('billing');
  expect(nativeModuleKey('/invite-brokers')).toBe('broker_referrals');
  for (const route of ['/analytics', '/reports', '/billing', '/invite-brokers']) {
    const key = nativeModuleKey(route);
    expect(moduleAllowed(policies, key, 'BROKER_ADMIN')).toBe(false);
    expect(moduleAllowed({ ...policies, [key]: { state: 'ACTIVE', roles: ['BROKER_ADMIN'] } }, key, 'BROKER_ADMIN')).toBe(true);
    expect(moduleAllowed({ ...policies, [key]: { state: 'ACTIVE', roles: ['BROKER_ADMIN'] } }, key, 'USER')).toBe(false);
  }
});
