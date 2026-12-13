# Invite Other Broker Firms

State: DEPLOYED_20261209_BUILD135. Approved Web/native UI is live at v2.3.94, source `2264ce09d514cd1ef95004507db37f15609980ab`. Physical-phone and whole-product acceptance remain separately open.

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

## Release verification on 9 December

1. User approved final revised Web/native screenshots and requested deployment.
2. Exact-pin CI48209311821 passed; signed Build135 was verified and upgraded over134 in a read-only emulator session. Identity was preserved and the subsequent cold launch had an empty crash buffer. Physical-phone and authenticated account/draft contents remain unverified.
3. Fresh encrypted off-host restore verified132tables/4528media files. Both exact reviewed migrations preserved original-column digests in rehearsal and live application. Compiled candidate API passed36 isolated real HTTP lifecycle/privacy/financial checks without provider replacements.
4. Pinned release activated at2026-12-09T05:21:01.948Z. Public Web/API/APK identities and canonical APK checksum/bytes matched. Module activated only for authorized roles. Deals release history, auth configuration and neighboring services were preserved; only BrokerIQ boot paths were updated.
5. Public landing and `/updates` show Webv2.3.94 and AndroidBuild135 with the signed download. Local evidence includes actual desktop/mobile public renders. See [STATUS.md](../STATUS.md) and [verification metadata](broker-invitations-verification.json).
6. Next is Billing & Subscriptions. The two-hour CRM soak, physical-device acceptance and whole-product completion remain open; this module release does not claim those checks passed.

## Reference redesign and client reports, 9 December 2026

The user rejected the previous UI and supplied their own Web/mobile design references. The revision adds desktop table columns, status summary filters, underline tabs and compact mobile action labels. Existing copy, sharing, permissions, forms, confirmation, delivery review and revocation actions remain available. Revocation keeps its correct name and meaning. Team member identities now shrink/wrap within their row and role badges stay inside the card. Lead footers use an inset divider and compact call/message visuals with48dp interactive areas.

The user confirmed property grades Grade1—Luxury, Grade2—Premium and Grade3—Standard, stored as optional property details through the existing field schema. Web/native editors, detail facts and advanced filters consume that same contract. Existing records have no invented grade. At this release the user confirmed removing Created and Possession dates from client-share messages while retaining both facts in the app and Allowed tenants in shared messages. **The Allowed tenants client-message decision was superseded on 13 December 2026: keep it internally for brokers/agents and omit it from generated client sharing.** Shared tests194 and9 real-PostgreSQL access/edit/filter tests passed for this historical release. Web/mobile typechecks and actual native/browser renders are recorded locally.

The earlier exact-commit CI48113036621 failed the broad workspace-route audit. That failed run is retained as historical evidence; final-pin CI48209311821 passes the same audit. No assertion was weakened. User approved the compact Stats/Details Team revision and KYC role/status handling before Build135 deployment.

## Signed delivery

[Build135 APK](https://brokeriq.mymultimeds.com/downloads/BrokerIQ-v2.3.94-build135.apk),191114136bytes, SHA256`ac2fb6677a0167af875f0b4fa1df936845e4b4ef2e4e473ec3facff4f5f89307`. Expected signing certificate verified;62 native libraries passed alignment checks. [Live release history](https://brokeriq.mymultimeds.com/updates) retains both completed module releases.
