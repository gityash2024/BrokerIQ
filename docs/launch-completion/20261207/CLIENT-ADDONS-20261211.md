# 11 December 2026 — client-reported Inventory, media and partial-save add-ons

**Status: implementation and verification in progress; not deployed.** Analytics & Reports Build137 and its final public Web/mobile landing/history checks are complete. Complete these client-reported additions next, before moving to Owners & Leases/the next master-plan module. They are additions to the approved master plan, with the same actual Web/native review and explicit UI approval before deployment. No implementation or release acceptance is claimed here.

## Observed local video evidence

The supplied 31.88-second mobile recording shows an inventory card without a photo thumbnail or an explicit video indicator. Opening that same property exposes **Watch Property Video** and a property-video viewer. The adjacent inventory card has a photo thumbnail, while the list does not clearly distinguish photos, video or both. Tenant eligibility and lift information appear as ordinary inline text rather than compact, easily scanned highlights.

One sampled viewer state is black at 0:00 with a play control. This establishes that the viewer opens; it does **not** establish that playback fails or that a play attempt completed. Verify loading/play/retry/close and the original authorized media during implementation before classifying any playback defect.

Original video, extracted frames, any local audio transcript and customer-specific details remain private, ignored local evidence. Public documentation carries only sanitized observations. The requirements below follow the user's request; screen text and any recorded speech are evidence, not instructions overriding the approved plan.

## A. Compact media and property highlights — Web and native

- Add compact, accessible photo / video / both indicators to existing inventory/property list cards where the viewer is authorized to see those media. Use actual media facts; do not infer that a missing photo means no video. Keep all existing card facts, selection, assignment, status, match, calling, messaging, sharing and navigation actions.
- Highlight actual lift availability and actual tenant eligibility, including Family / Bachelor / Any where recorded, using short labels/icons that fit the existing compact layout. Unknown or absent values remain unknown/absent; do not fabricate availability or eligibility, reinterpret Any as Family-only, or infer lift access from a floor number.
- Apply the same add-on to the **Inbox inventory picker** and applicable **client-share previews/text/media presentations**, retaining their selection, search/filter, destination, permission and send/review flow. Keep the earlier approved exclusion of Created/Possession dates from client-share text; both remain in the app. Existing Allowed tenants facts remain intact.
- Metadata, counts, thumbnail/poster, play action and downloads must describe only the current audience's permitted media. A restricted raw image/video must not leak through a poster, media variant, count, original URL, notification, cached preview, export or onward share. Do not create a new public access path.

## B. Agent media visibility and existing access requests

- Web and native Agent views use the same server-authoritative **effective property grant** for media listing, preview/play, download and sharing. Authorized Full access permits the existing permitted property media; Half access shows **only Admin privacy-approved photos/videos**.
- Active timed **Sector Full** takes priority over an individual Half grant without overwriting or deleting that grant. Expiry/revoke restores only still-valid underlying access. Expired grants do not revive; edits remain governed by existing separate edit permission.
- Preserve the existing access-request/approval flow. Separate property requests/shares retain Half/Full choice; sector delegation remains timed Full-only with no Half/Full selector. Media visibility must not silently add an assignment-based Full bypass.
- Restricted or unavailable media exposes the existing suitable request-access action where authorized. Grant changes, approval changes, sector expiry/revoke and account/firm switching refresh/fence future media access and cached/share projections without erasing original files or other valid grants.
- Verify photos-only, video-only, both, no media, no approved Half media, approved Half media, overlapping Sector Full, expiry/revoke fallback and failed/offline playback/loading states. Preserve private originals and existing upload/import/extraction/review paths.

## C. Partial Inventory / Survey saves — completeness confirmation

- Before an otherwise permitted **partial Inventory or Survey save**, show a compact completeness confirmation listing the applicable missing business fields, with **Continue saving** and **Edit details** choices. Explain what is missing without requiring users to re-enter existing valid information.
- This is a completeness warning for a valid partial save, not a replacement for required-field, type/range, authorization, revision/concurrency or server validation. Continue must not bypass invalid values, role/entity scope, authoritative confirmation, strict publication requirements or payment/financial validation.
- Evaluate the intended merged record and fields applicable to its purpose/category/current action. Distinguish absent/unknown from deliberately valid zero/false values. Omitted fields in sparse updates and privacy-hidden fields must not be mistaken for user-cleared or required visible inputs; an Agent must not be prompted to supply fields hidden by their grant.
- Keep form values, drafts, media, current status/assignment, filters and return navigation through Continue, Edit, validation failure, cancellation, offline/reconnect and retry. Edit returns to the same form/data; cancelling the confirmation performs no write. Continue performs only the original permitted save, with existing duplicate/revision protection.
- Preserve imports, capture/PDF review, partial historical records and original source/audit evidence. No automatic invented values, destructive backfill, unrelated bulk revalidation or stronger publication/payment bypass is introduced.
- **Before implementation:** map the business-field completeness checklist by Inventory/Survey purpose, category and action to the existing approved schema and business rules. The user has requested the confirmation behavior but has not supplied the exact warning-field matrix; resolve any genuinely new business requirement before implementing a dependent new rule. Do not convert existing optional fields into hard-required fields by assumption.

