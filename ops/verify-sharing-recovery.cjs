#!/usr/bin/env node
// Sharing release contract and read-only DEGRADED recovery verifier. Never imports AppModule.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const BASE = '/opt/brokeriq';
const PREVIOUS_COMMIT = 'f2dc373f05a451474b6b899281f6b1daf280d6e4';
const MIGRATIONS = Object.freeze({
  '20261207120000_inventory_sector_delegations': '97f18656f1cd077ecf93bbd11a6b692ef8474b3491cd9dc4bf3cb7b88615e4b5',
  '20261207140000_inventory_individual_access_mode': 'bb8021f46a04ffc2c0e22acc76271091045c5d67065fce1f6934a0227228bbb3',
  '20261207160000_inventory_half_media_privacy': '8a2db983e95d9df69cc621ba8efd768780a57b81b816b1296130425c1959cf49',
  '20261207163000_inventory_privacy_invalidation': 'f20f8e928ddb2254d0f7398092f29a37d45570f8fe67ae11d5605fe125cf5b25',
});
const assert = (ok, message) => {
  if (!ok) throw Error(message);
};
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
function releaseRoot(pin) {
  assert(/^[a-f0-9]{40}$/.test(pin || ''), 'Full tested commit required');
  return `${BASE}/releases/rc-${pin.slice(0, 12)}`;
}
function realDirectory(dir) {
  assert(fs.realpathSync(dir) === dir && fs.statSync(dir).isDirectory(), 'Real pinned release directory required');
}
function migrationFiles(root) {
  const folder = root + '/apps/api/prisma/migrations';
  return Object.fromEntries(
    fs
      .readdirSync(folder)
      .filter((name) => name !== 'migration_lock.toml')
      .sort()
      .map((name) => [name, sha(fs.readFileSync(path.join(folder, name, 'migration.sql')))]),
  );
}
function assertMigrationDelta(previous, candidate) {
  assert(Object.keys(candidate).length === Object.keys(previous).length + 4, 'Exactly four reviewed additive migrations required');
  for (const [name, digest] of Object.entries(previous)) assert(candidate[name] === digest, 'Existing migration changed');
  for (const [name, digest] of Object.entries(MIGRATIONS))
    assert(!Object.hasOwn(previous, name) && candidate[name] === digest, 'Reviewed Sharing migration hash mismatch');
  assert(
    Object.keys(candidate).every((name) => Object.hasOwn(previous, name) || Object.hasOwn(MIGRATIONS, name)),
    'Unreviewed migration detected',
  );
}
function assertAppliedHistory(expected, rows) {
  const live = rows.filter((row) => !row.rolled_back_at);
  assert(live.length === Object.keys(expected).length, 'Applied migration history differs from pinned source');
  for (const [name, digest] of Object.entries(expected)) {
    const matches = live.filter((row) => row.migration_name === name);
    assert(matches.length === 1 && matches[0].finished_at && matches[0].checksum === digest, 'Migration missing, unfinished, duplicated or changed');
  }
}
function assertFreshBackup(proof, manifest, actualDumpHash, previousRoot, now = Date.now()) {
  const started = Date.parse(proof.snapshotStartedAt),
    verified = Date.parse(proof.verifiedAt);
  assert(
    proof.result === 'VERIFIED_SCRATCH_RESTORE_NO_APPLICATION_STARTED' && /^brokeriq_restore_[a-z0-9_]+$/.test(proof.database || ''),
    'Actual offhost scratch restore proof required',
  );
  assert(
    Number.isFinite(started) && Number.isFinite(verified) && started <= verified && verified <= now + 30000 && now - started <= 2 * 3600000,
    'Backup/restore proof must be fresh (at most two hours)',
  );
  assert(manifest.release === previousRoot && manifest.startedAt === proof.snapshotStartedAt, 'Backup release/snapshot mismatch');
  assert(proof.dumpSha256 === actualDumpHash && manifest.dumpSha256 === actualDumpHash, 'Backup dump checksum/proof mismatch');
  assert(
    proof.tablesVerified === manifest.database?.length && proof.mediaFilesVerified === manifest.files?.length,
    'Restore proof does not cover the full snapshot',
  );
}
function assertRehearsal(proof, pin, backupProof) {
  assert(proof.result === 'SHARING_ADDITIVE_MIGRATIONS_REHEARSED' && proof.commit === pin, 'Pinned Sharing rehearsal proof required');
  assert(
    proof.backupDumpSha256 === backupProof.dumpSha256 && proof.backupVerifiedAt === backupProof.verifiedAt,
    'Rehearsal must use this actual verified restore',
  );
  assert(
    proof.scratchDatabase === backupProof.database &&
      proof.existingRowsPreserved === true &&
      proof.oldClientCompatible === true &&
      proof.privacyAwareRecoveryPassed === true &&
      proof.recoveredApiCommit === pin,
    'Data preservation and privacy-aware old-client recovery rehearsal required',
  );
  assert(
    proof.migrations && Object.keys(proof.migrations).length === 4 && Object.entries(MIGRATIONS).every(([name, digest]) => proof.migrations[name] === digest),
    'Rehearsed migration hashes differ',
  );
  assert(
    Date.parse(proof.verifiedAt) >= Date.parse(backupProof.verifiedAt) && Date.parse(proof.verifiedAt) <= Date.now() + 30000,
    'Invalid rehearsal verification time',
  );
}
function assertProcess(apps, name, root) {
  const entries = apps.filter((app) => app.name === name),
    kind = name === 'brokeriq-api' ? 'api' : 'web';
  const entry = kind === 'api' ? 'dist/src/main.js' : 'node_modules/next/dist/bin/next';
  assert(entries.length === 1, 'Exactly one scoped process required');
  const app = entries[0];
  assert(
    app.pid > 0 &&
      app.pm2_env?.status === 'online' &&
      app.pm2_env.pm_cwd === `${root}/apps/${kind}` &&
      app.pm2_env.pm_exec_path === `${root}/apps/${kind}/${entry}`,
    'Process does not execute expected pinned release',
  );
  return app;
}
function processStamp(app) {
  return {
    name: app.name,
    pid: app.pid,
    cwd: app.pm2_env.pm_cwd,
    script: app.pm2_env.pm_exec_path,
    restarts: app.pm2_env.restart_time,
    status: app.pm2_env.status,
  };
}
function assertOnlyWebChanged(before, after, candidate) {
  assertProcess(after, 'brokeriq-api', candidate);
  const retained = before
    .filter((app) => app.name !== 'brokeriq-web')
    .map(processStamp)
    .sort((a, b) => a.name.localeCompare(b.name));
  const current = after
    .filter((app) => app.name !== 'brokeriq-web')
    .map(processStamp)
    .sort((a, b) => a.name.localeCompare(b.name));
  assert(JSON.stringify(retained) === JSON.stringify(current), 'API or unrelated process changed during Web recovery');
}
function requireExistingDaemon() {
  for (const suffix of ['rpc.sock', 'pub.sock']) assert(fs.statSync('/root/.pm2/' + suffix).isSocket(), 'Existing PM2 daemon sockets required');
  const pid = fs.readFileSync('/root/.pm2/pm2.pid', 'utf8').trim();
  assert(/^\d+$/.test(pid) && fs.existsSync('/proc/' + pid), 'Existing PM2 daemon required; do not start another');
}
async function withPM2(run) {
  requireExistingDaemon();
  const pm2 = require('/usr/lib/node_modules/pm2');
  const call = (method, ...args) => new Promise((resolve, reject) => pm2[method](...args, (error, value) => (error ? reject(error) : resolve(value))));
  await call('connect');
  try {
    return await run(call);
  } finally {
    pm2.disconnect();
  }
}
function privateEnv() {
  const env = {};
  for (const line of fs.readFileSync(BASE + '/secrets/api.env', 'utf8').split('\n')) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (match) env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  const db = new URL(env.DATABASE_URL);
  assert(db.hostname === '127.0.0.1' && db.port === '5433' && db.pathname === '/brokeriq_b2b_20261015', 'Unexpected application database target');
  return { ...env, JOBS_ENABLED: 'false' };
}
async function withDatabase(candidate, work) {
  const { PrismaClient } = require(candidate + '/apps/api/node_modules/@prisma/client');
  const db = new PrismaClient({ datasources: { db: { url: privateEnv().DATABASE_URL } }, log: [] });
  try {
    return await work(db);
  } finally {
    await db.$disconnect();
  }
}
async function verifyLiveMigrations(candidate, expected) {
  await withDatabase(candidate, (db) =>
    db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      assertAppliedHistory(expected, await tx.$queryRawUnsafe('SELECT migration_name,checksum,finished_at,rolled_back_at FROM "_prisma_migrations"'));
      const triggers = await tx.$queryRawUnsafe(
        "SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('brokeriq_inventory_privacy_revision','brokeriq_inventory_contact_privacy_revision')",
      );
      assert(triggers.length === 2, 'Sharing privacy invalidation triggers missing');
      const [{ invalid }] = await tx.$queryRawUnsafe(
        'SELECT count(*)::int AS invalid FROM "InventoryDetailAccess" WHERE "accessMode" NOT IN (\'FULL\',\'HALF\') OR "accessMode" IS NULL',
      );
      assert(invalid === 0, 'Invalid persisted property access modes');
    }),
  );
}
function verifyWebBuild(root) {
  const web = root + '/apps/web',
    output = web + '/.next';
  assert(fs.realpathSync(output) === output, 'Real candidate-local Next build required');
  const id = fs.readFileSync(output + '/BUILD_ID', 'utf8').trim();
  assert(/^[A-Za-z0-9_-]{1,200}$/.test(id), 'Completed Next BUILD_ID required');
  const required = readJSON(output + '/required-server-files.json');
  assert(
    required.version === 1 && required.appDir === web && required.config?.distDir === '.next' && Array.isArray(required.files),
    'Next artifact must belong to the exact pinned Web directory',
  );
  for (const expected of ['.next/BUILD_ID', '.next/build-manifest.json', '.next/server/app-paths-manifest.json'])
    assert(required.files.includes(expected), 'Required Next build manifest entry missing');
  for (const file of required.files) {
    assert(
      typeof file === 'string' && file.startsWith('.next/') && !file.split('/').includes('..') && fs.statSync(web + '/' + file).isFile(),
      'Missing or unsafe Next server artifact',
    );
  }
  assert(fs.statSync(output + '/server/app').isDirectory(), 'Compiled App Router output required');
  if (required.config.output === 'standalone') assert(fs.statSync(output + '/standalone/apps/web/server.js').isFile(), 'Standalone server artifact missing');
  else assert(fs.statSync(web + '/node_modules/next/dist/bin/next').isFile(), 'Pinned Next server executable missing');
  return { buildId: id, requiredFilesSha256: sha(fs.readFileSync(output + '/required-server-files.json')) };
}
function verifyManifest(root, pin) {
  realDirectory(root);
  assert(cp.execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() === pin, 'Release source commit mismatch');
  cp.execFileSync('git', ['-C', root, 'diff', '--quiet']);
  cp.execFileSync('git', ['-C', root, 'diff', '--cached', '--quiet']);
  assert(fs.readFileSync(root + '/.candidate-build-complete', 'utf8').trim() === pin, 'Completed immutable release build required');
  verifyWebBuild(root);
  const compiled = readJSON(root + '/apps/api/dist/release.json');
  assert(compiled.commit === pin && fs.statSync(root + '/apps/api/dist/src/main.js').isFile(), 'Pinned compiled API identity required');
  const manifest = require(root + '/packages/shared/dist').releaseManifestSchema.parse(readJSON(root + '/release-manifest.json'));
  assert(manifest.portals.commit === pin && manifest.android.commit === pin, 'Web/APK/source release mismatch');
  const apk = manifest.android,
    filename = path.basename(apk.url);
  assert(
    apk.url === '/downloads/' + filename &&
      filename.endsWith('.apk') &&
      apk.certificateSha256 === 'd10762404de54b82b672efce4dedcb8d0ef5c39adb195b3444d52d49be8b35ce',
    'Unexpected signed APK identity',
  );
  const bytes = fs.readFileSync(root + '/apps/web/public/downloads/' + filename);
  assert(bytes.length === apk.bytes && sha(bytes) === apk.sha256, 'Retained signed APK bytes differ');
  return manifest;
}
async function activationPlan(pin, backup) {
  const candidate = releaseRoot(pin),
    previous = releaseRoot(PREVIOUS_COMMIT);
  assert(pin !== PREVIOUS_COMMIT && fs.realpathSync(BASE + '/current') === previous, 'Sharing activation requires captured Build132 baseline');
  assert(
    /^\/opt\/brokeriq\/backups\/production-\d{8}T\d{6}Z$/.test(backup || '') && fs.realpathSync(backup) === backup,
    'Scoped real backup directory required',
  );
  const manifest = verifyManifest(candidate, pin),
    previousManifest = verifyManifest(previous, PREVIOUS_COMMIT);
  assert(manifest.android.versionCode > previousManifest.android.versionCode, 'New APK must upgrade accepted Build132');
  const oldMigrations = migrationFiles(previous),
    expected = migrationFiles(candidate);
  assertMigrationDelta(oldMigrations, expected);
  const proof = readJSON(backup + '/offhost-restore-proof.json');
  assertFreshBackup(proof, readJSON(backup + '/manifest.json'), sha(fs.readFileSync(backup + '/database.dump')), previous);
  const rehearsal = readJSON(candidate + '/.sharing-migration-rehearsal.json');
  assertRehearsal(rehearsal, pin, proof);
  await verifyLiveMigrations(candidate, expected);
  const processes = await withPM2((call) => call('list'));
  assertProcess(processes, 'brokeriq-api', previous);
  assertProcess(processes, 'brokeriq-web', previous);
  const smoke = readJSON(candidate + '/.sharing-candidate-smoke.json');
  assert(
    smoke.commit === pin && smoke.result === 'SHARING_CANDIDATE_SMOKE_PASSED' && smoke.jobsDisabled === true && smoke.privacyPassed === true,
    'Disabled-worker candidate privacy smoke required',
  );
  const webConfig = require(BASE + '/ecosystem.config.js').apps.find((app) => app.name === 'brokeriq-web');
  assert(
    !webConfig.env?.BROKERIQ_RELEASE_MANIFEST || webConfig.env.BROKERIQ_RELEASE_MANIFEST === previous + '/release-manifest.json',
    'Unreviewed Web manifest override',
  );
  const publicConfig = await runtimePublicPointers(candidate);
  assert(versionAtMost(publicConfig.minVersion, previousManifest.android.version), 'Previous APK is below current enforced minimum version');
  return {
    schemaVersion: 1,
    candidate,
    commit: pin,
    previous,
    previousCommit: PREVIOUS_COMMIT,
    previousManifest,
    previousWebBuild: verifyWebBuild(previous),
    backup,
    backupDumpSha256: proof.dumpSha256,
    migrations: MIGRATIONS,
    rehearsal,
    publicConfig,
    processes: processes.map(processStamp),
    capturedAt: new Date().toISOString(),
  };
}
function versionAtMost(value, maximum) {
  const parse = (version) => {
    assert(/^\d+\.\d+\.\d+$/.test(version || ''), 'Semantic mobile version required');
    return version.split('.').map(Number);
  };
  const a = parse(value),
    b = parse(maximum);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return true;
}
async function runtimePublicPointers(candidate, restore) {
  Object.assign(process.env, privateEnv());
  const { PrismaService } = require(candidate + '/apps/api/dist/src/prisma/prisma.service');
  const { CryptoService } = require(candidate + '/apps/api/dist/src/core/settings/crypto.service');
  const { SettingsService } = require(candidate + '/apps/api/dist/src/core/settings/settings.service');
  const db = new PrismaService();
  try {
    const settings = new SettingsService(db, new CryptoService()),
      config = await settings.getAppConfig();
    if (restore) {
      assert(versionAtMost(config.mobile.minVersion, restore.latestVersion), 'Do not lower enforced minimum version to restore an old APK');
      await settings.updateAppConfig({
        mobile: { ...config.mobile, latestVersion: restore.latestVersion, forceUpdateMessage: restore.forceUpdateMessage },
        playStoreUrl: restore.playStoreUrl,
      });
    }
    return {
      minVersion: config.mobile.minVersion,
      latestVersion: config.mobile.latestVersion,
      forceUpdateMessage: config.mobile.forceUpdateMessage,
      playStoreUrl: config.playStoreUrl,
    };
  } finally {
    await db.$disconnect();
  }
}
async function json(url) {
  const response = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  assert(response.ok, 'Release endpoint unavailable');
  return response.json();
}
async function verifyApi(pin) {
  for (const host of ['http://127.0.0.1:3100', 'https://brokeriqapi.mymultimeds.com']) {
    const health = await json(host + '/api/health');
    assert(health.status === 'ok' && health.db === 'ok' && health.release?.commit === pin, 'Privacy-aware candidate API must remain active');
  }
}
async function verifyPublicOldWeb(state) {
  for (const host of ['http://127.0.0.1:3101', 'https://brokeriq.mymultimeds.com']) {
    const manifest = await json(host + '/release.json');
    assert(
      manifest.portals?.commit === state.previousCommit &&
        manifest.android?.sha256 === state.previousManifest.android.sha256 &&
        manifest.android?.versionCode === 132,
      'Recovered Web/APK identity mismatch',
    );
  }
  const apk = state.previousManifest.android;
  const response = await fetch('https://brokeriq.mymultimeds.com' + apk.url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
  assert(response.ok && response.body, 'Verified old APK must remain downloadable');
  const digest = crypto.createHash('sha256');
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    digest.update(chunk);
  }
  assert(bytes === apk.bytes && digest.digest('hex') === apk.sha256, 'Public old APK checksum differs');
}
async function verifyRuntimeOldPointers(state, minimumVersion) {
  for (const host of ['http://127.0.0.1:3100', 'https://brokeriqapi.mymultimeds.com']) {
    const config = await json(host + '/api/public/config');
    assert(
      config.app?.mobile?.latestVersion === state.previousManifest.android.version &&
        config.app?.mobile?.minVersion === minimumVersion &&
        config.app?.playStoreUrl === 'https://brokeriq.mymultimeds.com' + state.previousManifest.android.url,
      'Recovered runtime download pointers or minimum version differ',
    );
  }
}
function recoveryState(pin) {
  const candidate = releaseRoot(pin),
    state = readJSON(candidate + '/.sharing-release-state.json');
  assert(
    state.commit === pin && state.candidate === candidate && state.previousCommit === PREVIOUS_COMMIT && state.previous === releaseRoot(PREVIOUS_COMMIT),
    'Recovery state pin mismatch',
  );
  assert(fs.realpathSync(BASE + '/current') === candidate, 'Never move current/API back to a Half-unaware release');
  verifyManifest(candidate, pin);
  verifyManifest(state.previous, state.previousCommit);
  assertMigrationDelta(migrationFiles(state.previous), migrationFiles(candidate));
  return state;
}
async function verifyRecovery(pin) {
  const state = recoveryState(pin);
  await verifyLiveMigrations(state.candidate, migrationFiles(state.candidate));
  const status = readJSON(state.candidate + '/.sharing-degraded-recovery.json');
  assert(
    status.result === 'DEGRADED_RECOVERY_APPLIED_PENDING_PRIVACY_SMOKE' && status.apiCommit === pin && status.webCommit === state.previousCommit,
    'Explicit degraded recovery record required',
  );
  const processes = await withPM2((call) => call('list'));
  const api = assertProcess(processes, 'brokeriq-api', state.candidate);
  assert(api.pid === status.preservedApiPid && api.pm2_env.restart_time === status.preservedApiRestarts, 'Candidate API restarted after Web recovery');
  assertProcess(processes, 'brokeriq-web', state.previous);
  await verifyApi(pin);
  await verifyPublicOldWeb(state);
  await verifyRuntimeOldPointers(state, status.minimumVersionUnchanged);
  const smoke = readJSON(state.candidate + '/.sharing-recovery-privacy-smoke.json');
  assert(
    smoke.result === 'SHARING_RECOVERY_PRIVACY_SMOKE_PASSED' &&
      smoke.apiCommit === pin &&
      smoke.webCommit === state.previousCommit &&
      smoke.apkSha256 === state.previousManifest.android.sha256 &&
      Date.parse(smoke.verifiedAt) >= Date.parse(status.startedAt),
    'Fresh mixed-version recovery privacy smoke required',
  );
  for (const check of ['creatorAssignedHalf', 'sectorFullExpiry', 'sparseHiddenWritesBlocked', 'exportsSourcesMasked', 'mediaAndOldGalleriesRestricted'])
    assert(smoke[check] === true, 'Recovery privacy smoke coverage incomplete');
  return {
    result: 'DEGRADED_SHARING_RECOVERY_VERIFIED',
    apiCommit: pin,
    webCommit: state.previousCommit,
    androidVersionCode: 132,
    apiPidPreserved: true,
    migrationsReversed: false,
    databaseRestored: false,
    fullProductSignoff: false,
  };
}
module.exports = {
  BASE,
  PREVIOUS_COMMIT,
  MIGRATIONS,
  assert,
  sha,
  readJSON,
  releaseRoot,
  migrationFiles,
  assertMigrationDelta,
  assertAppliedHistory,
  assertFreshBackup,
  assertRehearsal,
  assertProcess,
  processStamp,
  assertOnlyWebChanged,
  withPM2,
  verifyWebBuild,
  verifyManifest,
  activationPlan,
  runtimePublicPointers,
  versionAtMost,
  verifyApi,
  verifyPublicOldWeb,
  verifyRuntimeOldPointers,
  recoveryState,
  verifyLiveMigrations,
  verifyRecovery,
};
if (require.main === module)
  verifyRecovery(process.argv[2])
    .then((result) => console.log(JSON.stringify(result)))
    .catch(() => {
      console.error('DEGRADED_RECOVERY_NOT_VERIFIED: inspect scoped proofs; secrets were not printed');
      process.exitCode = 1;
    });
