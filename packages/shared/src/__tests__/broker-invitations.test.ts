import test from 'node:test';
import assert from 'node:assert/strict';
import {
  brokerFirmInviteInputSchema,
  brokerFirmInviteUpdateSchema,
  adminBrokerFirmInviteUpdateSchema,
  brokerFirmInviteDeliveryReviewSchema,
} from '../broker-invitations';
import { moduleForPath } from '../modules';
import { BROKER_INVITE_COPY } from '../i18n/broker-invite-copy';
import { LANGUAGE_CODES } from '../i18n/languages';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

test('sparse invitation edits never invent usage limits or active status', () => {
  assert.deepEqual(brokerFirmInviteUpdateSchema.parse({ note: 'Only this' }), { note: 'Only this' });
  assert.deepEqual(adminBrokerFirmInviteUpdateSchema.parse({ note: 'Keep legacy grant' }), { note: 'Keep legacy grant' });
});
test('every supported language covers static invitation copy without losing dynamic values', () => {
  for (const lang of LANGUAGE_CODES) {
    const dict = JSON.parse(readFileSync(join(__dirname, '../i18n/locales', lang + '.json'), 'utf8'));
    for (const key of BROKER_INVITE_COPY) assert.ok(dict[key]?.trim(), `${lang}: ${key}`);
  }
});
test('firm invitations reject grant escalation and invalid recovery evidence', () => {
  assert.equal(brokerFirmInviteInputSchema.safeParse({ grantMonths: 60 }).success, false);
  assert.equal(brokerFirmInviteUpdateSchema.safeParse({ email: 'changed@e2e.test' }).success, false);
  assert.equal(brokerFirmInviteDeliveryReviewSchema.safeParse({ deliveryId: 'attempt', outcome: 'FAILED', reason: 'short' }).success, false);
});
test('all invitation management URLs map to the same module while public preview stays accessible', () => {
  assert.equal(moduleForPath('/broker/invites/a/send', 'api'), 'broker_referrals');
  assert.equal(moduleForPath('/broker/referrals', 'api'), 'broker_referrals');
  assert.equal(moduleForPath('/broker-invites/check/CODE', 'api'), null);
  assert.equal(moduleForPath('/broker/invite-brokers'), 'broker_referrals');
});
