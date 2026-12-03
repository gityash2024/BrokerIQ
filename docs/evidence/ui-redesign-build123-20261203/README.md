# BrokerIQ UI redesign: verified staging Build 123

Application source: `cfe66b618006639e3989724b9931d7c8da4d8ed0`. Environment: **staging**. Production: **HOLD**.

- Web: https://brokeriq.mymultimeds.com
- Android: https://brokeriq.mymultimeds.com/downloads/BrokerIQ-v2.3.82-build123.apk
- Version: 2.3.82 / 123; bytes: 188737501.
- APK SHA256: `c764facf5533b53547549c0428aa98c8f1a4b981120253c7b81ad4b468c47d7c`.
- Published: 2026-12-03T18:10:23.417Z.

## Verification

Strict active-release verification matched Web/API identity, pinned PM2 release paths and full public APK bytes. Runtime download/latest-version settings match Build123; minimum version and email OTP requirement were retained. APK signature, permissions, FLAG_SECURE,16KB alignment and exact packaged font/dust assets passed. An in-place emulator upgrade from Build120 to123 retained first-install timestamp and data directory; complete account-data or physical acceptance is not inferred.

Current Mobile:38 suites/209 tests and typecheck passed.983 critical API/query/mutation/auth/permission/navigation expressions match the baseline. Live public review:40 desktop/phone light/dark views, zero page errors/overflow,12 keyboard checks and14 exact image/PDF byte checks. All42 guide pages inspected. Native observations and limitations are recorded in verification-summary.json and [current status](../../ui-redesign-20261203/STATUS.md). Private screenshots and customer records are excluded.

## Deployment and rollback

Active: `/opt/brokeriq/releases/rc-cfe66b618006`. Five reviewed release helpers were backed up at `/opt/brokeriq/ops/helpers-before-cfe66b618006` before syncing candidate versions and verifying exact hashes. Only BrokerIQ services restarted; three unrelated services retained PID/status/restart counts. No database migration applied. Verified restore proof and previous Build122 release/APK remain for rollback.

## Remaining acceptance

- Production HOLD pending UI and physical-device sign-off.
- Physical Android/iOS, animation/performance and full account-data acceptance remain unverified.
- Live provider receipt, external map interaction and every populated action are not claimed.
- Fifteen original Web dynamic patterns lacked eligible copied records; anonymous public listing, two customer-owned edit aliases and offer conversion remain without eligible records.
- Five legacy account aliases retain missing targets; gated Deal/Invoice/Campaign editors have source review only.
- Existing module/role gates, provider/extraction errors and unavailable-record states remain. No fabricated fixtures or external messages were used.
- Delegated final documenter/reviewer exhausted workspace credits; completed finite reviews remain and final reconciliation was performed inline.
