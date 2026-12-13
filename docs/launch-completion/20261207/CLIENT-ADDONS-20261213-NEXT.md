# Confirmed next-release client additions — 13 December, late follow-up

These follow the current Legacy AI Tools / Build141 delivery. N01 duplicate Photos and N02 authorized property-image crawler preview remain included in Build141; do not reclassify them as pending.

## Confirmed choices

- New internal grades: A+ Ultra Luxury, A Luxury, B Premium, C Standard, D Economy. Old Grade1 Luxury maps to A, Grade2 Premium to B, Grade3 Standard to C; ungraded stays ungraded. Never infer a grade from price, description, AI or media.
- Inventory and Survey forms, detail, listing cards and Inbox property picker show compact grade badge with a full accessible label. Internal broker/agent information only: never add it to client text, galleries, crawler metadata, notifications to clients or public pages.
- Card quick edit: Broker Admin and only inventory-edit-authorized Sub-Broker Admin. Agents read only. Preserve existing property scope and delegated permissions; a shortcut must never grant broader property editing or access. General create/update/import paths must enforce the same grade authority. Preserve unrelated details, media, contacts and revision checks; stale changes must refresh rather than overwrite.
- Picker: both compact filters (budget/BHK/sector/furnishing/grade/media) and authorized thumbnail/media/lift/internal tenant/grade badges, plus selected-only view. Retain selection across search, pagination and filters, existing 4 formats, bulk select/clear, permission/expiry refresh, Preview/Send and existing composer text.
- Both sharing aids chosen: client-specific already-shared date/history with a duplicate warning/confirmation, and requirement matching with understandable reasons. Establish existing persisted delivery data and requirement sources first. A preview, copy or failed send is not a successful send. Preserve explicit consent to send and broker/agent visibility; no invented delivery status or undisclosed cross-client history.
- Actual Web and native screenshots must be reviewed before deploying this next release.

## New video — Confirm availability permission

File: WhatsApp Video 2026-12-13 at22.17.35(1).mp4,45.2seconds. Locally inspected frames and audio. The client can call a Survey contact as Agent but cannot Confirm availability, and reports having to elevate the account to Sub-Broker Admin. The desired fix must not require role elevation or expose unrelated details/actions.

Confirmed user choice: an explicit Broker Admin permission applies only to assigned properties. Latest clarification: the Agent must be able to fill all fields in the existing availability review/editor, rather than a reduced availability/price form. Keep the role unchanged and other properties inaccessible. Grade remains administrator-only under the separate explicit grade decision. Reassignment, revocation and expired detail access must be rechecked at the server. Existing Confirm button opens inventory-edit makeAvailable; both Web/native disable on inventory edit/canEdit, so read-only/call-only users cannot confirm. Audit route and server write scope before implementation; never loosen general inventory:edit to solve a narrower task.

## Verification to add

Old/new grade compatibility, unknown/ungraded, filters across old records, field preservation and concurrency; Admin/SubAdmin/Agent/foreign-firm API denial; all ingress/edit/import paths; internal badge visibility under current Full/Half rules; grade/tenant/date omission from client text and metadata; selected-only pagination/search and revoked selection; thumbnail fallback and scope; exact-recipient successful-share history and duplicate confirmation; honest requirement match/missing-data states; separate availability permission boundaries using the confirmed assigned-only/full-field choice.

## Implementation checkpoint (not deployed)

Implemented after the Build141 pin: five-grade compatibility and old-client empty-grade protection; constrained create/update/bulk and dedicated revision-checked grade API; owner/client grade privacy; account-scoped Web/native quick editors, forms and badges; compact media/grade filters, projected-media thumbnails, selected-only search and all-page selection; per-linked-client successful outbound history and duplicate acknowledgement; saved-requirement matching; explicitly opted-in assigned-Agent full-field editing, photo attachment and upload staging. Existing Half restrictions, assignment/revocation checks, Grade/Delete/Publish/assignment authority and existing four share formats are retained.

Latest UI feedback: **Match belongs in the same wrapping badge row as media, tenant and grade.** Web/native use the existing highlight container for matching/history pills, wrapping only when the screen needs it. No match logic, sending or permission behavior changes with this layout adjustment.

Verification: shared255; full native453; targeted API17/6 suites (including assigned/revoked/reassigned/Half boundaries, old-client grade echo, bulk-grade denial, owner privacy and public-listing preservation); actual real-API browser9 checks at320/390/1440; targeted native selection/history/grade-editor26 checks; API/Web/native typechecks; ESLint0errors (existing warnings retained). Actual Web thumbnails, selection, matching/history, duplicate acknowledgement, draft privacy and grade quick-edit persistence passed without sending a provider message. An initial API foreign-fixture401 and an initial browser assertion that did not expand the existing Additional property details section are retained; their complete rechecks pass.

The Android debug APK built successfully for isolated QA. Final actual native360dp and320dp/130%font screens show inline Match pills, authorized thumbnails, internal grade badges and visible format/Preview controls. Selected-only and background/resume preserve selection; display resize keeps the selected Preview bounded after the full-height review container adjustment. Historical Android System UI ANRs and failed display/hierarchy observations remain retained in output and are not relabelled as passes. This is debug emulator review, not signed-release or physical-phone acceptance.

Actual screenshots and structured proof: [review evidence](evidence/property-sharing-grades/verification.json). Final exact-source CI, signed Build142 upgrade/artifact checks, deployment and landing update are still required. Revised Web/native layouts including inline Match were explicitly approved in this chat on14December2026. Current production remains verified Build141. No next-release deployment is claimed.

Existing Super Admin administration is retained. The new Agent grant is excluded from defaults and does not promote the role, permit unrelated properties or override individual Half privacy. Agent can edit all ordinary fields of an assigned Full record through the existing editor. A separate unapproved private Inventory multi-property link remains S37; public consumer shortlists are not a substitute.
