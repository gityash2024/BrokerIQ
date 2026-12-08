# Invite Other Broker Firms — next module

State: FOUNDATION_IMPLEMENTED_NOT_DEPLOYED. Active release remains Build134, commit `a794e31abf83f3bc8edc27d00939d38682537458`. This document is implementation tracking, not availability.

## Scope and preservation

Preserve current Broker Admin/Agent referral links, joined firms, recognition-only leaderboard and Super Admin invitation management. Add firm-scoped Broker Admin invitation management, expiry/use-cap preview, resend/revoke and joined status. New firms get independent workspaces; invitations never imply network membership or publication verification.

New default grants follow the approved once-only30-day Business trial. Existing explicit legacy grant durations and subscriptions must remain unchanged. Complete password/OTP/Google verified signup attribution and ensure the firm/user/subscription/invite consumption succeeds or rolls back together. Recipient-bound invitations must bind the verified email on every signup path. Role/module/entity checks remain server-authoritative. No external invitation sends were made during this audit.

## Completed foundation

- Concurrent first Web/mobile requests for the same firm now recheck/create its personal referral code under one firm-scoped database transaction lock. Existing codes retain the read path and are not regenerated.
- Consumption compares usage with the current database maximum in the same atomic update, rather than a stale validated cap. Revoked/expired codes remain unusable. Standalone consumption wraps both usage and firm attribution in a transaction, while existing signup transactions remain shared.
- Eight real-PostgreSQL cases cover concurrent creation, stable subsequent reads, cap reduction/increase, last-use races, revocation/expiry and rollback of a new workspace on exhausted invite, and rollback of usage when firm linking fails.
- Selected integration regression passed19tests across invitation concurrency, existing broker tools and authentication recovery. API typecheck passed. An initial broader run lacked the required Sector65 master record in the new scratch database; the normal idempotent test setup supplied real master data and the repeat passed. Production data/configuration was not touched.

## Remaining module acceptance

Firm-scoped Admin CRUD and delivery attempts; full verified-signup transaction/identity binding; approved trial defaults without rewriting old grants; Web/native compact lists/forms and status/actions;13languages; role/firm isolation and concurrent retries; actual renders and user review. Then exact-pin CI/APK/backup/live release and landing/updates history before Billing & Subscriptions.

Performance optimization/two-hour soak and physical Build134 acceptance remain separately tracked in [STATUS.md](../STATUS.md). The new module foundation is not included in the already published APK.
