const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const c = require('./contract.cjs'),
  m = require('./migrate.cjs'),
  a = require('./activate.cjs');
const { assertPolicyDelta } = require('./enable.cjs');
test('Only reviewed Campaigns policy can change during release enablement', () => {
  const before = { billing: { state: 'ACTIVE', roles: ['BROKER_ADMIN'] }, campaigns: { state: 'COMING_SOON', roles: ['SUPER_ADMIN', 'BROKER_ADMIN'] } };
  const after = { ...before, campaigns: { state: 'ACTIVE', roles: ['SUPER_ADMIN', 'BROKER_ADMIN', 'BROKER_AGENT'] } };
  assertPolicyDelta(before, after);
  assert.throws(() => assertPolicyDelta(before, { ...after, billing: { ...before.billing, state: 'HIDDEN' } }));
  assert.throws(() => assertPolicyDelta(before, { ...after, campaigns: { state: 'ACTIVE', roles: ['BROKER_AGENT'] } }));
});
const root = process.cwd(),
  pin = 'd81a7b08d680112423c1ecf3a9a29f21bd06e8b4';
test('Exact143 baseline permits only four immutable additive Campaigns migrations', () => {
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
  assert.deepEqual(c.OMIT.CampaignRecipient, ['claimedAt']);
  assert(c.digestSQL('Campaign', true).includes('recipientLimit'));
  assert(!c.digestSQL('Campaign', false).includes(' - ARRAY['));
  for (let t of ['User', 'InventoryItem', 'Payment', 'Subscription']) assert(!c.digestSQL(t, true).includes(' - ARRAY['));
  assert(c.digestSQL('_prisma_migrations', true).includes('20261214060000_campaign_lifecycle'));
  const rows = { User: { count: '1', digest: 'x' } };
  c.assertPreserved(rows, structuredClone(rows));
  assert.throws(() => c.assertPreserved(rows, { User: { count: '1', digest: 'changed' } }));
  c.assertChecks({ campaignDefaults: 0, recipientClaims: 0 });
  assert.throws(() => c.assertChecks({ campaignDefaults: 1, recipientClaims: 0 }));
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
      database: 'brokeriq_restore_campaigns_guard',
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
    result: 'CAMPAIGNS_SCRATCH_MIGRATIONS_PRESERVED',
    commit: pin,
    baselineCommit: c.BASELINE,
    scratchDatabase: b.database,
    backupDumpSha256: b.dumpSha256,
    backupVerifiedAt: b.verifiedAt,
    existingRowsPreserved: true,
    applicationStarted: false,
    originalTablesVerified: 1,
    migrations: c.MIGRATIONS,
    checks: { campaignDefaults: 0, recipientClaims: 0 },
    verifiedAt: new Date(now - 10000).toISOString(),
  };
  c.assertRehearsal(r, pin, b, man);
  for (const x of [
    { commit: 'wrong' },
    { existingRowsPreserved: false },
    { applicationStarted: true },
    { checks: { campaignDefaults: 1, recipientClaims: 0 } },
  ])
    assert.throws(() => c.assertRehearsal({ ...r, ...x }, pin, b, man));
});
test('Scratch cannot inherit provider settings or target production', () => {
  let e = m.scratchEnv('brokeriq_restore_campaigns_guard', 5432);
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
