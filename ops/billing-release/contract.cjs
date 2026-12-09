// Billing-only additive release contract. Importing this file never starts an application.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const net = require('node:net');
const BASE = '/opt/brokeriq';
const BASELINE = '2264ce09d514cd1ef95004507db37f15609980ab';
const MIGRATIONS = Object.freeze({
  '20261209060000_billing_grants_and_test_checkout': '84735a74a2b78e84600a414d13a78b62588b64ff2c6df7ed2c4bc097986d0e03',
  '20261209090000_preserve_signup_trial_grants': '3453085213c0d163d459dd22ecf81274a2768c1c2156159eb0715776687d2062',
});
const OMIT = Object.freeze({ Payment: ['checkoutKey', 'provider', 'stripeCheckoutSessionId', 'stripePaymentIntentId'] });
const NEW_TABLES = Object.freeze(['PlanGrant', 'OrganizationTrial', 'BillingActivation']);
const CHECKS_SQL = `SELECT json_build_object(
 'newGrantRows',(SELECT count(*) FROM "PlanGrant"),
 'newActivationRows',(SELECT count(*) FROM "BillingActivation"),
 'invalidPaymentDefaults',(SELECT count(*) FROM "Payment" WHERE "provider" IS DISTINCT FROM 'RAZORPAY' OR "checkoutKey" IS NOT NULL OR "stripeCheckoutSessionId" IS NOT NULL OR "stripePaymentIntentId" IS NOT NULL),
 'legacyTrialClaims',(SELECT count(*) FROM "OrganizationTrial"),
 'legacyTrialMismatches',(SELECT count(*) FROM "Subscription" s FULL JOIN "OrganizationTrial" t ON t."organizationId"=s."organizationId"
   WHERE (s."trialEndsAt" IS NOT NULL OR t."organizationId" IS NOT NULL) AND
   (s."organizationId" IS NULL OR t."organizationId" IS NULL OR s."trialEndsAt" IS NULL OR t."startsAt" IS DISTINCT FROM s."currentPeriodStart" OR t."endsAt" IS DISTINCT FROM s."trialEndsAt" OR t."source" IS DISTINCT FROM 'LEGACY_TRIAL'))
) AS checks`;
const assert = (value, message) => {
  if (!value) throw Error(message);
};
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');
const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const entries = (value) => JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
const literal = (value) => "'" + value.replaceAll("'", "''") + "'";
function releaseRoot(pin) {
  assert(/^[a-f0-9]{40}$/.test(pin || ''), 'Full source pin required');
  return `${BASE}/releases/rc-${pin.slice(0, 12)}`;
}
function migrationFiles(root) {
  const folder = path.join(root, 'apps/api/prisma/migrations');
  return Object.fromEntries(
    fs
      .readdirSync(folder)
      .filter((name) => name !== 'migration_lock.toml')
      .sort()
      .map((name) => [name, sha(fs.readFileSync(path.join(folder, name, 'migration.sql')))]),
  );
}
function assertDelta(previous, next) {
  assert(Object.keys(next).length === Object.keys(previous).length + 2, 'Exactly two billing migrations required');
  for (const [name, digest] of Object.entries(previous)) assert(next[name] === digest, 'Existing migration changed');
  for (const [name, digest] of Object.entries(MIGRATIONS))
    assert(!Object.hasOwn(previous, name) && next[name] === digest, 'Billing SQL changed or already applied');
  assert(
    Object.keys(next).every((name) => Object.hasOwn(previous, name) || Object.hasOwn(MIGRATIONS, name)),
    'Unreviewed migration detected',
  );
}
function assertHistory(expected, rows) {
  const live = rows.filter((row) => !row.rolled_back_at);
  assert(live.length === Object.keys(expected).length, 'Migration history differs');
  for (const [name, digest] of Object.entries(expected)) {
    const matching = live.filter((row) => row.migration_name === name);
    assert(matching.length === 1 && matching[0].finished_at && matching[0].checksum === digest, 'Migration unfinished, duplicated or changed');
  }
}
function digestSQL(table, after = false) {
  const omitted = after ? OMIT[table] || [] : [];
  const value = 'to_jsonb(t)' + (omitted.length ? ' - ARRAY[' + omitted.map(literal).join(',') + ']::text[]' : '');
  const where = after && table === '_prisma_migrations' ? ' WHERE migration_name NOT IN (' + Object.keys(MIGRATIONS).map(literal).join(',') + ')' : '';
  return `SELECT count(*)::text AS count, md5(COALESCE(string_agg(md5((${value})::text), '' ORDER BY md5((${value})::text)), '')) AS digest FROM ${quote(table)} t${where}`;
}
function assertPreserved(before, after) {
  assert(entries(before) === entries(after), 'Original table rows or columns changed');
}
function assertChecks(checks) {
  assert(Number.isSafeInteger(checks.legacyTrialClaims) && checks.legacyTrialClaims >= 0, 'Legacy trial count invalid');
  assert(
    entries(checks) ===
      entries({ newGrantRows: 0, newActivationRows: 0, invalidPaymentDefaults: 0, legacyTrialClaims: checks.legacyTrialClaims, legacyTrialMismatches: 0 }),
    'Billing defaults or legacy trial claim backfill changed',
  );
}
function assertBackup(proof, manifest, actualHash, now = Date.now()) {
  const started = Date.parse(proof.snapshotStartedAt),
    verified = Date.parse(proof.verifiedAt);
  assert(
    proof.result === 'VERIFIED_SCRATCH_RESTORE_NO_APPLICATION_STARTED' && /^brokeriq_restore_[a-z0-9_]+$/.test(proof.database || ''),
    'Actual off-host restore proof required',
  );
  assert(
    Number.isFinite(started) && Number.isFinite(verified) && started <= verified && verified <= now + 30000 && now - started <= 7200000,
    'Backup must be verified and at most two hours old',
  );
  assert(manifest.release === releaseRoot(BASELINE) && manifest.startedAt === proof.snapshotStartedAt, 'Backup is not the Build135 snapshot');
  assert(proof.dumpSha256 === actualHash && manifest.dumpSha256 === actualHash, 'Backup checksum mismatch');
  assert(proof.tablesVerified === manifest.database?.length && proof.mediaFilesVerified === manifest.files?.length, 'Incomplete backup restore coverage');
}
function assertRehearsal(proof, pin, backup, manifest) {
  assert(
    proof.result === 'BILLING_SCRATCH_MIGRATIONS_PRESERVED' && proof.commit === pin && proof.baselineCommit === BASELINE,
    'Exact billing rehearsal required',
  );
  assert(
    proof.scratchDatabase === backup.database && proof.backupDumpSha256 === backup.dumpSha256 && proof.backupVerifiedAt === backup.verifiedAt,
    'Rehearsal backup differs',
  );
  assert(
    proof.existingRowsPreserved === true && proof.applicationStarted === false && proof.originalTablesVerified === manifest.database.length,
    'Complete preservation evidence required',
  );
  assert(entries(proof.migrations || {}) === entries(MIGRATIONS), 'Rehearsal SQL hashes differ');
  assertChecks(proof.checks || {});
  assert(Date.parse(proof.verifiedAt) >= Date.parse(backup.verifiedAt) && Date.parse(proof.verifiedAt) <= Date.now() + 30000, 'Rehearsal time invalid');
}
async function requireMaintenance() {
  const listening = await new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: 3100 });
    socket.setTimeout(1500);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(true);
    });
  });
  assert(!listening, 'Pause only the BrokerIQ API and workers before applying migrations');
}
function privateEnv() {
  const env = {};
  for (const line of fs.readFileSync(BASE + '/secrets/api.env', 'utf8').split('\n')) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (match) env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  const url = new URL(env.DATABASE_URL);
  assert(url.hostname === '127.0.0.1' && url.port === '5433' && url.pathname === '/brokeriq_b2b_20261015', 'Unexpected database target');
  return { ...env, JOBS_ENABLED: 'false' };
}
function requireDaemon() {
  for (const file of ['rpc.sock', 'pub.sock']) assert(fs.statSync('/root/.pm2/' + file).isSocket(), 'Existing PM2 daemon required');
  const pid = fs.readFileSync('/root/.pm2/pm2.pid', 'utf8').trim();
  assert(/^\d+$/.test(pid) && fs.existsSync('/proc/' + pid), 'Existing PM2 daemon is unavailable');
}
async function withPM2(work) {
  requireDaemon();
  const pm2 = require('/usr/lib/node_modules/pm2');
  const call = (method, ...args) => new Promise((resolve, reject) => pm2[method](...args, (error, value) => (error ? reject(error) : resolve(value))));
  await call('connect');
  try {
    return await work(call);
  } finally {
    pm2.disconnect();
  }
}
function assertPreviousProcesses(apps) {
  for (const [name, kind, status] of [
    ['brokeriq-api', 'api', 'stopped'],
    ['brokeriq-web', 'web', 'online'],
  ]) {
    const rows = apps.filter((app) => app.name === name);
    const root = releaseRoot(BASELINE),
      entry = kind === 'api' ? 'dist/src/main.js' : 'node_modules/next/dist/bin/next';
    assert(
      rows.length === 1 &&
        rows[0].pm2_env?.status === status &&
        (status === 'stopped' ? !rows[0].pid : rows[0].pid > 0) &&
        rows[0].pm2_env.pm_cwd === root + '/apps/' + kind &&
        rows[0].pm2_env.pm_exec_path === root + '/apps/' + kind + '/' + entry,
      'Unexpected prior BrokerIQ process',
    );
  }
}
function verifyManifest(root, pin) {
  assert(fs.realpathSync(root) === root && fs.statSync(root).isDirectory(), 'Real candidate directory required');
  assert(cp.execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() === pin, 'Source pin mismatch');
  cp.execFileSync('git', ['-C', root, 'diff', '--quiet']);
  cp.execFileSync('git', ['-C', root, 'diff', '--cached', '--quiet']);
  assert(fs.readFileSync(root + '/.candidate-build-complete', 'utf8').trim() === pin, 'Candidate build incomplete');
  assert(readJSON(root + '/apps/api/dist/release.json').commit === pin, 'Compiled API pin mismatch');
  const next = readJSON(root + '/apps/web/.next/required-server-files.json');
  assert(next.version === 1 && next.appDir === root + '/apps/web' && next.config?.distDir === '.next', 'Next build belongs to another root');
  for (const file of next.files)
    assert(file.startsWith('.next/') && !file.split('/').includes('..') && fs.statSync(root + '/apps/web/' + file).isFile(), 'Missing Next artifact');
  const manifest = require(root + '/packages/shared/dist').releaseManifestSchema.parse(readJSON(root + '/release-manifest.json'));
  assert(manifest.portals.commit === pin && manifest.android.commit === pin, 'Web/Android source mismatch');
  const apk = manifest.android,
    filename = path.basename(apk.url);
  assert(
    apk.url === '/downloads/' + filename &&
      filename.endsWith('.apk') &&
      apk.certificateSha256 === 'd10762404de54b82b672efce4dedcb8d0ef5c39adb195b3444d52d49be8b35ce',
    'APK identity mismatch',
  );
  const bytes = fs.readFileSync(root + '/apps/web/public/downloads/' + filename);
  assert(bytes.length === apk.bytes && sha(bytes) === apk.sha256, 'Retained APK checksum mismatch');
  return manifest;
}
module.exports = {
  BASE,
  BASELINE,
  MIGRATIONS,
  OMIT,
  NEW_TABLES,
  CHECKS_SQL,
  assert,
  sha,
  readJSON,
  entries,
  releaseRoot,
  migrationFiles,
  assertDelta,
  assertHistory,
  digestSQL,
  assertPreserved,
  assertChecks,
  assertBackup,
  assertRehearsal,
  requireMaintenance,
  privateEnv,
  withPM2,
  assertPreviousProcesses,
  verifyManifest,
};
