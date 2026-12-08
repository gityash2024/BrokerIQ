const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/** Only actual verified deployment identities become public module availability. */
function prepareModuleUpdate(manifest, review, proof) {
  const { releaseManifestSchema, moduleReleaseSchema } = require('../packages/shared/dist');
  const current = releaseManifestSchema.parse(manifest);
  if (!review || !Array.isArray(review.platforms) || !review.platforms.length || review.platforms.some((p) => !['web', 'android'].includes(p)))
    throw Error('Explicit reviewed platform selection required');
  if (!/^[a-f0-9]{40}$/.test(review.testedCommit || '') || !review.userApprovedAt || !review.evidencePath)
    throw Error('Tested commit, explicit UI approval and evidence required');
  if (
    !proof ||
    proof.result !== 'EXPECTED_STAGING_RELEASE_AND_PUBLIC_APK_VERIFIED' ||
    proof.commit !== review.testedCommit ||
    proof.versionCode !== current.android.versionCode ||
    proof.sha256 !== current.android.sha256 ||
    proof.bytes !== current.android.bytes ||
    proof.pm2CandidateVerified !== true
  )
    throw Error('Exact active Web/API/APK verification required');
  if (current.portals.commit !== review.testedCommit || current.android.commit !== review.testedCommit) throw Error('Review is not for this pinned deployment');
  if (!Number.isFinite(Date.parse(review.userApprovedAt)) || Date.parse(review.userApprovedAt) > Date.parse(current.portals.publishedAt))
    throw Error('Approval must precede publication');
  const entry = moduleReleaseSchema.parse({
    moduleKey: review.moduleKey,
    title: review.title,
    changes: review.changes,
    approvedAt: review.userApprovedAt,
    ...(review.platforms.includes('web') ? { web: current.portals } : {}),
    ...(review.platforms.includes('android') ? { android: { ...current.android, versionCode: current.android.versionCode } } : {}),
  });
  const previous = current.moduleUpdates ?? [];
  const same = previous.find(
    (item) => item.moduleKey === entry.moduleKey && item.web?.commit === entry.web?.commit && item.android?.commit === entry.android?.commit,
  );
  if (same) {
    if (JSON.stringify(same) !== JSON.stringify(entry)) throw Error('Published module history cannot be silently rewritten');
    return current;
  }
  return releaseManifestSchema.parse({ ...current, moduleUpdates: [...previous, entry].slice(-64) });
}
async function main() {
  const reviewPath = process.argv[2];
  if (!reviewPath) throw Error('Supply the module UI approval evidence file after deployment verification');
  const root = fs.realpathSync('/opt/brokeriq/current');
  if (!/^\/opt\/brokeriq\/releases\/rc-[a-f0-9]{12}$/.test(root)) throw Error('Unexpected active release root');
  const manifestPath = path.join(root, 'release-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const review = JSON.parse(fs.readFileSync(reviewPath, 'utf8'));
  const text = execFileSync(
    process.execPath,
    [path.join(root, 'ops/verify-active-staging-release.cjs'), review.testedCommit, String(manifest.android.versionCode), manifest.android.sha256],
    { encoding: 'utf8', timeout: 180000 },
  );
  const proof = JSON.parse(text.trim().split('\n').at(-1));
  const next = prepareModuleUpdate(manifest, review, proof);
  const temp = `${manifestPath}.module-update-${process.pid}`;
  try {
    fs.writeFileSync(temp, JSON.stringify(next, null, 2) + '\n', { mode: 0o644, flag: 'wx' });
    fs.renameSync(temp, manifestPath);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  console.log(JSON.stringify({ moduleKey: review.moduleKey, platforms: review.platforms, commit: review.testedCommit, moduleHistoryRecorded: true }));
}
module.exports = { prepareModuleUpdate };
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
