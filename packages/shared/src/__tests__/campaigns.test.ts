import test from 'node:test';
import assert from 'node:assert/strict';
import {
  campaignTemplateSlots,
  campaignMessagePreview,
  campaignMoneyMinor,
  campaignMoneyLabel,
  campaignScheduleIso,
  campaignScheduleValue,
} from '../campaigns';
import { campaignSchema, campaignSegmentSchema } from '../schemas';
import { normalizeNativeIntent } from '../notification-links';
import { brokerWorkspaceGroups } from '../workspace-navigation';
import { defaultModulePolicies } from '../modules';
test('campaign body placeholders handle none, repeats, multiple slots and reject gaps', () => {
  assert.equal(campaignTemplateSlots('Hello'), 0);
  assert.equal(campaignTemplateSlots('Hi {{1}}, {{1}} — {{2}}'), 2);
  for (const body of ['{{0}}', '{{2}}', '{{1}} {{3}}', '{{11}}']) assert.throws(() => campaignTemplateSlots(body));
});
test('campaign preview and schedule retain device-local form values and UTC API values', () => {
  assert.equal(campaignMessagePreview('Hi {name}', 'Amit Sharma'), 'Hi Amit');
  assert.equal(campaignScheduleIso(''), null);
  assert.equal(campaignScheduleIso(campaignScheduleValue('2026-12-21T08:30:00.000Z')), '2026-12-21T08:30:00.000Z');
  assert.throws(() => campaignScheduleIso('invalid'));
  assert.equal(campaignSegmentSchema.safeParse({ minBudget: 200, maxBudget: 100 }).success, false);
  assert.equal(
    campaignSchema.safeParse({ name: 'Review', channel: 'EMAIL', emailSubject: 'Hello', emailBody: 'Body', scheduledAt: '2026-12-21T08:30:00.000Z' }).success,
    true,
  );
});
test('campaign native routes remain gated and navigation does not activate an upcoming module', () => {
  for (const path of ['/campaigns', '/campaigns/new', '/campaigns/abc123', '/campaigns/abc123/edit'])
    assert.equal(normalizeNativeIntent('brokeriq:/' + path), path);
  assert.equal(normalizeNativeIntent('/broker/campaigns/abc123/edit'), '/campaigns/abc123/edit');
  assert.equal(normalizeNativeIntent('/campaigns/a/bad'), '/');
  const policies = defaultModulePolicies();
  assert(!brokerWorkspaceGroups(policies, 'BROKER_ADMIN').some((g) => g.key === 'campaigns'));
  policies.campaigns = { state: 'ACTIVE', roles: ['BROKER_ADMIN'] };
  assert.equal(brokerWorkspaceGroups(policies, 'BROKER_ADMIN').find((g) => g.key === 'campaigns')?.links[0].nativeHref, '/campaigns');
  assert(!brokerWorkspaceGroups(policies, 'BROKER_AGENT').some((g) => g.key === 'campaigns'));
});

test('paid campaign allowances require explicit positive two-decimal amounts rather than inferred provider rates', () => {
  assert.equal(campaignMoneyMinor(''), null);
  assert.equal(campaignMoneyMinor('12.34'), 1234);
  assert(campaignMoneyLabel(1234).includes('12.34'));
  for (const amount of ['-1', '1.234', '0', 'Infinity', 'NaN']) assert.throws(() => campaignMoneyMinor(amount));
});
