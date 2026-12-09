# Invite Other Broker Firms

State: UI_APPROVED_20261209_RELEASE_VERIFICATION_IN_PROGRESS. This module is not deployed. Active release remains Build134 / v2.3.93, source `a794e31abf83f3bc8edc27d00939d38682537458`.

## Functionality and preservation

- Broker Admin: firm-scoped invitations with optional fixed recipient, note, expiry, usage limit, create/edit/copy/share, explicit send/resend confirmation, revoke, joined firms and status/search. Explicit role action grants are enforced on the API. Agent personal referrals, joined firms and leaderboard remain; no Agent or Sub-broker Admin invitation management.
- Super Admin: existing cross-firm invitation management, custom plan/month grants (including legacy lifetime), activation/revocation, settings, attribution and leaderboard remain. New default invitations use the approved 30-day Business trial.
- Invitation signup creates an independent firm. It never approves a network membership or listing. New password, email-OTP and Google signup paths validate recipient binding, current expiry/revocation/cap and consume the invite atomically with user/firm/subscription creation. Bound password invitations require verified email before issuing sessions; audit cleanup cannot bypass that durable requirement. Independent OTP/Google verification also clears a password chosen before invited-email ownership was proved, so it cannot silently activate an unverified credential.
- First-firm trial is once-only. Repeated onboarding does not create a second firm or renew the trial. Trial limits expire at the deadline even if Billing workers are disabled; legacy ACTIVE/no-end-date and PAST_DUE behavior is retained. Existing invitation grants and joined-firm subscriptions are not rewritten.
- Duplicate creation and email retries are keyed. Stale edits conflict rather than overwrite. Delivery is recorded as sending/accepted/failed/uncertain; uncertain attempts need an audited provider-history review before resend. Missing integration returns the existing setup error without claiming a send.
- Compact Web list/dialogs and native list/sheets use existing branding and controls. Private encrypted drafts, account-switch fences, all actions, status filters and refresh remain. Static copy covers all13 languages; recipient names, codes, URLs and notes remain original. Existing dictionary values are preserved; new count labels use whole localized phrases.

## Verification on 8 December 2026

- Full API regression:112 suites,924 tests passed;7 suites/38 conditional tests skipped. Separate broker-first invitation/signup/closed-signup coverage runs in CI too.
- Shared:193 tests passed. Web contracts:39 passed. Native:64 suites/371 passed. API/Web/native typechecks, formatting and production builds checked; final exact-commit CI is required before release. Repository lint has zero errors; warnings remain visible in logs.
- Additive-migration rehearsal used a scratch copy of the existing restored Build134 baseline, never an application connected to customer data. All original-column digests across131 tables matched; new delivery rows0, existing required-email flags0, existing grantDays values0. Two new migrations were applied only locally.
- Actual browser create/edit/send-confirmation/revoke and joined/status views were exercised against an isolated API; provider sends in those UI checks were stubbed. Broker Admin, Agent and Super Admin rendered separately. Native component create and save actions were exercised against the same isolated API;320/360dp, large-font, Hindi/Urdu/dark previews are local evidence.
- User-authorized labelled Gmail delivery preview was accepted and the user confirmed receipt. It intentionally had no active acceptance link and created no firm/membership. This does not claim a real redeemable invitation was delivered and accepted by a new external firm. No unapproved recipients were contacted.

Local review evidence: `docs/evidence/invite-firms-20261208/`. Screens, authenticated state, test fixtures and provider details stay ignored because origin is public. Sanitized verification metadata is versioned beside this document.

## Gates before deployment

1. User reviews actual Web/native screenshots. This approval is still pending.
2. Exact source commit CI and a fresh signed full-router APK, upgrade/smoke checks, applicable physical-device acceptance, backup/restore and pinned release checks. Native screenshots currently show the real feature in an isolated QA router on a development binary; they are not a signed release APK or whole-router acceptance.
3. Apply only reviewed additive migrations, activate the module for authorized roles, verify public Web/API/APK identity, then update landing/download pointers and `/updates` with the actual Web/mobile release. Do not advertise unshipped availability.
4. After this reviewed module release, continue Billing & Subscriptions. Whole-product completion, the two-hour performance soak and physical Build134 acceptance remain separately tracked in [STATUS.md](../STATUS.md).

## Reference redesign and client reports, 9 December 2026

The user rejected the previous UI and supplied their own Web/mobile design references. The revision adds desktop table columns, status summary filters, underline tabs and compact mobile action labels. Existing copy, sharing, permissions, forms, confirmation, delivery review and revocation actions remain available. Revocation keeps its correct name and meaning. Team member identities now shrink/wrap within their row and role badges stay inside the card. Lead footers use an inset divider and compact call/message visuals with48dp interactive areas.

The user confirmed property grades Grade1—Luxury, Grade2—Premium and Grade3—Standard, stored as optional property details through the existing field schema. Web/native editors, detail facts and advanced filters consume that same contract. Existing records have no invented grade. The user also confirmed removing Created and Possession dates from client-share messages while retaining both facts in the app and Allowed tenants in shared messages. Shared tests194 and9 real-PostgreSQL access/edit/filter tests pass. Web/mobile typechecks and actual native/browser renders are recorded locally.

The earlier exact-commit CI run48113036621 passed API924, native371 and other build/check steps, then failed the broad workspace-route browser audit on a missing h1. This remains unresolved acceptance evidence. The latest UI/client-report revision needs its own CI and user screenshot approval. No new deployment has occurred.

## Approved release verification on 9 December

User approved the revised Invite/Leads/KYC screenshots and requested verified deployment. KYC now retains both the member role and review-status badges in a wrapping identity row; Team preserves the full role at small widths and large font scale. Build135/v2.3.94 is the next candidate, not an active download. Exact-pin CI, signed artifact, restore/migration and public identity verification remain required before marking it deployed.
