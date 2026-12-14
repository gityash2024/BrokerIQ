import test from 'node:test';
import assert from 'node:assert/strict';
import { getIntegration, settingsPathFor } from '../integrations/registry';

test('Metricool setup belongs to a firm and never marks its token public', () => {
  const def = getIntegration('metricool');
  assert.ok(def);
  assert.equal(def.scope, 'organization');
  assert.equal(settingsPathFor(def), '/broker/connectors?key=metricool');
  const token = def.fields.find((field) => field.key === 'apiToken');
  assert.equal(token?.type, 'password');
  assert.equal(token?.secret, true);
  assert.equal(token?.required, true);
  assert.notEqual(token?.public, true);
  assert.equal(
    def.fields.some((field) => field.key === 'blogId' || field.key === 'brandId'),
    false,
  );
  assert.equal(def.testable, false);
});

test('new firm connection leaves the existing Meta identity and auto-post integration intact', () => {
  const def = getIntegration('meta_pages');
  assert.ok(def);
  assert.equal(def.scope, 'organization');
  assert.equal(def.testable, true);
  assert.deepEqual(
    def.fields.map((field) => field.key),
    ['pageId', 'accessToken', 'igUserId'],
  );
});
