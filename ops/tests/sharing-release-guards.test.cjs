const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const contract = require('../verify-sharing-recovery.cjs');
const pin = 'a'.repeat(40),
  previousRoot = contract.releaseRoot(contract.PREVIOUS_COMMIT);
const previous = { baseline: 'b'.repeat(64) },
  candidate = { ...previous, ...contract.MIGRATIONS };
test('Sharing delta allows exactly the four reviewed immutable SQL files', () => {
  contract.assertMigrationDelta(previous, candidate);
  assert.throws(() => contract.assertMigrationDelta(previous, { ...candidate, unexpected: 'x' }));
  assert.throws(() => contract.assertMigrationDelta(previous, { ...candidate, baseline: 'changed' }));
  for (const migration of Object.keys(contract.MIGRATIONS)) {
    assert.throws(() => contract.assertMigrationDelta(previous, { ...candidate, [migration]: 'changed' }));
    const missing = { ...candidate };
    delete missing[migration];
    assert.throws(() => contract.assertMigrationDelta(previous, missing));
  }
});
test('Applied history rejects missing, unfinished, duplicated, extra and changed migrations', () => {
  const rows = Object.entries(candidate).map(([migration_name, checksum]) => ({ migration_name, checksum, finished_at: new Date(), rolled_back_at: null }));
  contract.assertAppliedHistory(candidate, rows);
  for (const invalid of [
    rows.slice(1),
    [...rows, rows[0]],
    [...rows, { migration_name: 'extra', finished_at: new Date() }],
    rows.map((row, i) => (i ? row : { ...row, checksum: 'wrong' })),
    rows.map((row, i) => (i ? row : { ...row, finished_at: null })),
    rows.map((row, i) => (i ? row : { ...row, rolled_back_at: new Date() })),
  ])
    assert.throws(() => contract.assertAppliedHistory(candidate, invalid));
});
test('Fresh actual restore proof must bind the full snapshot, dump and previous release', () => {
  const now = Date.now(),
    snapshot = new Date(now - 60000).toISOString(),
    digest = 'c'.repeat(64);
  const proof = {
    result: 'VERIFIED_SCRATCH_RESTORE_NO_APPLICATION_STARTED',
    database: 'brokeriq_restore_sharing_test',
    snapshotStartedAt: snapshot,
    verifiedAt: new Date(now - 30000).toISOString(),
    dumpSha256: digest,
    tablesVerified: 2,
    mediaFilesVerified: 3,
  };
  const manifest = { release: previousRoot, startedAt: snapshot, dumpSha256: digest, database: [{}, {}], files: [{}, {}, {}] };
  contract.assertFreshBackup(proof, manifest, digest, previousRoot, now);
  for (const change of [
    { result: 'BACKUP_CREATED' },
    { database: 'brokeriq_b2b_20261015' },
    { mediaFilesVerified: 0 },
    { dumpSha256: 'wrong' },
    { snapshotStartedAt: new Date(now - 3 * 3600000).toISOString() },
    { verifiedAt: new Date(now + 60000).toISOString() },
  ])
    assert.throws(() => contract.assertFreshBackup({ ...proof, ...change }, manifest, digest, previousRoot, now));
  assert.throws(() => contract.assertFreshBackup(proof, { ...manifest, release: '/tmp/unreviewed' }, digest, previousRoot, now));
});
test('Rehearsal binds this candidate and actual restored snapshot without assuming old API compatibility', () => {
  const backup = { dumpSha256: 'd'.repeat(64), verifiedAt: new Date(Date.now() - 60000).toISOString(), database: 'brokeriq_restore_sharing_test' };
  const proof = {
    result: 'SHARING_ADDITIVE_MIGRATIONS_REHEARSED',
    commit: pin,
    backupDumpSha256: backup.dumpSha256,
    backupVerifiedAt: backup.verifiedAt,
    scratchDatabase: backup.database,
    existingRowsPreserved: true,
    oldClientCompatible: true,
    privacyAwareRecoveryPassed: true,
    recoveredApiCommit: pin,
    migrations: contract.MIGRATIONS,
    verifiedAt: new Date().toISOString(),
  };
  contract.assertRehearsal(proof, pin, backup);
  for (const change of [
    { commit: contract.PREVIOUS_COMMIT },
    { recoveredApiCommit: contract.PREVIOUS_COMMIT },
    { existingRowsPreserved: false },
    { privacyAwareRecoveryPassed: false },
    { backupDumpSha256: 'wrong' },
    { migrations: {} },
  ])
    assert.throws(() => contract.assertRehearsal({ ...proof, ...change }, pin, backup));
});
function app(name, root, pid) {
  return {
    name,
    pid,
    pm2_env: {
      status: 'online',
      pm_cwd: root + '/apps/' + (name === 'brokeriq-api' ? 'api' : 'web'),
      pm_exec_path: root + '/apps/' + (name === 'brokeriq-api' ? 'api/dist/src/main.js' : 'web/node_modules/next/dist/bin/next'),
      restart_time: 0,
    },
  };
}
test('Web recovery rejects old API, API restart and any unrelated process change', () => {
  const root = contract.releaseRoot(pin),
    before = [app('brokeriq-api', root, 41), app('brokeriq-web', root, 42), app('another-product', '/unrelated', 9)];
  const after = [before[0], app('brokeriq-web', previousRoot, 43), before[2]];
  contract.assertOnlyWebChanged(before, after, root);
  for (const invalid of [
    [app('brokeriq-api', previousRoot, 41), after[1], after[2]],
    [app('brokeriq-api', root, 99), after[1], after[2]],
    [after[0], after[1], app('another-product', '/unrelated', 100)],
    after.slice(0, 2),
  ])
    assert.throws(() => contract.assertOnlyWebChanged(before, invalid, root));
});
test('Previous APK never causes a minimum-version security downgrade', () => {
  assert.equal(contract.versionAtMost('2.3.90', '2.3.91'), true);
  assert.equal(contract.versionAtMost('2.3.91', '2.3.91'), true);
  assert.equal(contract.versionAtMost('2.3.92', '2.3.91'), false);
  assert.equal(contract.versionAtMost('3.0.0', '2.99.99'), false);
  assert.throws(() => contract.versionAtMost('latest', '2.3.91'));
  assert.throws(() => contract.releaseRoot('../../other-product'));
});
test('Verified old Web marker requires a complete candidate-local actual Next build', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'brokeriq-recovery-guard-')));
  const web = root + '/apps/web',
    next = web + '/.next';
  try {
    fs.mkdirSync(next + '/server/app', { recursive: true });
    fs.mkdirSync(web + '/node_modules/next/dist/bin', { recursive: true });
    fs.writeFileSync(web + '/node_modules/next/dist/bin/next', 'verified executable fixture');
    const files = ['.next/BUILD_ID', '.next/build-manifest.json', '.next/server/app-paths-manifest.json'];
    for (const file of files) fs.writeFileSync(web + '/' + file, file.endsWith('BUILD_ID') ? 'build132' : '{}');
    const artifact = { version: 1, appDir: web, config: { distDir: '.next' }, files };
    fs.writeFileSync(next + '/required-server-files.json', JSON.stringify(artifact));
    assert.equal(contract.verifyWebBuild(root).buildId, 'build132');
    fs.writeFileSync(next + '/required-server-files.json', JSON.stringify({ ...artifact, appDir: '/another/release/apps/web' }));
    assert.throws(() => contract.verifyWebBuild(root));
    fs.writeFileSync(next + '/required-server-files.json', JSON.stringify(artifact));
    fs.unlinkSync(next + '/BUILD_ID');
    assert.throws(() => contract.verifyWebBuild(root));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
