# Legacy AI Tools — release candidate

Status: **implementation, actual renders, exact-pin CI and signed emulator verification passed; user UI approval and production candidate/deployment checks remain pending**. Production remains Team & Agents Build140. No Legacy deployment is claimed. Candidate: v2.3.100 / Build141, source `a05f03c37836fb30300c80fb963808ceb153302a`.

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

## Final candidate verification

[CI49123648992](https://github.com/gityash2024/BrokerIQ/actions/runs/49123648992) passed on the signed source: shared243, APIunit637, PostgreSQL1304 with43conditional skips, Broker-first159+25, native444/78suites, Web58 with one conditional skip, production builds, workspace typechecks, private-storage and native-protection checks.

The final signed APK is191943476bytes with SHA256 `8c50aadf3b6329ef57181e55799854a440a8b486796fdb11a45a5b872aeca17b`. Expected certificate, selected access sound,62native libraries/16KB alignment and secure Activities passed. An actual140→141 upgrade followed by the final same-version141 candidate replacement retained the original app-owned file/preferences, UID, first-install identity and dataDir. The final candidate cold-launched in the foreground with no crash-buffer entry. No data clear was used; physical customer account/draft acceptance is not claimed.

[Sanitized verification](../evidence/legacy-ai-tools/verification.json). Superseded unpublished141 artifacts and the temporary plaintext provider export were removed; published releases, current candidate, source, data, dependencies and cached audio model remain intact.

## Remaining release gates

Obtain user approval of actual Web/native layouts, then run private candidate/final regression and fresh backup verification before publishing matching API/Web/mobile landing/download history. Production activation must retain existing module and role boundaries. Physical-device camera/account/draft acceptance and wider master-plan performance/soak gates remain open.

The new13December sharing-picker duplicate-media-text and property-image-preview requests are [queued for the next module/release](../CLIENT-ADDONS-20261213.md), as requested; they are not included in this Legacy candidate.
