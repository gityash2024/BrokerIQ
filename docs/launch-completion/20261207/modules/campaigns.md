# Campaigns — reviewed release144

Status14December2026: revised Web/Android UI approved and released as **v2.3.103 / Build144**, source `6e2603c2699d82c50d86ebe5fb5599896c645b03`. [Final release evidence](../evidence/campaigns-release/verification.json). Prior implementation/rejected UI evidence is retained.

## Existing flow retained

Campaigns still target only the firm's own active leads, use its own approved WhatsApp Business templates and/or the existing platform email channel, exclude STOP/unsubscribed leads and require an explicit sending confirmation. The existing5000-recipient maximum,20-recipient batches,6-second spacing and200 daily email limit remain. Broker Admin authority, separately granted Sub-Broker Admin access, Agent own-draft scope and Admin sending approval, firm isolation, paid-plan/restriction/module gates and Super Admin/Moderator cancellation oversight remain explicit. Existing Inbox broadcast and single-property sharing are separate.

## Changes and evidence

Four existing defects reproduced with real isolated PostgreSQL and intercepted transports: concurrent Start doubled recipient snapshots; overlapping batches duplicated sends; Cancel did not stop the rest of a selected batch; a newly received STOP could be ignored by that batch. Durable per-recipient claims, serialized campaign transitions, fresh permission/lead checks and transactional counters now address those cases. Recipient snapshot, initial queue insertion and approval audit commit together. Interrupted claims require provider-receipt review instead of automatic resend; no claim of exactly-once provider delivery is made. Daily email attempts reserve the existing cap atomically across campaigns.

Scheduled approval, pause/resume and cancellation retain sent history and pending work. Pending jobs are cancelled with the campaign. A provider request already in flight may finish after Pause/Cancel. Creator/caller permissions, firm/feature/module/plan access, STOP and template approval are rechecked before outbound channels. A restricted caller cannot borrow the draft creator's authority. Sub-Broker Admin grants are explicit and its audit role stays unchanged; no existing account is granted access automatically.

Optional property selection reuses the approved privacy-reviewed multi-property client link. No property details are copied into campaign records. Preview and each delivery recheck the current link, creator scope, permitted properties and expiry. Owner contact, exact unit/address, grade, tenant suitability and dates remain private. Email includes only the safe link; WhatsApp requires an explicit`{properties}` template parameter. Expired/revoked links pause pending work. The recipient limit is adjustable1–5000; this bounds recipients, not third-party rupee charges. The firm's existing provider billing remains separate.

Web and native provide Audience/Message/Review, editable drafts, all approved body-template parameters, preview, recipient cap, optional properties, schedule and delivery states. Native has a compact header/status filter and reachable fixed footer. Fresh edit loads wait for the current response; a stored draft timestamp rejects stale saves without overwriting another editor. Native and Web account scopes are captured for requests and delayed actions. Public unsubscribe responses prohibit storage/indexing/referrers and concurrent taps create one opt-out event.

Four additive migrations add scheduled/paused/interrupted-review states, nullable lifecycle timestamps, optional client-link reference the existing default recipient cap, approval identity/assigned audience, and nullable paid budget/attempt allowance. Old migration SQL is unchanged. All four migrations passed fresh restored-backup rehearsal and live preservation checks; old138table rows/values and migration history were retained.

Agents can create/edit only their own drafts and target only currently assigned leads; Admin approval remains mandatory. Attribution is recorded once when a recipient is settled successfully. New paid WhatsApp starts require an explicit positive budget, allowance per attempted send and Admin acknowledgement. Reservations are atomic and exhausted allowance pauses pending work. These manually approved allowances do not set provider tariffs or replace its account spending cap. No autonomous Agent brand/channel/budget delegation is granted.

## Verification

- Shared260 and native458/81suites pass, including fresh draft revision and multiple template parameter coverage.
- Five owning API/permission/plan/job suites90checks pass. New campaign lifecycle coverage19 includes concurrency, cancellation, STOP, interrupted delivery, durable enqueue rollback, daily cap, unsubscribe, strict template approval, role/firm scope, privacy/revoke, stale editors and delegated revocation.
- Existing client-link privacy/media and broker growth flows remain in that regression. Actual private Web review passes1440/390/320 with no page errors or horizontal overflow, including edit/save and pause/resume.
- Actual native debug review passes360dp and320dp/font1.3 for draft edit, message/properties review, Save and pause/resume; device settings restored. An earlier fixed-footer whitespace error and harness timing/profile/label failures were retained, corrected and rechecked. This is current Metro source on an owned QA emulator, not a signed release or physical-phone acceptance.
- All three typechecks and formatting pass. Exact-commit [CI49186194237](https://github.com/gityash2024/BrokerIQ/actions/runs/49186194237) passed at `b0359be02bc0e4a605cad0da093618fba23b5747`: APIunit638, PostgreSQL1344/43conditional skips, Broker-first184+25, native458 and browser70. Final exact-pin CI, restored-backup rehearsal, signed APK143→144 upgrade and production/public checks subsequently passed; see release144 evidence. Owning browser regression passes3 actual API/Web journeys at320/390/1440 on a dedicated local test database. Broker-first Campaign/permission acceptance passes40 checks.

All fixture writes are isolated. Interactive QA workers are disabled and real mail/WhatsApp transport is blocked. Browser regression uses normal workers with future-only campaign records removed afterward. Automated transport tests intercept providers. No client campaign or real provider charge occurred. Following explicit UI/release approval, only the Campaigns module policy was enabled for its reviewed roles; existing account grants were not rewritten.

[Retained implementation evidence](../evidence/campaigns/verification.json). Continue Co-broking on the verified Campaigns release baseline.

## Revised UI after user feedback

The first Campaigns UI was explicitly rejected. The revision uses a concise metrics overview, desktop campaign table, compact mobile campaign rows, readable lifecycle tabs and a stepper with completed-step markers. The editor separates audience information, campaign facts and an Email/WhatsApp message preview. Mobile fields use stacked labels and a fixed Save/Continue footer; horizontal metrics preserve listing height. Only existing backend values are shown; there are no invented conversion/spend charts or new external ad integrations. Existing approval, permissions, privacy, scheduling and sending handlers are retained.

Reference research: [Google Ads overview](https://support.google.com/google-ads/answer/7321090), [Google campaign setup](https://support.google.com/google-ads/answer/6324971?hl=en), [Housing seller dashboard guidance](https://support.housing.com/support/solutions/articles/4000200869-what-is-a-seller-dashboard-), [Housing partner products](https://housing.com/partners). Housing's authenticated campaign screen was not accessible, so no exact reproduction is claimed. The revision adapts overview/setup patterns to BrokerIQ's existing WhatsApp/email workflow.

Revised UI approval was recorded before publication. Final CI applies to exact release source6e2603; public release/download checks passed after activation.

Revised UI checks pass Web1440/390/320 with edit/save and pause/resume, Agent versus Admin actions and manual paid allowance; Android360/320 with font1.3, restored device settings and actual draft save; native458/81suites, both UI typechecks, formatting and lint0errors. The owning browser regression now explicitly waits for the saved detail route before changing its future-only fixture, avoiding an implicit heading-based navigation race. [Current revised screenshots and evidence](../evidence/campaigns-redesign/verification.json).
