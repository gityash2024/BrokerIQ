import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billingDaysRemaining } from '../billing';
test('new trial countdown uses the observed server time even when device time is behind', () => {
  const server = Date.parse('2026-12-09T08:00:00Z');
  const expiry = new Date(server + 30 * 86400000).toISOString();
  assert.equal(billingDaysRemaining(expiry, server), 30);
  assert.equal(billingDaysRemaining(expiry, server + 1000), 30);
  assert.equal(billingDaysRemaining(expiry, server + 86400000), 29);
});
test('countdown stays within valid remaining periods and invalid old-client values are empty', () => {
  const now = Date.parse('2026-12-09T08:00:00Z');
  assert.equal(billingDaysRemaining(new Date(now + 1).toISOString(), now), 1);
  assert.equal(billingDaysRemaining(new Date(now).toISOString(), now), 0);
  assert.equal(billingDaysRemaining(new Date(now - 86400000).toISOString(), now), 0);
  assert.equal(billingDaysRemaining('invalid', now), null);
  assert.equal(billingDaysRemaining(undefined, now), null);
});
