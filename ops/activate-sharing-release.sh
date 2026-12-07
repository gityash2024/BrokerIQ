#!/usr/bin/env bash
# Exact Sharing release only. All four migrations must already have been rehearsed and
# applied with matching Prisma history. This script never migrates, seeds or restores.
set -euo pipefail
BASE=/opt/brokeriq
PIN="${1:?full tested Sharing commit required}"
BACKUP="${2:?fresh verified scoped backup required}"
[[ "$PIN" =~ ^[a-f0-9]{40}$ ]] && [[ "$BACKUP" =~ ^/opt/brokeriq/backups/production-[0-9]{8}T[0-9]{6}Z$ ]] || exit 2
export PATH="$BASE/runtime/node/bin:$PATH" COREPACK_HOME="$BASE/runtime/corepack" PM2_HOME=/root/.pm2
exec 9>"$BASE/activation.lock"
flock -n 9 || { echo 'BrokerIQ activation/recovery already active' >&2; exit 1; }
node - "$PIN" "$BACKUP" <<'JS'
const fs = require('node:fs');
const cp = require('node:child_process');
const contract = require('/opt/brokeriq/ops/verify-sharing-recovery.cjs');
const { BASE, assert } = contract;
const [pin, backup] = process.argv.slice(2);
const run = (file, args) => cp.execFileSync(process.execPath, [BASE + '/ops/' + file, ...args], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1048576 });
(async () => {
  const state = await contract.activationPlan(pin, backup);
  const stateFile = state.candidate + '/.sharing-release-state.json';
  assert(!fs.existsSync(stateFile), 'Prior Sharing activation attempt exists; inspect it before retrying');
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  const candidateManifest = contract.verifyManifest(state.candidate, pin);
  // No implicit Web restart during prepublication. Operator can explicitly refresh the
  // unchanged Web if Next has not indexed the new public filename, then review the attempt.
  run('prepublish-staging-apk.cjs', [pin, candidateManifest.android.sha256]);
  for (const kind of ['api', 'web']) {
    const raw = fs.readFileSync(state.candidate + '/.' + kind + '-smoke.pid', 'utf8').trim();
    assert(/^\d+$/.test(raw) && fs.realpathSync('/proc/' + raw + '/cwd') === state.candidate + '/apps/' + kind, 'Exact candidate smoke PID required');
    const environ = fs.readFileSync('/proc/' + raw + '/environ').toString().split('\0');
    assert(environ.includes('JOBS_ENABLED=false'), 'Smoke workers must be disabled');
    process.kill(Number(raw), 'SIGTERM');
  }
  const publishedAt = new Date().toISOString();
  candidateManifest.portals.publishedAt = publishedAt; candidateManifest.android.publishedAt = publishedAt;
  fs.writeFileSync(state.candidate + '/release-manifest.json', JSON.stringify(candidateManifest, null, 2) + '\n', { mode: 0o600 });
  const next = BASE + '/current-sharing-' + pin.slice(0, 12);
  fs.symlinkSync(state.candidate, next); fs.renameSync(next, BASE + '/current');
  try {
    run('start-pinned-processes.cjs', [BASE + '/ecosystem.config.js']);
    let verified = false;
    for (let i = 0; i < 15; i++) {
      try {
        const proof = run('verify-active-staging-release.cjs', [pin, String(candidateManifest.android.versionCode), candidateManifest.android.sha256]);
        fs.writeFileSync(state.candidate + '/.strict-release-verification.json', proof, { mode: 0o600 }); verified = true; break;
      } catch { await new Promise((resolve) => setTimeout(resolve, 2000)); }
    }
    assert(verified, 'Sharing release identity acceptance failed');
    run('update-active-release.cjs', [pin]);
    console.log(JSON.stringify({ result: 'SHARING_PINNED_RELEASE_ACTIVATED', commit: pin, androidVersionCode: candidateManifest.android.versionCode,
      backupDumpSha256: state.backupDumpSha256, migrationCount: 4, physicalDeviceAcceptance: false, fullProductSignoff: false }));
  } catch {
    // An old API would treat persisted Half grants as Full. If candidate API itself is
    // unhealthy, leave the failure closed for operator repair; never fall back to Build132 API.
    await contract.verifyApi(pin);
    await require(BASE + '/ops/rollback-sharing-web.cjs').recover(pin);
    throw Error('Sharing activation rejected; privacy-aware API retained with DEGRADED old Web/APK');
  }
})().catch(() => { console.error('SHARING_RELEASE_NOT_ACCEPTED: inspect scoped state; never restore the Half-unaware API or overwrite current data'); process.exitCode = 1; });
JS
