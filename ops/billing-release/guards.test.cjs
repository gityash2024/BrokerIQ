const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const c = require('./contract.cjs');
const m = require('./migrate.cjs');
const a = require('./activate.cjs');
const pin = 'b'.repeat(40),
  now = Date.now();
const backup = {
  result: 'VERIFIED_SCRATCH_RESTORE_NO_APPLICATION_STARTED',
  database: 'brokeriq_restore_billing_test',
  snapshotStartedAt: new Date(now - 60000).toISOString(),
  verifiedAt: new Date(now - 30000).toISOString(),
  dumpSha256: 'd'.repeat(64),
  tablesVerified: 2,
  mediaFilesVerified: 1,
};
const manifest = {
  release: c.releaseRoot(c.BASELINE),
  startedAt: backup.snapshotStartedAt,
  dumpSha256: backup.dumpSha256,
  database: [{ table: 'User' }, { table: 'BrokerInvite' }],
  files: [{}],
};
const checks = { newGrantRows: 0, newActivationRows: 0, invalidPaymentDefaults: 0, legacyTrialClaims: 0, legacyTrialMismatches: 0 };
const rehearsal = {
  result: 'BILLING_SCRATCH_MIGRATIONS_PRESERVED',
  commit: pin,
  baselineCommit: c.BASELINE,
  scratchDatabase: backup.database,
  backupDumpSha256: backup.dumpSha256,
  backupVerifiedAt: backup.verifiedAt,
  existingRowsPreserved: true,
  applicationStarted: false,
  originalTablesVerified: 2,
  migrations: c.MIGRATIONS,
  checks,
  verifiedAt: new Date(now - 20000).toISOString(),
};
const root = process.env.BROKERIQ_REVIEW_SOURCE_ROOT || path.resolve(__dirname, '../..');
test('Only the two reviewed immutable billing SQL files may extend Build135', () => {
  const previous = m.baselineFiles(root),
    next = c.migrationFiles(root);
  c.assertDelta(previous, next);
  assert.throws(() => c.assertDelta(previous, { ...next, unreviewed: 'x' }));
  const existing = Object.keys(previous)[0];
  assert.throws(() => c.assertDelta(previous, { ...next, [existing]: 'changed' }));
  for (const [name, hash] of Object.entries(c.MIGRATIONS)) {
    assert.equal(c.sha(fs.readFileSync(path.join(root, 'apps/api/prisma/migrations', name, 'migration.sql'))), hash);
    assert.throws(() => c.assertDelta(previous, { ...next, [name]: 'changed' }));
  }
});
test('Migration history rejects failed, duplicated, missing and altered entries', () => {
  const history = Object.entries(c.MIGRATIONS).map(([migration_name, checksum]) => ({
    migration_name,
    checksum,
    finished_at: new Date(),
    rolled_back_at: null,
  }));
  c.assertHistory(c.MIGRATIONS, history);
  for (const rows of [
    history.slice(1),
    [...history, history[0]],
    [{ ...history[0], finished_at: null }, history[1]],
    [{ ...history[0], checksum: 'x' }, history[1]],
  ])
    assert.throws(() => c.assertHistory(c.MIGRATIONS, rows));
});
test('Preservation excludes only reviewed new columns and new migration rows', () => {
  assert.deepEqual(c.OMIT, { Payment: ['checkoutKey', 'provider', 'stripeCheckoutSessionId', 'stripePaymentIntentId'] });
  assert(!c.digestSQL('Payment').includes(' - ARRAY['));
  assert(c.digestSQL('Payment', true).includes("'checkoutKey','provider','stripeCheckoutSessionId','stripePaymentIntentId'"));
  assert(!c.digestSQL('ClientInvoice', true).includes(' - ARRAY['));
  assert(!c.digestSQL('Deal', true).includes(' - ARRAY['));
  assert(!c.digestSQL('_prisma_migrations').includes('WHERE'));
  assert.equal((c.digestSQL('_prisma_migrations', true).match(/20261209/g) || []).length, 2);
  const rows = { User: { count: '4', digest: 'abc' }, ClientInvoice: { count: '2', digest: 'def' } };
  c.assertPreserved(rows, structuredClone(rows));
  assert.throws(() => c.assertPreserved(rows, { ...rows, User: { count: '4', digest: 'changed' } }));
  assert.throws(() => c.assertPreserved(rows, { User: rows.User }));
});
test('Fresh complete backup must bind the actual Build135 snapshot and dump', () => {
  c.assertBackup(backup, manifest, backup.dumpSha256, now);
  for (const override of [
    { result: 'invented' },
    { tablesVerified: 1 },
    { mediaFilesVerified: 0 },
    { dumpSha256: 'wrong' },
    { verifiedAt: new Date(now + 60000).toISOString() },
    { snapshotStartedAt: new Date(now - 7200001).toISOString() },
  ])
    assert.throws(() => c.assertBackup({ ...backup, ...override }, manifest, backup.dumpSha256, now));
  assert.throws(() => c.assertBackup(backup, { ...manifest, release: c.releaseRoot(pin) }, backup.dumpSha256, now));
});
test('Scratch rehearsal cannot be reused from another pin, backup, table count or mutation', () => {
  c.assertRehearsal(rehearsal, pin, backup, manifest);
  for (const override of [
    { commit: 'c'.repeat(40) },
    { baselineCommit: pin },
    { backupDumpSha256: 'wrong' },
    { originalTablesVerified: 1 },
    { applicationStarted: true },
    { existingRowsPreserved: false },
    { migrations: {} },
    { checks: { ...checks, invalidPaymentDefaults: 1 } },
  ])
    assert.throws(() => c.assertRehearsal({ ...rehearsal, ...override }, pin, backup, manifest));
});
test('Scratch environment cannot target live or inherit application/provider settings', () => {
  const env = m.scratchEnv('brokeriq_restore_billing_test', 55438);
  assert(new URL(env.DATABASE_URL).hostname === '127.0.0.1');
  assert.equal(new URL(env.DATABASE_URL).port, '55438');
  assert.equal(env.JOBS_ENABLED, 'false');
  assert(!Object.hasOwn(env, 'STRIPE_SECRET_KEY'));
  assert.throws(() => m.scratchEnv('brokeriq_b2b_20261015', 5433));
  assert.throws(() => m.scratchEnv('brokeriq_restore_safe', 1));
});
const previousApps = () =>
  [
    ['brokeriq-api', 'api', 'stopped', 0],
    ['brokeriq-web', 'web', 'online', 22],
  ].map(([name, kind, status, pid]) => ({
    name,
    pid,
    pm2_env: {
      status,
      pm_cwd: c.releaseRoot(c.BASELINE) + '/apps/' + kind,
      pm_exec_path: c.releaseRoot(c.BASELINE) + '/apps/' + kind + '/' + (kind === 'api' ? 'dist/src/main.js' : 'node_modules/next/dist/bin/next'),
      restart_time: 0,
    },
  }));
