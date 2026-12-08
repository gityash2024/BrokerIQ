#!/usr/bin/env node
// Recovery deliberately retains the privacy-aware API and every migration/access row.
const fs = require('node:fs');
const cp = require('node:child_process');
const contract = require('./verify-sharing-recovery.cjs');
const { BASE, assert } = contract;
function writeJSON(file, data, exclusive = false) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: exclusive ? 'wx' : 'w' });
}
async function recover(pin) {
  const state = contract.recoveryState(pin);
  assert(state.previousManifest.android.versionCode === 132, 'Only captured verified Build132 Web/APK recovery is supported');
  assert(
    JSON.stringify(contract.verifyWebBuild(state.previous)) === JSON.stringify(state.previousWebBuild),
    'Old Web build changed since activation preflight',
  );
  await contract.verifyLiveMigrations(state.candidate, contract.migrationFiles(state.candidate));
  await contract.verifyApi(pin);
  const pointer = await contract.runtimePublicPointers(state.candidate);
  assert(
    contract.versionAtMost(pointer.minVersion, state.previousManifest.android.version),
    'Old APK is below enforced minimum; do not reduce security requirements',
  );
  const before = await contract.withPM2((call) => call('list'));
  const api = contract.assertProcess(before, 'brokeriq-api', state.candidate);
  const web = before.filter((app) => app.name === 'brokeriq-web');
  assert(
    web.length <= 1 && (!web.length || [state.candidate + '/apps/web', state.previous + '/apps/web'].includes(web[0].pm2_env.pm_cwd)),
    'Unreviewed Web process target',
  );
  const baseConfig = require(BASE + '/ecosystem.config.js').apps.find((app) => app.name === 'brokeriq-web');
  assert(baseConfig && baseConfig.interpreter === BASE + '/runtime/node/bin/node', 'Scoped Node/Web configuration required');
  const recoveryConfig = {
    ...baseConfig,
    name: 'brokeriq-web',
    cwd: state.previous + '/apps/web',
    script: state.previous + '/apps/web/node_modules/next/dist/bin/next',
    env: { ...baseConfig.env, BROKERIQ_RELEASE_MANIFEST: state.previous + '/release-manifest.json' },
  };
  const startedAt = new Date().toISOString();
  writeJSON(state.candidate + '/.sharing-recovery-attempt.json', {
    result: 'DEGRADED_RECOVERY_STARTED',
    apiCommit: pin,
    webCommit: state.previousCommit,
    startedAt,
    preservedApiPid: api.pid,
  });
  // Existing ecosystem/watchdog accepts verified Web-only pins. A completed full release
  // already contains that exact Web build; backfill only its verified marker after checking
  // BUILD_ID, required-server-files, executable, source/manifest/APK and the captured build hash.
  const marker = state.previous + '/.web-build-complete';
  if (!fs.existsSync(marker)) fs.writeFileSync(marker, state.previousCommit + '\n', { mode: 0o600, flag: 'wx' });
  else assert(fs.readFileSync(marker, 'utf8').trim() === state.previousCommit, 'Existing old Web marker differs');
  const pinFile = BASE + '/web-release.json';
  if (!fs.existsSync(state.candidate + '/.web-pin-before-recovery.json'))
    writeJSON(
      state.candidate + '/.web-pin-before-recovery.json',
      { existed: fs.existsSync(pinFile), contents: fs.existsSync(pinFile) ? contract.readJSON(pinFile) : null },
      true,
    );
  const nextPin = BASE + '/web-release-sharing-recovery-' + pin.slice(0, 12) + '.json';
  writeJSON(
    nextPin,
    { apiRelease: state.candidate, webRelease: state.previous, state: 'DEGRADED', apiCommit: pin, webCommit: state.previousCommit, startedAt },
    true,
  );
  fs.renameSync(nextPin, pinFile);
  await contract.withPM2(async (call) => {
    if (web.length) await call('delete', 'brokeriq-web');
    await call('start', { apps: [recoveryConfig] });
  });
  let verified = false;
  for (let i = 0; i < 15; i++) {
    try {
      await contract.verifyPublicOldWeb(state);
      verified = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  assert(verified, 'Recovered Web/APK not verified; candidate API retained, runtime links unchanged');
  await contract.verifyApi(pin);
  const after = await contract.withPM2((call) => call('list'));
  contract.assertOnlyWebChanged(before, after, state.candidate);
  contract.assertProcess(after, 'brokeriq-web', state.previous);
  // The old file itself must be verified publicly before pointing any update UI to it.
  await contract.runtimePublicPointers(state.candidate, {
    ...state.publicConfig,
    latestVersion: state.previousManifest.android.version,
    playStoreUrl: 'https://brokeriq.mymultimeds.com' + state.previousManifest.android.url,
  });
  let pointersVerified = false;
  for (let i = 0; i < 20; i++) {
    try {
      await contract.verifyRuntimeOldPointers(state, pointer.minVersion);
      pointersVerified = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  assert(pointersVerified, 'Runtime download pointers not yet verified; privacy API retained');
  const result = {
    result: 'DEGRADED_RECOVERY_APPLIED_PENDING_PRIVACY_SMOKE',
    apiCommit: pin,
    webCommit: state.previousCommit,
    androidVersionCode: 132,
    minimumVersionUnchanged: pointer.minVersion,
    startedAt,
    completedAt: new Date().toISOString(),
    preservedApiPid: api.pid,
    preservedApiRestarts: api.pm2_env.restart_time,
    databaseRestored: false,
    accessRowsRewritten: false,
    migrationsReversed: false,
  };
  writeJSON(state.candidate + '/.sharing-degraded-recovery.json', result);
  console.log(JSON.stringify(result));
  return result;
}
module.exports = { recover };
if (require.main === module) {
  // A process-scoped Linux lock serializes with activation and another recovery invocation.
  if (process.env.BROKERIQ_SHARING_RECOVERY_LOCKED !== '1') {
    const pin = process.argv[2];
    contract.releaseRoot(pin);
    const result = cp.spawnSync('flock', ['-n', BASE + '/activation.lock', process.execPath, __filename, pin], {
      env: { ...process.env, BROKERIQ_SHARING_RECOVERY_LOCKED: '1' },
      stdio: 'inherit',
    });
    process.exitCode = result.status ?? 1;
  } else
    recover(process.argv[2]).catch(() => {
      console.error('DEGRADED_RECOVERY_INCOMPLETE: candidate privacy API retained; no old API or database restore attempted');
      process.exitCode = 1;
    });
}
