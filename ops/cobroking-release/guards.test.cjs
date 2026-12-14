const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const c = require('./contract.cjs'),
  m = require('./migrate.cjs'),
  a = require('./activate.cjs');
const { assertPolicyDelta } = require('./enable.cjs');
test('Only reviewed Co-broking policy can change during release enablement', () => {
  const before = { billing: { state: 'ACTIVE', roles: ['BROKER_ADMIN'] }, cobroking: { state: 'COMING_SOON', roles: ['SUPER_ADMIN', 'BROKER_ADMIN'] } };
  const after = { ...before, cobroking: { state: 'ACTIVE', roles: ['SUPER_ADMIN', 'BROKER_ADMIN', 'BROKER_AGENT'] } };
  assertPolicyDelta(before, after);
  assert.throws(() => assertPolicyDelta(before, { ...after, billing: { ...before.billing, state: 'HIDDEN' } }));
  assert.throws(() => assertPolicyDelta(before, { ...after, cobroking: { state: 'ACTIVE', roles: ['BROKER_AGENT'] } }));
});
const root = process.cwd(),
  pin = 'fd595bebc333271418452599c44dc69eca34dd96';
test('Exact144 baseline permits only four immutable additive Co-broking migrations', () => {
  let prev = m.baselineFiles(root),
    next = Object.fromEntries(
      require('node:child_process')
        .execFileSync('git', ['ls-tree', '-r', '--name-only', pin, '--', 'apps/api/prisma/migrations'], { cwd: root, encoding: 'utf8' })
        .trim()
        .split('\n')
        .filter((name) => name.endsWith('/migration.sql'))
        .map((name) => [name.split('/').at(-2), c.sha(require('node:child_process').execFileSync('git', ['show', pin + ':' + name], { cwd: root }))]),
    );
  c.assertDelta(prev, next);
  assert.equal(Object.keys(c.MIGRATIONS).length, 4);
  assert.throws(() => c.assertDelta(prev, { ...next, rogue: 'x' }));
  assert.throws(() => c.assertDelta(prev, { ...next, [Object.keys(prev)[0]]: 'changed' }));
  assert.throws(() => c.assertDelta(prev, { ...next, [Object.keys(c.MIGRATIONS)[0]]: 'changed' }));
});
test('Old table columns/rows retained; only new Prisma history is omitted', () => {
  assert.deepEqual(c.OMIT.CoBrokeRequest, ['networkId']);
  assert.equal(c.NEW_TABLES.length, 11);
  assert(c.digestSQL('CoBrokeRequest', true).includes('networkId'));
  assert(!c.digestSQL('CoBrokeRequest', false).includes(' - ARRAY['));
  for (let t of ['User', 'InventoryItem', 'Payment', 'Subscription']) assert(!c.digestSQL(t, true).includes(' - ARRAY['));
  assert(c.digestSQL('_prisma_migrations', true).includes('20261214080000_cobroking_circles'));
  const rows = { User: { count: '1', digest: 'x' } };
  c.assertPreserved(rows, structuredClone(rows));
  assert.throws(() => c.assertPreserved(rows, { User: { count: '1', digest: 'changed' } }));
  c.assertChecks({ coBrokeRows: 0, legacyNetworkLinks: 0 });
  assert.throws(() => c.assertChecks({ coBrokeRows: 1, legacyNetworkLinks: 0 }));
});
test('Reject missing/failed/duplicate migration history', () => {
  let h = Object.entries(c.MIGRATIONS).map(([migration_name, checksum]) => ({ migration_name, checksum, finished_at: new Date(), rolled_back_at: null }));
  c.assertHistory(c.MIGRATIONS, h);
  for (const v of [[], [...h, ...h], [{ ...h[0], finished_at: null }], [{ ...h[0], checksum: 'x' }]]) assert.throws(() => c.assertHistory(c.MIGRATIONS, v));
});
test('Backup and rehearsal require matching source/fresh exact restore', () => {
  const now = Date.now(),
    b = {
      result: 'VERIFIED_SCRATCH_RESTORE_NO_APPLICATION_STARTED',
      database: 'brokeriq_restore_cobroking_guard',
      snapshotStartedAt: new Date(now - 60000).toISOString(),
      verifiedAt: new Date(now - 30000).toISOString(),
      dumpSha256: 'd'.repeat(64),
      tablesVerified: 1,
      mediaFilesVerified: 1,
    },
    man = { release: c.releaseRoot(c.BASELINE), startedAt: b.snapshotStartedAt, dumpSha256: b.dumpSha256, database: [{ table: 'User' }], files: [{}] };
  c.assertBackup(b, man, b.dumpSha256, now);
  assert.throws(() => c.assertBackup({ ...b, mediaFilesVerified: 0 }, man, b.dumpSha256, now));
  assert.throws(() => c.assertBackup({ ...b, snapshotStartedAt: new Date(now - 7200001).toISOString() }, man, b.dumpSha256, now));
  const r = {
    result: 'COBROKING_SCRATCH_MIGRATIONS_PRESERVED',
    commit: pin,
    baselineCommit: c.BASELINE,
    scratchDatabase: b.database,
    backupDumpSha256: b.dumpSha256,
    backupVerifiedAt: b.verifiedAt,
    existingRowsPreserved: true,
    applicationStarted: false,
    originalTablesVerified: 1,
    migrations: c.MIGRATIONS,
    checks: { coBrokeRows: 0, legacyNetworkLinks: 0 },
    verifiedAt: new Date(now - 10000).toISOString(),
  };
  c.assertRehearsal(r, pin, b, man);
  for (const x of [{ commit: 'wrong' }, { existingRowsPreserved: false }, { applicationStarted: true }, { checks: { coBrokeRows: 1, legacyNetworkLinks: 0 } }])
    assert.throws(() => c.assertRehearsal({ ...r, ...x }, pin, b, man));
});
test('Scratch cannot inherit provider settings or target production', () => {
  let e = m.scratchEnv('brokeriq_restore_cobroking_guard', 5432);
  assert.equal(e.JOBS_ENABLED, 'false');
  assert(!e.STRIPE_SECRET_KEY);
  assert.throws(() => m.scratchEnv('brokeriq_b2b_20261015', 5433));
});
test('Only exact new candidate BrokerIQ processes may start; neighbors unchanged', () => {
  let p = ['api', 'web'].map((k) => ({
    name: 'brokeriq-' + k,
    cwd: c.releaseRoot(pin) + '/apps/' + k,
    script: k === 'api' ? 'dist/src/main.js' : 'node_modules/next/dist/bin/next',
    interpreter: c.BASE + '/runtime/node/bin/node',
  }));
  a.assertCandidateProcesses(p, pin);
  assert.throws(() => a.assertCandidateProcesses([{ ...p[0], cwd: '/tmp/wrong' }, p[1]], pin));
  const n = { name: 'neighbor', pid: 4, pm2_env: { status: 'online', pm_cwd: '/srv/neighbor', pm_exec_path: '/srv/neighbor/index.js', restart_time: 0 } };
  a.assertNeighbors([n], [structuredClone(n)]);
  assert.throws(() => a.assertNeighbors([n], [{ ...n, pid: 5 }]));
});

