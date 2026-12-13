# Legacy AI Tools — release candidate

Status: **implementation and isolated regressions complete; actual UI review, final source CI and signed upgrade verification pending**. Production remains Team & Agents Build140. No Legacy deployment is claimed. Candidate version: v2.3.100 / Build141.

## Preserved scope and behavior

- Web public-listing rental scanner remains `/broker/scanner/listing-drafts`; native remains `/listing-scanner`. The separate Inventory Capture workspace at `/broker/scanner` is unchanged.
- Existing camera/gallery, multi-page scan, retry/rotation, manual correction, all listing fields, Draft save and Submit for Review remain. Imports only create Draft/Pending Review records; nothing publishes automatically.
- Existing Broker Admin/Sub-Broker Admin/Agent hierarchy, route guards, plan quotas and module availability are retained. No new Agent role permission or implicit module activation is introduced.
- Description helpers return editable suggestions. Existing text changes only after explicit Use description; no automatic database save or publication occurs.

## Completed changes

- Both scanners retain encrypted, account-scoped local draft recovery. Account/permission changes fence late responses and imports. Concurrent picker/scan/import actions are guarded.
- Stable client row IDs and firm-scoped transactional import replay prevent duplicate records after a committed request loses its response. Changed payload reuse returns conflict. Existing callers without retry IDs remain supported; partial row errors remain visible.
- Extraction requires a valid bounded rows array. Malformed JSON cannot silently turn into an empty successful scan.
- Legacy generation uses the shared free-provider service with capability-aware free vision/text fallback, zero-price/privacy routing, bounded deadlines and honest missing-integration/rate-limit errors. No paid fallback is enabled.
- Web mobile rows use compact cards with full-field editing; desktop retains the editable table and area slider/exact-entry controls. Native scanner has compact source previews, a horizontal property-type chooser and adjacent Draft/Submit actions. Native description assistance is now reachable behind the existing feature flag. Reopened null-coordinate drafts now send numeric/null coordinates, preserving the existing listing save contract.

## Verification so far — 13 December 2026

- Full native regression: **78 suites / 444 tests passed**. Web/mobile type checks passed. Changed-source ESLint: zero errors (existing warnings remain).
- Shared AI unit plus real PostgreSQL Legacy HTTP regression: **47 tests passed**. Cases include invalid model JSON, private Draft import, concurrent/lost-response replay, partial errors, old callers, firm/creator separation, access restrictions and read-only description generation.
- Actual browser journeys: **2 passed** against the real isolated API/PostgreSQL. Private recovery and lost-response retry preserve records; newer authored text survives a late AI response; editable preview application does not update the stored Draft.
- Real configured free-provider text and image calls both passed separately. The controlled register scan extracted ₹42,000 and 2 BHK correctly. Retired-model/429/empty responses were also observed; free-provider capacity remains external and is not guaranteed. Errors preserve drafts and existing text.
- Web 1440/390px and native 360dp plus hot 320dp/130% text renders passed. System font changes followed by app resume retain the complete editable row and remeasure controls without discarding the draft. A real native scanner Draft save created exactly one private record with the recorded rent; no publication occurred. The listing editor also preserved original text through a free-provider capacity failure, then explicitly saved the same Draft with valid coordinates. Native source renders are captured locally. Description preview visuals replay the **previously recorded real provider response**, separately from live provider verification; they do not claim a fresh provider success. QA APK is debug-signed and is not the official signed release.

Evidence directory: `../evidence/legacy-ai-tools/`. Raw logs, private QA credentials and provider keys are excluded from source control. Only isolated QA records were written; no customer message, paid inference or production database change occurred.

## Remaining release gates

Obtain user approval of actual Web/native layouts, pass exact-pin CI, build and inspect the signed APK, verify in-place upgrade/data retention, then run private candidate/final regression and publish matching API/Web/mobile landing/download history. Production activation must be separately reviewed for module gating; do not broaden existing role permissions. Physical-device camera/account/draft acceptance and wider master-plan performance/soak gates remain open.