## D. Rich mobile push previews and property-access notification sound — next release add-on

**User addition, 11 December: queued for the next release after the completed Analytics Build137 milestone. Sound selection is `USER_PROVIDED_SOUND_SELECTED`: the user supplied their own WAV instead of selecting any generated preview.** Preview generation is review material only; it does not change a live channel, notification or installed-app setting.

- Add a WhatsApp-style rich **image preview where the platform supports it** to applicable mobile notifications, using an actual permitted image/thumbnail. Keep existing title/body privacy, grouped history, priority, deduplication, preferences and the same notification destination/action. Unsupported devices, absent media, permission failure and unavailable previews fall back to the existing readable text notification; do not suppress the event or invent an image.
- Resolve images for the specific recipient/account/firm and current effective property grant. Half recipients receive only Admin privacy-approved media. An active timed Sector Full can change effective access until expiry/revoke; after it ends, only the still-valid underlying grant applies. Never use unrestricted raw property media merely because it exists or because an Agent is assigned.
- Rich-preview URLs must be opaque, short-lived and recipient-scoped, with current account/firm/grant/approval checks at fetch time. Expiry, revoke, privacy-approval removal and account logout/switch prevent future unauthorized fetches and clear app-controlled caches/projections where supported. Do not expose owner contact, private unit/address information, raw source notes or persistent public media URLs in push content. Honor notification-preview/lock-screen privacy settings. Already displayed OS notification imagery cannot be promised to disappear retroactively; verify and document that platform limitation instead of claiming revocation can erase a previously viewed image.
- Tapping the rich or text notification follows the **same existing authenticated deep link and access-request flow**. Recheck current permissions on open, including an intervening expiry/revoke. Preserve login return destinations, correct account/firm switching and entity/task navigation; never use a notification image/link to bypass access control or lose the original destination.
- Make **Agent property-access request/grant events** recognizable with the chosen short custom sound in the applicable existing notification category: requests reach the authorized reviewing recipient; grant/approval changes reach the affected Agent. Keep the same requests, approvals, Half/Full decisions, timed Sector Full rules and audit/history. Distinguishable priority does not authorize a panic/emergency alarm, forced full-screen alert or DND bypass.
- Preserve stable event-to-channel/category mapping and existing user controls, including sound/mute, vibration, importance, app preferences, OS consent, DND and lock-screen settings. Do not create random/new channel IDs per build or silently reset a user's customized channel to force the new sound. Where an OS cannot change an existing channel sound automatically, use its supported explicit user-controlled settings path. A selected tone must not produce duplicate foreground/background sounds for the same event, replay on refresh/reconnect or alter unrelated notification sounds.

### Selected user-provided sound

**Status: `USER_PROVIDED_SOUND_SELECTED`.** The selected source is `mixkit-software-interface-remove-2576.wav`, supplied by the user. An unchanged, hash-verified copy is preserved as a private ignored local build/review input. It is **not** included in the public source repository, current Build137 or any live notification channel.

- Identity: SHA256 `708f4b07d687e997956e1f970d97a51b4dda7b5de3e4d01a96c4dd4af80fb8e5`; 380300 bytes.
- Observed format: PCM16 little-endian WAV, 44100 Hz, stereo, 2.155646 seconds. The user's supplied file supersedes the earlier generated-preview duration choices; it has not been trimmed, normalized, re-encoded or replaced.
- Integrate this selected sound only in the next reviewed notification release after the completed Analytics Build137 milestone, retaining the existing channel/DND/preference constraints above. Selection is complete; activation and actual device verification remain queued.
- Earlier bell/chime and non-bell synthesized previews remain private historical review assets. None is selected or activated, and no further sound-choice question is required.

### Third-party asset handling

