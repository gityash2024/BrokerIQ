#!/usr/bin/env node
// Explicit cobroking activation only. Never migrates, stops prior API, restores data, or starts an older API.
const fs = require('node:fs');
const cp = require('node:child_process');
const path = require('node:path');
const c = require('./contract.cjs');
const stamp = (app) => ({
  name: app.name,
  pid: app.pid,
  status: app.pm2_env.status,
  cwd: app.pm2_env.pm_cwd,
  script: app.pm2_env.pm_exec_path,
  restarts: app.pm2_env.restart_time,
});
function assertReleaseEvidence(pin, ci, smoke, review, backup, live) {
  c.assert(
    ci.headSha === pin &&
      ci.status === 'completed' &&
      ci.conclusion === 'success' &&
      /^https:\/\/github\.com\/gityash2024\/BrokerIQ\/actions\/runs\/\d+$/.test(ci.url || ''),
    'Exact completed successful CI evidence required',
  );
  c.assert(
    review.testedCommit === pin &&
      Number.isFinite(Date.parse(review.userApprovedAt)) &&
      Date.parse(review.userApprovedAt) <= Date.now() &&
      review.evidencePath &&
      review.moduleKey === 'cobroking' &&
      Array.isArray(review.platforms) &&
      JSON.stringify([...review.platforms].sort()) === JSON.stringify(['android', 'web']),
    'Reviewed Web/Android cobroking UI evidence required',
  );
  c.assert(
    smoke.result === 'COBROKING_CANDIDATE_SMOKE_PASSED' &&
      smoke.commit === pin &&
      smoke.jobsDisabled === true &&
      smoke.oldClientCompatible === true &&
      smoke.firmIsolation === true &&
      smoke.campaignApproval === true &&
      smoke.coBrokingApproval === true &&
      smoke.acceptedFirmAndPrivateDocumentBoundaries === true &&
      smoke.permissionLifecycle === true &&
      smoke.privacyAndFinancialRegression === true &&
      Number.isFinite(Date.parse(smoke.verifiedAt)) &&
      Date.parse(smoke.verifiedAt) <= Date.now(),
    'Actual fresh disabled-worker cobroking and previous-flow smoke required',
  );
  c.assert(
    live.result === 'COBROKING_LIVE_MIGRATIONS_PRESERVED' &&
      live.commit === pin &&
      live.baselineCommit === c.BASELINE &&
      live.backupDumpSha256 === backup.dumpSha256 &&
      live.backupVerifiedAt === backup.verifiedAt &&
      live.existingRowsPreserved === true &&
      live.prismaHistoryVerified === true &&
      live.applicationStarted === false &&
      c.entries(live.migrations || {}) === c.entries(c.MIGRATIONS),
    'Exact live migration preservation evidence required',
  );
  c.assertChecks(live.checks || {});
}
function assertNeighbors(before, after) {
  const normalized = (apps) =>
    apps
      .filter((app) => !['brokeriq-api', 'brokeriq-web'].includes(app.name))
      .map(stamp)
      .sort((a, b) => a.name.localeCompare(b.name));
  c.assert(JSON.stringify(normalized(before)) === JSON.stringify(normalized(after)), 'Neighbor service process changed');
}
function assertCandidateProcesses(apps, pin) {
  const root = c.releaseRoot(pin);
  c.assert(Array.isArray(apps), 'Candidate process configuration required');
  for (const [name, kind, entry] of [
    ['brokeriq-api', 'api', 'dist/src/main.js'],
    ['brokeriq-web', 'web', 'node_modules/next/dist/bin/next'],
  ]) {
    const matches = apps.filter((app) => app.name === name);
    c.assert(
      matches.length === 1 &&
        matches[0].cwd === root + '/apps/' + kind &&
        typeof matches[0].script === 'string' &&
        path.resolve(matches[0].cwd, matches[0].script) === root + '/apps/' + kind + '/' + entry &&
        matches[0].interpreter === c.BASE + '/runtime/node/bin/node',
      'Exact candidate ' + name + ' configuration required before any service starts',
    );
  }
}
function runTool(root, file, args) {
  return cp.execFileSync(process.execPath, [root + '/ops/' + file, ...args], { encoding: 'utf8', timeout: 180000, maxBuffer: 1048576 });
}
async function activate(pin, backupDir, reviewFile, ciFile) {
  c.assert(
    /^[a-f0-9]{40}$/.test(pin || '') && pin !== c.BASELINE && /^\/opt\/brokeriq\/backups\/production-\d{8}T\d{6}Z$/.test(backupDir || ''),
    'Exact candidate and scoped backup required',
  );
  const root = c.releaseRoot(pin),
    previous = c.releaseRoot(c.BASELINE),
    stateFile = root + '/.cobroking-activation-state.json';
  c.assert(fs.realpathSync(c.BASE + '/current') === previous && !fs.existsSync(stateFile), 'Initial Build144 release and unused activation state required');
  const manifest = c.verifyManifest(root, pin),
    oldManifest = c.verifyManifest(previous, c.BASELINE);
  c.assert(manifest.android.versionCode > oldManifest.android.versionCode, 'New APK must upgrade Build144');
  c.assertDelta(c.migrationFiles(previous), c.migrationFiles(root));
  const backup = c.readJSON(backupDir + '/offhost-restore-proof.json'),
    backupManifest = c.readJSON(backupDir + '/manifest.json');
  c.assertBackup(backup, backupManifest, c.sha(fs.readFileSync(backupDir + '/database.dump')));
  c.assertRehearsal(c.readJSON(root + '/.cobroking-migration-rehearsal.json'), pin, backup, backupManifest);
  const review = c.readJSON(reviewFile),
    smoke = c.readJSON(root + '/.cobroking-candidate-smoke.json'),
    live = c.readJSON(root + '/.cobroking-live-migration.json');
  assertReleaseEvidence(pin, c.readJSON(ciFile), smoke, review, backup, live);
  const before = await c.withPM2((call) => call('list'));
  c.assertPreviousProcesses(before);
  await c.requireMaintenance();
  const env = c.privateEnv();
  const { PrismaClient } = require(root + '/apps/api/node_modules/@prisma/client');
  const db = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } }, log: [] });
  try {
    c.assertHistory(c.migrationFiles(root), await db.$queryRawUnsafe('SELECT migration_name,checksum,finished_at,rolled_back_at FROM "_prisma_migrations"'));
  } finally {
    await db.$disconnect();
  }
  // Existing accepted history is retained before adding this module's new release entry.
  manifest.moduleUpdates = oldManifest.moduleUpdates || [];
  const candidatePids = [];
  for (const kind of ['api', 'web']) {
    const pid = fs.readFileSync(root + '/.' + kind + '-smoke.pid', 'utf8').trim();
    c.assert(/^\d+$/.test(pid) && fs.realpathSync('/proc/' + pid + '/cwd') === root + '/apps/' + kind, 'Exact candidate smoke process required');
    c.assert(
      fs
        .readFileSync('/proc/' + pid + '/environ')
        .toString()
        .split('\0')
        .includes('JOBS_ENABLED=false'),
      'Candidate smoke workers must be disabled',
    );
    candidatePids.push(Number(pid));
  }
  // If the old Next process has not indexed the APK, explicitly refresh only the
  // unchanged BrokerIQ Web, inspect, then retry before an activation state exists.
  runTool(root, 'prepublish-staging-apk.cjs', [pin, manifest.android.sha256]);
  fs.writeFileSync(
    stateFile,
    JSON.stringify(
      {
        commit: pin,
        baselineCommit: c.BASELINE,
        backupDumpSha256: backup.dumpSha256,
        review,
        processes: before.map(stamp),
        startedAt: new Date().toISOString(),
      },
      null,
      2,
    ) + '\n',
    { mode: 0o600, flag: 'wx' },
  );
  for (const pid of candidatePids) process.kill(pid, 'SIGTERM');
  const publishedAt = new Date().toISOString();
  manifest.portals.publishedAt = publishedAt;
  manifest.android.publishedAt = publishedAt;
  fs.writeFileSync(root + '/release-manifest.json', JSON.stringify(manifest, null, 2) + '\n', { mode: 0o644 });
  const link = c.BASE + '/current-cobroking-' + pin.slice(0, 12);
  fs.symlinkSync(root, link);
  fs.renameSync(link, c.BASE + '/current');
  try {
    assertCandidateProcesses(require(c.BASE + '/ecosystem.config.js').apps, pin);
    runTool(root, 'start-pinned-processes.cjs', [c.BASE + '/ecosystem.config.js']);
    let proof;
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        proof = runTool(root, 'verify-active-staging-release.cjs', [pin, String(manifest.android.versionCode), manifest.android.sha256]);
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    c.assert(proof, 'Public API/Web/APK acceptance failed');
    fs.writeFileSync(root + '/.strict-release-verification.json', proof, { mode: 0o600 });
    const after = await c.withPM2((call) => call('list'));
    assertNeighbors(before, after);
    runTool(root, 'cobroking-release/enable.cjs', [pin, reviewFile]);
    const runtime = runTool(root, 'update-active-release.cjs', [pin]);
    fs.writeFileSync(root + '/.runtime-release-verification.json', runtime, { mode: 0o600 });
    runTool(root, 'module-release-record.cjs', [reviewFile]);
    const result = {
      result: 'COBROKING_PINNED_RELEASE_ACTIVATED',
      commit: pin,
      versionCode: manifest.android.versionCode,
      backupDumpSha256: backup.dumpSha256,
      moduleHistoryRetained: true,
      neighborsUnchanged: true,
      physicalDeviceAcceptance: false,
      verifiedAt: new Date().toISOString(),
    };
    fs.writeFileSync(root + '/.cobroking-release-verified.json', JSON.stringify(result, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    console.log(JSON.stringify(result));
  } catch {
    throw Error(
      'COBROKING_RELEASE_NOT_ACCEPTED: retain candidate/schema for operator repair. No automatic API rollback, restore, downgrade or unrelated service restart was performed.',
    );
  }
}
module.exports = { assertReleaseEvidence, assertNeighbors, assertCandidateProcesses, activate };
if (require.main === module) {
  const [mode, ...args] = process.argv.slice(2);
  c.assert(mode === '--activate-reviewed', 'Explicit reviewed activation required');
  if (process.env.BROKERIQ_COBROKING_ACTIVATION_LOCKED !== '1') {
    const result = cp.spawnSync('flock', ['-n', c.BASE + '/activation.lock', process.execPath, __filename, mode, ...args], {
      env: { ...process.env, PM2_HOME: '/root/.pm2', BROKERIQ_COBROKING_ACTIVATION_LOCKED: '1' },
      stdio: 'inherit',
    });
    process.exitCode = result.status ?? 1;
  } else
    activate(...args).catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
