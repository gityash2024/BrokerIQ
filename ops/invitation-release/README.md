# Invitation module release operator procedure

These tools only allow Build134 `a794e31abf83f3bc8edc27d00939d38682537458` to a separately supplied tested app commit, with exactly two immutable invitation SQL migrations. They never seed/restore business data or stop services. Do not reuse the generic activation script: it rejects changed migration sets. Do not reuse the prior Deals tool: it expects seven different migrations and the older132 baseline.

Keep the reviewed operator-tool commit and SHA256 manifest independently from the app/APK source pin when tools are maintained after the app pin. Copy this complete folder to `/opt/brokeriq/ops/invitation-release` and verify its hashes before use.

1. Capture a fresh scoped snapshot with `ops/backup-private.cjs` or `ops/backup-delta-private.py`. Retain the complete encrypted off-host base/delta chain and age identity. Run `ops/verify-private-backup.py` into a new local `brokeriq_restore_*` database. No application may start on that restore. Copy its actual proof as `offhost-restore-proof.json` beside the matching `manifest.json`; copy the restore proof to the corresponding server backup directory. Snapshot must be less than two hours old at both live migration and activation. Any refresh requires matching restore/rehearsal again.

2. Test these operator tools (not a substitute for actual application regression):

```sh
BROKERIQ_REVIEW_SOURCE_ROOT=/ABSOLUTE/PINNED/APP node --test ops/invitation-release/guards.test.cjs
```

3. Rehearse only against the authenticated untouched local scratch restore. Argument order includes `UNUSED` for the live-only scratch-proof parameter. Use exact app root and pin; source baseline is checked from git.

```sh
BROKERIQ_REHEARSAL_SOURCE_ROOT=/ABSOLUTE/PINNED/APP node ops/invitation-release/migrate.cjs --rehearse-local APP_PIN /ABSOLUTE/LOCAL/BACKUP /ABSOLUTE/NEW/REHEARSAL.json UNUSED brokeriq_restore_NAME 55438
```

The tool authenticates proof/snapshot, full original table digests, source migration history, exact SQL bytes and old/new rows. Only new columns are omitted after migration; old invitation grants and user verification policy must remain unchanged. `BrokerInviteDelivery` starts empty. It never imports AppModule or contacts providers. Failed scratch databases remain for diagnosis.

4. Build the exact app candidate with `ops/prepare-staging-source.sh`, then Linux `ops/build-android-release.sh` with existing BrokerIQ private signing configuration; copy verified APK/artifact metadata into `/opt/brokeriq/artifacts`. Run `ops/prepare-staging-candidate.sh APP_PIN ARTIFACT_DIR`. Preserve Build134 APK. Run fresh Web/API smoke on an isolated database with `JOBS_ENABLED=false`, never use production records as smoke fixtures. Preserve actual raw evidence and record `.invitation-candidate-smoke.json` with `result: INVITATION_CANDIDATE_SMOKE_PASSED`, commit, jobsDisabled, oldClientCompatible, invitationIsolation, invitationLifecycle, identityVerification, privacyAndFinancialRegression and verifiedAt. Flags are summaries of actual successful runs, never assumed from source reading.

5. Save actual `gh run view --json headSha,status,conclusion,url` result for the exact app pin, and review evidence with `moduleKey: broker_referrals`, title, changes, `testedCommit`, actual `userApprovedAt`, `evidencePath`, `platforms: [web,android]`. Copy rehearsal to candidate `.invitation-migration-rehearsal.json`. Inspect all proofs and snapshot age before any live action.

6. Operator pauses **only** the currently pinned `brokeriq-api` (and any separate BrokerIQ workers, if configured). Keep prior Web and every neighboring app running. Normal API3100 must be unavailable. Tool verifies PM2 record points to the exact Build134 API, and Web remains online. Apply only once:

```sh
/opt/brokeriq/runtime/node/bin/node /opt/brokeriq/ops/invitation-release/migrate.cjs --apply-reviewed-live APP_PIN /opt/brokeriq/backups/production-STAMP /opt/brokeriq/releases/rc-PREFIX/.invitation-live-migration.json /opt/brokeriq/releases/rc-PREFIX/.invitation-migration-rehearsal.json
```

Prisma owns real migration history. Activation flock + dedicated database advisory lock guard this window; old-column digests compare live records immediately before/after. No reverse migration/restore or automatic restart occurs on failure. Keep writes paused and diagnose before retrying. Do not overwrite an existing successful evidence file.

7. Candidate `.api-smoke.pid` and `.web-smoke.pid` must be live candidate-local processes with `JOBS_ENABLED=false`. Prepublish the new APK using the existing scoped helper; if unchanged Web needs its public-file index refreshed, explicitly refresh only that Web and inspect before activation. Then:

```sh
/opt/brokeriq/runtime/node/bin/node /opt/brokeriq/ops/invitation-release/activate.cjs --activate-reviewed APP_PIN /opt/brokeriq/backups/production-STAMP /ABSOLUTE/REVIEW.json /ABSOLUTE/CI.json
```

Activation requires backup/rehearsal/live schema preservation, exact CI, UI review and old-flow smoke. It preserves existing module history, stops only exact candidate smoke PIDs, switches current and starts only pinned BrokerIQ services. It verifies public API/Web/APK identities before download pointers and module release history are updated. Neighbor PID/path/restart counts must be unchanged. There is no automatic old-API fallback: new bound-email identities must never be exposed to an invitation-unaware API. Failure after cutover requires operator repair with privacy-aware current API/schema retained; no data restore/downgrade. Physical-phone acceptance and whole-product completion are not certified.

8. Independently verify `/release.json`, `/updates`, desktop/mobile landing download link, public config version and downloaded APK checksum. Confirm `broker_referrals` activation only after actual release acceptance. Save pinned PM2 paths for reboot persistence without touching other services. Record live source/build/checksum and any still-open device/performance checks truthfully.
