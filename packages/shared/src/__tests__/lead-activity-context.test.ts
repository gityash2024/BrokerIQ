import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leadActivityContext } from '../lead-activity-context';

test('task activities open their existing record when metadata is available', () => {
  assert.deepEqual(leadActivityContext({ type: 'FOLLOW_UP', meta: { followUpId: 'existing-follow-up' } }), {
    kind: 'follow-ups',
    recordId: 'existing-follow-up',
  });
  assert.deepEqual(leadActivityContext({ type: 'SITE_VISIT', meta: { visitId: 'existing-visit' } }), { kind: 'visits', recordId: 'existing-visit' });
});

test('legacy task and stage activities fall back to this lead task context without inventing record IDs', () => {
  assert.deepEqual(leadActivityContext({ type: 'FOLLOW_UP' }), { kind: 'follow-ups' });
  assert.deepEqual(leadActivityContext({ type: 'STAGE_CHANGE', meta: { from: 'NEW', to: 'FOLLOW_UP' } }), { kind: 'follow-ups' });
  assert.deepEqual(leadActivityContext({ type: 'STAGE_CHANGE', meta: { to: 'SITE_VISIT', visitId: 17 } }), { kind: 'visits' });
});

test('stage and assignment navigation does not imply any write or permission grant', () => {
  assert.deepEqual(leadActivityContext({ type: 'STAGE_CHANGE', meta: { to: 'CONTACTED' } }), { kind: 'stage' });
  assert.deepEqual(leadActivityContext({ type: 'ASSIGNMENT' }), { kind: 'assignment' });
  assert.equal(leadActivityContext({ type: 'NOTE', meta: { to: 'SITE_VISIT' } }), null);
  assert.equal(leadActivityContext({ type: 'SYSTEM', meta: null }), null);
});
