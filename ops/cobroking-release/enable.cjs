#!/usr/bin/env node
// Enable only the reviewed Co-broking module after exact public release verification.
const fs = require('node:fs');
const c = require('./contract.cjs');
function assertPolicyDelta(before, after) {
  c.assert(
    after.cobroking?.state === 'ACTIVE' && JSON.stringify(after.cobroking.roles) === JSON.stringify(['SUPER_ADMIN', 'BROKER_ADMIN', 'BROKER_AGENT']),
    'Reviewed Co-broking roles required',
  );
  const rest = (value) => Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'cobroking'));
  c.assert(c.entries(rest(before)) === c.entries(rest(after)), 'Unrelated module policy changed');
}
async function run(pin, reviewFile) {
  const root = c.releaseRoot(pin);
  c.assert(fs.realpathSync(c.BASE + '/current') === root, 'Exact active candidate required');
  const manifest = c.verifyManifest(root, pin),
    review = c.readJSON(reviewFile),
    proof = c.readJSON(root + '/.strict-release-verification.json');
  c.assert(
    review.testedCommit === pin &&
      review.moduleKey === 'cobroking' &&
      proof.result === 'EXPECTED_STAGING_RELEASE_AND_PUBLIC_APK_VERIFIED' &&
      proof.commit === pin &&
      proof.versionCode === manifest.android.versionCode &&
      proof.sha256 === manifest.android.sha256 &&
      proof.pm2CandidateVerified === true,
    'Verified reviewed Web/API/APK release required',
  );
  const env = c.privateEnv(),
    { PrismaClient } = require(root + '/apps/api/node_modules/@prisma/client'),
    db = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } }, log: [] });
  try {
    const result = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(831042)`;
      const row = await tx.systemSetting.findUniqueOrThrow({ where: { key: 'platform.modules' } }),
        before = row.value;
      c.assert(before && typeof before === 'object' && !Array.isArray(before), 'Existing module policies required');
      const after = { ...before, cobroking: { state: 'ACTIVE', roles: ['SUPER_ADMIN', 'BROKER_ADMIN', 'BROKER_AGENT'] } };
      assertPolicyDelta(before, after);
      const changed = JSON.stringify(before.cobroking) !== JSON.stringify(after.cobroking);
      if (changed) {
        c.assert(before.cobroking?.state === 'COMING_SOON', 'Unexpected Co-broking policy needs operator inspection');
        c.assert(
          (await tx.coBrokeVisit.count({
            where: { state: { in: ['READY', 'OFFERED', 'ACCEPTED', 'PROOF_PENDING', 'PROVED', 'OUTCOME_RECORDED', 'OWNER_PENDING', 'DISPUTED', 'CLEARED'] } },
          })) === 0,
          'Existing active cobroking require review before enabling delivery workers',
        );
        await tx.systemSetting.update({ where: { key: row.key }, data: { value: after } });
        await tx.auditLog.create({
          data: {
            actorId: null,
            actorRole: 'RELEASE_OPERATOR',
            action: 'module.release.enable',
            entity: 'Module',
            entityId: 'cobroking',
            meta: {
              commit: pin,
              userApprovedAt: review.userApprovedAt,
              evidencePath: review.evidencePath,
              before: before.cobroking,
              after: after.cobroking,
              existingAccountPermissionsChanged: false,
            },
          },
        });
      }
      return { changed, policy: after.cobroking, otherPoliciesUnchanged: true };
    });
    const proof = { result: 'REVIEWED_COBROKING_MODULE_ENABLED', commit: pin, ...result, at: new Date().toISOString() };
    fs.writeFileSync(root + '/.cobroking-policy-verification.json', JSON.stringify(proof, null, 2) + '\n', { mode: 0o600 });
    console.log(JSON.stringify(proof));
  } finally {
    await db.$disconnect();
  }
}
module.exports = { assertPolicyDelta, run };
if (require.main === module)
  run(...process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
