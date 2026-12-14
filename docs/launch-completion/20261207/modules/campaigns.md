# Campaigns — implementation and staged UI review

Status14December2026: implemented and scoped regression verified; actual responsive Web/native screenshots prepared. **Not deployed.** Production remains approved Marketplace143. The user authorized continuous module work while away; new UI remains staged for approval.

## Existing flow retained

Campaigns still target only the firm's own active leads, use its own approved WhatsApp Business templates and/or the existing platform email channel, exclude STOP/unsubscribed leads and require an explicit sending confirmation. The existing5000-recipient maximum,20-recipient batches,6-second spacing and200 daily email limit remain. Broker Admin authority, separately granted Sub-Broker Admin access, Agent own-draft scope and Admin sending approval, firm isolation, paid-plan/restriction/module gates and Super Admin/Moderator cancellation oversight remain explicit. Existing Inbox broadcast and single-property sharing are separate.

## Changes and evidence

Four existing defects reproduced with real isolated PostgreSQL and intercepted transports: concurrent Start doubled recipient snapshots; overlapping batches duplicated sends; Cancel did not stop the rest of a selected batch; a newly received STOP could be ignored by that batch. Durable per-recipient claims, serialized campaign transitions, fresh permission/lead checks and transactional counters now address those cases. Recipient snapshot, initial queue insertion and approval audit commit together. Interrupted claims require provider-receipt review instead of automatic resend; no claim of exactly-once provider delivery is made. Daily email attempts reserve the existing cap atomically across campaigns.

Scheduled approval, pause/resume and cancellation retain sent history and pending work. Pending jobs are cancelled with the campaign. A provider request already in flight may finish after Pause/Cancel. Creator/caller permissions, firm/feature/module/plan access, STOP and template approval are rechecked before outbound channels. A restricted caller cannot borrow the draft creator's authority. Sub-Broker Admin grants are explicit and its audit role stays unchanged; no existing account is granted access automatically.

Optional property selection reuses the approved privacy-reviewed multi-property client link. No property details are copied into campaign records. Preview and each delivery recheck the current link, creator scope, permitted properties and expiry. Owner contact, exact unit/address, grade, tenant suitability and dates remain private. Email includes only the safe link; WhatsApp requires an explicit`{properties}` template parameter. Expired/revoked links pause pending work. The recipient limit is adjustable1–5000; this bounds recipients, not third-party rupee charges. The firm's existing provider billing remains separate.

Web and native provide Audience/Message/Review, editable drafts, all approved body-template parameters, preview, recipient cap, optional properties, schedule and delivery states. Native has a compact header/status filter and reachable fixed footer. Fresh edit loads wait for the current response; a stored draft timestamp rejects stale saves without overwriting another editor. Native and Web account scopes are captured for requests and delayed actions. Public unsubscribe responses prohibit storage/indexing/referrers and concurrent taps create one opt-out event.

Four additive migrations add scheduled/paused/interrupted-review states, nullable lifecycle timestamps, optional client-link reference the existing default recipient cap, approval identity/assigned audience, and nullable paid budget/attempt allowance. Old migration SQL is unchanged. These migrations have run only on isolated databases; production has not been migrated for Campaigns.

Agents can create/edit only their own drafts and target only currently assigned leads; Admin approval remains mandatory. Attribution is recorded once when a recipient is settled successfully. New paid WhatsApp starts require an explicit positive budget, allowance per attempted send and Admin acknowledgement. Reservations are atomic and exhausted allowance pauses pending work. These manually approved allowances do not set provider tariffs or replace its account spending cap. No autonomous Agent brand/channel/budget delegation is granted.

## Verification

- Shared260 and native458/81suites pass, including fresh draft revision and multiple template parameter coverage.
- Five owning API/permission/plan/job suites90checks pass. New campaign lifecycle coverage19 includes concurrency, cancellation, STOP, interrupted delivery, durable enqueue rollback, daily cap, unsubscribe, strict template approval, role/firm scope, privacy/revoke, stale editors and delegated revocation.
- Existing client-link privacy/media and broker growth flows remain in that regression. Actual private Web review passes1440/390/320 with no page errors or horizontal overflow, including edit/save and pause/resume.
- Actual native debug review passes360dp and320dp/font1.3 for draft edit, message/properties review, Save and pause/resume; device settings restored. An earlier fixed-footer whitespace error and harness timing/profile/label failures were retained, corrected and rechecked. This is current Metro source on an owned QA emulator, not a signed release or physical-phone acceptance.
- All three typechecks and formatting pass. Exact-commit [CI49186194237](https://github.com/gityash2024/BrokerIQ/actions/runs/49186194237) passed at `b0359be02bc0e4a605cad0da093618fba23b5747`: APIunit638, PostgreSQL1344/43conditional skips, Broker-first184+25, native458 and browser70. Final migration recovery rehearsal, signed APK/upgrade and production deployment remain later gates after UI approval. Owning browser regression passes3 actual API/Web journeys at320/390/1440 on a dedicated local test database. Broker-first Campaign/permission acceptance passes40 checks.

All fixture writes are isolated. Interactive QA workers are disabled and real mail/WhatsApp transport is blocked. Browser regression uses normal workers with future-only campaign records removed afterward. Automated transport tests intercept providers. No client campaign, real provider charge or automatic campaign activation occurred. The module remains coming soon in production.

[Staged evidence](../evidence/campaigns/verification.json). Continue independent Co-broking work while this UI waits for review.