test('Activation rejects generic smoke without Co-broking and private boundary checks', () => {
  const at = new Date().toISOString(),
    dump = 'd'.repeat(64);
  const ci = { headSha: pin, status: 'completed', conclusion: 'success', url: 'https://github.com/gityash2024/BrokerIQ/actions/runs/1' };
  const review = { testedCommit: pin, userApprovedAt: at, evidencePath: 'reviewed/screenshots', moduleKey: 'cobroking', platforms: ['web', 'android'] };
  const backup = { dumpSha256: dump, verifiedAt: at };
  const live = {
    result: 'COBROKING_LIVE_MIGRATIONS_PRESERVED',
    commit: pin,
    baselineCommit: c.BASELINE,
    backupDumpSha256: dump,
    backupVerifiedAt: at,
    existingRowsPreserved: true,
    prismaHistoryVerified: true,
    applicationStarted: false,
    migrations: c.MIGRATIONS,
    checks: { coBrokeRows: 0, legacyNetworkLinks: 0 },
  };
  const smoke = {
    result: 'COBROKING_CANDIDATE_SMOKE_PASSED',
    commit: pin,
    jobsDisabled: true,
    oldClientCompatible: true,
    firmIsolation: true,
    campaignApproval: true,
    permissionLifecycle: true,
    privacyAndFinancialRegression: true,
    coBrokingApproval: true,
    acceptedFirmAndPrivateDocumentBoundaries: true,
    verifiedAt: at,
  };
  a.assertReleaseEvidence(pin, ci, smoke, review, backup, live);
  for (const field of ['coBrokingApproval', 'acceptedFirmAndPrivateDocumentBoundaries', 'campaignApproval']) {
    const incomplete = { ...smoke };
    delete incomplete[field];
    assert.throws(() => a.assertReleaseEvidence(pin, ci, incomplete, review, backup, live));
  }
});