test('Only exact Build135 Web online and API paused is an accepted migration window', () => {
  c.assertPreviousProcesses(previousApps());
  const apps = previousApps();
  apps[0].pid = 23;
  apps[0].pm2_env.status = 'online';
  assert.throws(() => c.assertPreviousProcesses(apps));
  assert.throws(() => c.assertPreviousProcesses(previousApps().slice(1)));
  const other = previousApps();
  other[1].pm2_env.pm_cwd = '/opt/other-product';
  assert.throws(() => c.assertPreviousProcesses(other));
});
test('Activation rejects incomplete CI, missing approval and failed prior-flow smoke', () => {
  const ci = { headSha: pin, status: 'completed', conclusion: 'success', url: 'https://github.com/gityash2024/BrokerIQ/actions/runs/123' };
  const review = {
    testedCommit: pin,
    userApprovedAt: new Date(now - 10000).toISOString(),
    evidencePath: '/private/review.json',
    moduleKey: 'billing',
    platforms: ['web', 'android'],
  };
  const smoke = {
    result: 'BILLING_CANDIDATE_SMOKE_PASSED',
    commit: pin,
    jobsDisabled: true,
    oldClientCompatible: true,
    firmIsolation: true,
    subscriptionLifecycle: true,
    grantAndTrialPolicy: true,
    privacyAndFinancialRegression: true,
    verifiedAt: new Date(now - 5000).toISOString(),
  };
  const live = { ...rehearsal, result: 'BILLING_LIVE_MIGRATIONS_PRESERVED', prismaHistoryVerified: true };
  a.assertReleaseEvidence(pin, ci, smoke, review, backup, live);
  for (const override of [{ headSha: 'e'.repeat(40) }, { conclusion: 'failure' }, { status: 'in_progress' }, { url: 'https://example.com/ci' }])
    assert.throws(() => a.assertReleaseEvidence(pin, { ...ci, ...override }, smoke, review, backup, live));
  assert.throws(() => a.assertReleaseEvidence(pin, ci, smoke, { ...review, platforms: ['web'] }, backup, live));
  for (const key of ['jobsDisabled', 'oldClientCompatible', 'firmIsolation', 'subscriptionLifecycle', 'grantAndTrialPolicy', 'privacyAndFinancialRegression'])
    assert.throws(() => a.assertReleaseEvidence(pin, ci, { ...smoke, [key]: false }, review, backup, live));
  assert.throws(() => a.assertReleaseEvidence(pin, ci, smoke, review, backup, { ...live, prismaHistoryVerified: false }));
});
test('Neighbor service PID, restart count and path remain unchanged across activation', () => {
  const neighbor = {
    name: 'unrelated-api',
    pid: 99,
    pm2_env: { status: 'online', pm_cwd: '/opt/unrelated', pm_exec_path: '/opt/unrelated/api', restart_time: 0 },
  };
  const before = [...previousApps(), neighbor];
  a.assertNeighbors(before, [...previousApps(), structuredClone(neighbor)]);
  assert.throws(() => a.assertNeighbors(before, [...previousApps(), { ...neighbor, pid: 100 }]));
  assert.throws(() => a.assertNeighbors(before, previousApps()));
});
test('Candidate configuration rejects an old API or Web before starting either process', () => {
  const apps = [
    ['brokeriq-api', 'api', 'dist/src/main.js'],
    ['brokeriq-web', 'web', 'node_modules/next/dist/bin/next'],
  ].map(([name, kind, script]) => ({ name, cwd: c.releaseRoot(pin) + '/apps/' + kind, script, interpreter: c.BASE + '/runtime/node/bin/node' }));
  a.assertCandidateProcesses(apps, pin);
  a.assertCandidateProcesses([...apps, { name: 'unrelated-service' }], pin);
  for (let i = 0; i < apps.length; i++) {
    const stale = structuredClone(apps);
    stale[i].cwd = c.releaseRoot(c.BASELINE) + '/apps/' + (i ? 'web' : 'api');
    assert.throws(() => a.assertCandidateProcesses(stale, pin));
    const staleScript = structuredClone(apps);
    staleScript[i].script = stale[i].cwd + '/' + stale[i].script;
    assert.throws(() => a.assertCandidateProcesses(staleScript, pin));
  }
  assert.throws(() => a.assertCandidateProcesses(apps.slice(1), pin));
  assert.throws(() => a.assertCandidateProcesses([...apps, apps[0]], pin));
  assert.throws(() => a.assertCandidateProcesses([{ ...apps[0], interpreter: '/usr/bin/node' }, apps[1]], pin));
});

test('Billing migration never activates grants or rewrites legacy trial deadlines', () => {
  c.assertChecks({ ...checks, legacyTrialClaims: 3 });
  for (const override of [
    { newGrantRows: 1 },
    { newActivationRows: 1 },
    { legacyTrialMismatches: 1 },
    { legacyTrialClaims: -1 },
    { legacyTrialClaims: 1.5 },
    { extra: 0 },
  ])
    assert.throws(() => c.assertChecks({ ...checks, ...override }));
  assert.deepEqual(c.NEW_TABLES, ['PlanGrant', 'OrganizationTrial', 'BillingActivation']);
});
