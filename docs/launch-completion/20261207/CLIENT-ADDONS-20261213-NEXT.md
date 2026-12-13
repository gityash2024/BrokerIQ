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

The internal grade compatibility contract, constrained validation, alias filters, account-scoped Web/native grade editors, internal badges, selected-only picker and grade filter are being implemented after the pinned Build141 source. Shared248 and targeted PostgreSQL5 tests pass; native444 baseline passes after isolated-component fixture updates. These results are not the Build141 CI or proof of the remaining picker/history/matching/availability work. UI review, full next-pin CI and signed release are still required.

Existing Super Admin administration is retained. The new assigned-Agent grant is explicitly opt-in and excluded from default grants; it does not promote the role, permit other properties, grant Delete/Publish/assignment/grade management, or silently override existing Half media/privacy restrictions. Availability still uses the existing authoritative review/completeness rules. Additional media-route, old-client, owner/public grade privacy and full UI/acceptance checks remain in progress.
