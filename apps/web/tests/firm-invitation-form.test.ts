import test from 'node:test';
import assert from 'node:assert/strict';
import { invitationEditor, invitationEditorBody } from '../src/components/broker/firm-invitation-form';
import type { BrokerFirmInvite } from '@brokeriq/shared';
const old = {
  id: 'legacy',
  code: 'LEGACY',
  email: null,
  note: 'Existing',
  maxUses: 20,
  uses: 7,
  expiresAt: '2025-01-01T00:00:00Z',
  isActive: false,
  updatedAt: '2026-12-01T00:00:00Z',
  grant: { planCode: 'BUSINESS', days: null, months: 0 },
} as BrokerFirmInvite;
test('editing a legacy expired/unlimited invitation preserves its grants, expiry and active state', () => {
  const editor = invitationEditor(old);
  editor.note = 'Changed note';
  const body = invitationEditorBody(editor, true);
  assert.equal(body.note, 'Changed note');
  assert.equal(body.maxUses, 20);
  assert.equal(body.isActive, false);
  assert.equal(body.expectedUpdatedAt, old.updatedAt);
  assert.equal('expiresAt' in body, false);
  assert.equal('grantDays' in body, false);
  assert.equal('grantMonths' in body, false);
});
test('new Admin invitations default to one 30-day Business grant with replay identity', () => {
  const body = invitationEditorBody(invitationEditor(undefined, Date.now(), '00000000-0000-4000-8000-000000000001'), true);
  assert.equal(body.grantDays, 30);
  assert.equal(body.grantPlanCode, 'BUSINESS');
  assert.equal(body.maxUses, 1);
  assert.equal(body.idempotencyKey, '00000000-0000-4000-8000-000000000001');
});
test('changing limits below usage and introducing a past expiry is rejected before sending', () => {
  const editor = invitationEditor(old);
  editor.maxUses = '6';
  assert.throws(() => invitationEditorBody(editor, true));
  editor.maxUses = '8';
  editor.expiresAt = '2025-02-01T00:00';
  assert.throws(() => invitationEditorBody(editor, true));
});
