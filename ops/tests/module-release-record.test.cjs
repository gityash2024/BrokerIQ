const test = require('node:test'),
  assert = require('node:assert/strict');
const { prepareModuleUpdate } = require('../module-release-record.cjs');
const commit = 'd'.repeat(40),
  identity = { commit, version: '2.4.0', builtAt: '2026-12-08T05:00:00Z', publishedAt: '2026-12-08T06:00:00Z' };
const manifest = {
  schemaVersion: 1,
  environment: 'staging',
  portals: identity,
  android: { ...identity, versionCode: 133, url: '/downloads/BrokerIQ-build133.apk', sha256: 'a'.repeat(64), certificateSha256: 'b'.repeat(64), bytes: 500 },
  screenshots: [],
};
const review = {
  moduleKey: 'deals',
  title: 'Deals & Invoices',
  changes: ['Verified partial payment history'],
  testedCommit: commit,
  userApprovedAt: '2026-12-08T05:30:00Z',
  evidencePath: 'docs/verified-module.json',
  platforms: ['web'],
};
const proof = {
  result: 'EXPECTED_STAGING_RELEASE_AND_PUBLIC_APK_VERIFIED',
  commit,
  versionCode: 133,
  sha256: manifest.android.sha256,
  bytes: 500,
  pm2CandidateVerified: true,
};
test('only reviewed deployed platforms appear; retry preserves immutable release history', () => {
  const result = prepareModuleUpdate(manifest, review, proof);
  assert.equal(result.moduleUpdates[0].web.commit, commit);
  assert.equal(result.moduleUpdates[0].android, undefined);
  assert.deepEqual(prepareModuleUpdate(result, review, proof), result);
  assert.throws(() => prepareModuleUpdate(result, { ...review, title: 'Silently changed title' }, proof));
  assert.equal(manifest.moduleUpdates, undefined);
});
test('missing approval, stale build, unverified artifact or unknown platform cannot advertise a release', () => {
  for (const patch of [
    { userApprovedAt: null },
    { testedCommit: 'e'.repeat(40) },
    { platforms: [] },
    { platforms: ['ios'] },
    { userApprovedAt: '2026-12-08T07:00:00Z' },
    { evidencePath: null },
  ])
    assert.throws(() => prepareModuleUpdate(manifest, { ...review, ...patch }, proof));
  for (const patch of [{ result: 'BUILD_PASSED_ONLY' }, { pm2CandidateVerified: false }, { versionCode: 132 }, { sha256: 'c'.repeat(64) }, { bytes: 1 }])
    assert.throws(() => prepareModuleUpdate(manifest, review, { ...proof, ...patch }));
});
