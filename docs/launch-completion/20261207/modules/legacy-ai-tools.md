# Legacy AI Tools — release candidate

Status: **user-approved Legacy AI Tools and the first two13December sharing fixes are deployed as v2.3.100 / Build141**. Exact source `28de0c531575298ded06dd7d4a473e62153088c3`. Public identity/checksum, landing/history and retained downloads passed; the first15-minute release-window health/login/process observation passed with15samples. This is scoped module delivery, not whole-product or physical-device acceptance.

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

Evidence directory: `../evidence/legacy-ai-tools/`. Raw logs, private QA credentials and provider keys are excluded from source control. Only isolated QA records were written; no customer message or paid inference occurred; deployment changed only the reviewed module state, runtime release pointers and module-history publication.

## Final released verification

[Exact-pin CI49137863781](https://github.com/gityash2024/BrokerIQ/actions/runs/49137863781) passed: shared244, APIunit638, PostgreSQL1305 with43conditional skips, Broker-first159+25, native444/78suites, Web59 with one conditional skip, production builds/typechecks, storage26 and protection3.

Signed APK191944148bytes, SHA256 `584f2e49789ae1c8ac8849d64807e6ee5aa122d8f0cec233b1e036220acd00d2`. Expected signer, selected access sound,62libraries/16KB alignment, secure Activities and required permissions passed. The140→141 upgrade and final141 replacements retained the original app-owned file/preferences, UID/dataDir/first-install identity; final cold launch passed with an empty crash buffer. No data clear or physical-device acceptance is claimed.

N01 removes duplicate media text only where media badges already show it. N02 adds token-bound1200×630property preview images for authorized photos, video-only real frames and signed Half shares. Current authorization is rechecked before work and response; old single-property formats/links remain compatible. Client messages/metadata omit tenant suitability and Created/Possession dates. Real HTTP/encrypted-storage cases verify Full/Half media, grant fallback, expiry/revocation and bounded source reads; live existing photo/video/legacy galleries and crawler/JPEG retrieval pass. This does not establish a recipient's WhatsApp cached preview has refreshed. No human messages were sent.

Before activation, private candidate11read-only role/unauthenticated checks passed with workers disabled, and fresh encrypted off-host scratch restore verified136tables,5013media files/3363319583bytes and50private KYC documents. The94migration directories/95files and four compiled guards are unchanged. No production migration, seed or restore ran. Legacy module became ACTIVE for its existing Super Admin/Broker Admin roles; other module policies, OTP and minimum2.3.0 remain. Three neighboring process identities/status/restart counts are unchanged; application paths match the retained boot baseline. Only BrokerIQ saved boot entries were updated.

Public Home and updates renders pass1440/390px with no overflow/page errors. All eight module history entries and134–141downloads remain reachable. [Public history](https://brokeriq.mymultimeds.com/updates), [signed APK](https://brokeriq.mymultimeds.com/downloads/BrokerIQ-v2.3.100-build141.apk), [sanitized verification](../evidence/legacy-ai-tools/verification.json).

The initial operator comparator expected cwd/script fields absent from the older deployed activation helper snapshot. It failed after healthy activation; no neighboring process had changed. The corrected check retains PID/status/restart comparisons and verifies paths against the prior saved boot configuration, treating pm2-logrotate as a PM2 module. Failed outputs remain historical evidence. Public identity/checksum and scoped boot persistence pass.

## Next module and newly confirmed client scope

Move to [Marketplace extensions](marketplace-extensions.md) and the [late13December confirmed additions](../CLIENT-ADDONS-20261213-NEXT.md): A+/A/B/C/D internal manual grades with legacy mapping and administrator-only card updates; compact filters, authorized thumbnails and selected-only sharing; per-client already-shared history/duplicate confirmation plus requirement matching; explicit assigned-property Agent editing without role promotion. These additions are being implemented after the Build141 pin and are not deployed in141. Capture actual Web/native screens for their own approval before the next release. Physical-device, provider/cache and wider performance/soak gates remain open.
