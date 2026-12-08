# CRM load reporter recovery and isolated two-hour rerun

## Prior two-hour attempt: failed evidence

The prior run in `/tmp/brokeriq-sharing-soak-100.log` reached the final two-hour reporter, then the suite **FAILED** with `RangeError: Maximum call stack size exceeded` at `Math.max(...values)` in `apps/api/test/crm-load.e2e-spec.ts`. Its final soak summary and raw measurements were not persisted. The elapsed workload does not establish a passing soak, latency, cadence, or zero-failure result. Preserve this log; do not count the attempt as PASS.

## Test-only reporter correction

- Maximum latency uses a bounded loop rather than spreading a large sample array into a function call. Percentiles sort one copied array per request category; raw samples remain unchanged.
- Private atomic JSON snapshots include raw numeric samples, summaries, failure counters, elapsed time, rounds, cadence, sharing cases, run ID and state. A snapshot is written at soak start, about every minute, before final reporting, and on final success/failure. A failed replacement preserves the previous complete snapshot; temporary files are cleaned up. Snapshot files are mode `0600`.
- `CRM_LOAD_METRICS_PATH` selects the local checkpoint. The preceding short load uses its own `.load.json` companion. No tokens, user contacts, credentials or HTTP payloads are included.
- Production APIs, access rules, request mix, concurrency, latency limits, ten-second cadence, refresh/write intervals and the required `7200_000`ms duration are unchanged.

## Reporter verification

`pnpm --filter @brokeriq/api test:e2e crm-load-metrics`: **2 tests passed**. Verification includes **500,001 samples**, exact percentile/max values without input mutation, recoverable raw samples, private file permissions, successful atomic replacement and failed serialization preserving the prior checkpoint.

`pnpm --filter @brokeriq/api typecheck`: **passed**. `git diff --check`: **passed**.

Source SHA-256 at rerun start:

| File | SHA-256 |
| --- | --- |
| `apps/api/test/crm-load.e2e-spec.ts` | `dae464a9b9f59412b770f79b4bab1dfbb41df088ea39e5c383a8a6ab42b023c0` |
| `apps/api/test/crm-load-metrics.ts` | `6c8c337c028016c4030a44d7d0041d7e924537d441704ec0329d2ac37e129f0d` |
| `apps/api/test/crm-load-metrics.e2e-spec.ts` | `466366682cdad58b5a896e5072d82d8fe28712d5cc4930e65e9806752e842a2f` |

## Fresh short 100-session load: passed locally

- Run ID: `dad0802f-898d-4a50-aba1-8ad9fc827065`; final checkpoint state `COMPLETED`.
- 5 rounds, 2,600 requests, all four failure counters zero. List/detail/mutation/refresh request counts: 1000/1000/500/100.
- p95 list/detail/mutation/refresh: **385.22 / 335.54 / 201.80 / 147.88ms**. Existing thresholds passed.
- Sharing coverage: 99 Half grants, 33 sector-expiry cases, 33 sector-revoke cases; fallback applied.
- Log: `/tmp/brokeriq-sharing-load-reporter-100.log`.
- Raw and summary checkpoint: `/tmp/brokeriq-sharing-load-reporter-100.metrics.json.load.json`.
- Suite result: 2 suites passed; 3 tests passed and the two-hour case skipped. This short run is not soak acceptance.

## Actual new two-hour rerun: FAILED, not accepted

- Run ID: `eb3be9ac-be40-43a4-b88c-ddb02c8b4141`.
- Soak start: `2026-12-07T18:30:36.216Z` / `2026-12-08 00:00:36 IST`.
- Unified command session: `23684`; wrapped with `caffeinate -i`.
- Log: `/tmp/brokeriq-sharing-soak-100-rerun.log`.
- Raw and summary checkpoint: `/tmp/brokeriq-sharing-soak-100-rerun.metrics.json`.
- Isolated local database: `brokeriq_test_launch_20261207_resume`; no database reset and no unrelated database changes. Existing test fixtures use unique run identities.
- Same supplied environment: `RUN_CRM_LOAD=true`, `CRM_LOAD_SESSIONS=100`, `RUN_CRM_SOAK=true`, `CONNECT_ENABLED=false`, `CONNECT_WHATSAPP_CUTOVER=false`, `PUBLIC_API_URL=https://api.brokeriq.test`, `MEDIA_ROOT=/tmp/brokeriq-resume-soak-media`; existing test harness retains provider/job isolation. No provider flags or production thresholds were relaxed.
- Command shape: `caffeinate -i env DATABASE_URL=<existing isolated loopback test URL> [flags above] CRM_LOAD_METRICS_PATH=/tmp/brokeriq-sharing-soak-100-rerun.metrics.json pnpm --filter @brokeriq/api test:e2e crm-load`, redirected to the log above.

Final acceptance requires the full duration, final test exit status, `COMPLETED` checkpoint, existing latency assertions, at least 600 rounds and maximum gap no greater than 30 seconds. Until that evidence is collected the gate is **RUNNING**, not PASS. Local soak evidence does not establish staging, provider, physical-device or UI/user acceptance, nor authorize deployment.

## Collected final outcome

The rerun exited1 after Jest timeout. The retained final snapshot is FAILED:538rounds in7322.47seconds, maximum inter-round gap905.11seconds (required at least600rounds and at most30seconds). All recorded request failure counters are0, and p95 values are within their limits, but the cadence/duration assertions did not pass. No application cause or machine-suspend cause has been proven. The run is not accepted and is no longer running. Do not relax the thresholds or describe it as a passing soak. A new uninterrupted run remains a deployment gate.