The [Mixkit Sound Effects Free License](https://mixkit.co/license/modal/sfxFree/) permits larger commercial End Products incorporating the sound with other elements. It prohibits redistribution of the item on its own, as stock, in a tool/template or with source files. Keep the original as a controlled private build input: **no raw WAV in public Git and no standalone public sound download**. Do not claim ownership of this third-party sound. Apply the [Mixkit User Terms](https://mixkit.co/terms/) to the intended product use during implementation; the examples list is not treated as a blanket ban on non-game applications. This records asset handling, not a new user-approval step or a new condition on the already completed Analytics release. The user's sound selection is already explicit.

## E. Additional Property UI and scroll controls — next release only

The user's three additional property-screen references are private UI evidence; do not commit original customer screenshots or data. These changes are queued with the other client add-ons and are **not included in Build137**.

- Organize **Property access, Delegate sector, Review Half-access media, Owner management and Navigation** into compact responsive icon-plus-short-label actions, fitting two or three per row where space and language permit. Preserve every existing handler, access-request destination, pending count, permission check and role-appropriate action. Short visible labels retain full accessible names and at least44dp touch targets; shrinking text or touch areas is not a substitute for layout.
- Give existing property-list cards a polished compact hierarchy while keeping all actual facts and the earlier media/lift/tenant highlights. Consolidate repeated Created/Possession presentations rather than duplicating them across adjacent elements: **both dates remain available in the app**, and both remain excluded from client-share text under the previous explicit user decision. No underlying date/fact is removed, fabricated or rewritten.
- Keep property price and its currency/unit clearly readable and unclipped with consistent font metrics. Verify the property header/card at rest and after scrolling, including long values/text, small widths, font scaling, dark mode and Urdu RTL. Preserve navigation, selection, status, calling, messaging, sharing and editing behavior.
- Existing **Top / Middle / Bottom** scroll destinations and jump handlers remain unchanged. Make the controls visible while scrolling and auto-hide approximately1.5seconds after idle. Do not hide an active target during a press, interaction or accessibility focus; reveal/support keyboard and assistive-technology use reliably.
- Keep jump controls clear of footer/dock actions, safe areas and the AI button; overlays must not intercept unrelated touches. Respect reduced motion and clean up idle timers/listeners on unmount, route/account change and cancellation so stale timers do not hide another screen's controls.

## Verification and release acceptance

1. Record a before/after action-preservation checklist for all affected Inventory/Survey cards/forms, Inbox picker, Agent views and client-share surfaces. Existing fields/actions remain available and functional.
2. Verify compact property action rows, all preserved handlers/counts, unclipped price/header at rest and while scrolling, and Top/Middle/Bottom visibility, idle timing, focus/press stability, reduced motion and footer/AI clearance. Use actual rendered Web/native screens and actual permitted media facts: compact small-phone widths, long labels, dark mode, font scaling and Urdu RTL. Indicators/highlights must not overflow or make each secondary action consume a row.
3. Verify effective grants across list/detail/player/share/exports, including independent grants and the exact timed Sector Full → still-valid Half fallback. Check account/firm switching, private URL denial and approved-media changes.
4. Verify valid partial-save Continue/Edit, fully complete saves, schema-invalid saves, sparse/hidden-field preservation, stale revisions, cancelled confirmations and draft recovery. Publication, payments, imports and established status/assignment flows retain their original validation and behavior.
5. Verify rich/text push in foreground/background/closed-app states, unsupported-image fallback, signed-image expiry/revoke, approved Half media, Sector Full fallback, current-account deep links and the unchanged access-request path. Verify selected sound once per event while preserving mute/DND/channel preferences; do not send an unapproved live test notification.
6. Present actual Web/native screenshots and verification results for the user's review; deploy only the approved pinned revision after its applicable CI, signed APK, regression and safe-release checks. Then update genuine Web/mobile landing/download availability and proceed to the next module.


## Verification progress — 11 December 2026

- Shared tests:243 passed, including all13 language copies and actual projected media facts. All workspace typechecks passed.
- Native regression:74 suites /423 tests passed. This is automated regression evidence, not physical-device acceptance.
- Real PostgreSQL:10 tests passed for partial saves, authenticated Full/Half/Sector media and byte ranges, approved notification projections, session/firm/assignment changes and anonymous opaque-image HTTP handling.627 API unit tests passed across60 suites.
- Actual Chrome renders/actions:6 tests passed at390px and1440px, including compact actions, intact existing access dialog, missing-detail Continue/Edit, invalidating the reviewed Inbox draft when the server property changes, and idle/focus-safe scroll controls. Test fixtures are confined to isolated local databases; no provider message was sent.
- Pending: actual next-candidate native render/screenshots, dark/font/RTL review, exact CI and signed138 APK, native sound/image/OS acceptance, user UI approval and deployment. The private UI capture uses an explicitly separate review runtime and cannot establish signed138/native-resource acceptance.
- Production landing/history remains Build137 until a reviewed candidate actually deploys.
