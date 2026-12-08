# Native property action-preservation audit

Reviewed8December2026, current working tree against HEAD9b7bdda. Read-only source/handler comparison of `app/inventory/[id].tsx`, `components/inventory-detail-access.tsx`, `sector-delegation.tsx`, `inventory-half-media.tsx`, `launch/property-media.tsx` and new `property-action-card.tsx`. No business data, permissions, route contracts or mutations were changed by this audit. This is source/test evidence, not an assertion that every action was clicked on a physical device.

## Finding and correction status

**P2 — Compact Half-media success feedback became unreachable. FIXED_TEST_PASSED.** In `inventory-half-media.tsx:92`, success closes the Sheet and sets `saved=true`/`savedCount`. The property detail now always uses `compactTrigger` for this action (`inventory/[id].tsx:466`). That mode hides the original external live status caption at line133 and moves it inside the Sheet at178. Consequently the existing success message is in a closed Sheet. Reopening calls `begin` at114, which clears `saved` before opening. Approve/revoke requests still work, and refreshed approved counts can be seen after reopening, but the prior visible/live-announced successful-save confirmation is lost. Root corrected the condition to `!compactTrigger || saved`, retaining the successful-save count in an external live caption even while the Sheet is closed. Source correction verified; the compact-success regression test passed in the15-case Half-media suite.

## Prior action → current location/handler

| Prior visible action or information | Current location and preserved behavior |
|---|---|
| Property title and sector in app bar | App bar now says Property details; actual `inventoryTitle(item)` and recorded address/sector appear in the summary. This changes hierarchy, not the underlying facts. |
| Assignee quick-change | `PropertyActionCard` at detail439; same `canAssign` gate, same `setReassignOpen(true)`, same team/clear-assignment sheet and `handleAssign` revision-bound PATCH. Disabled nonassigners remain disabled. |
| Matching leads | Adjacent action at450 opens the same Matching Buyer Leads sheet; Open Leads Manager and Prepare property in CRM Inbox retain their existing routed destinations. |
| Property access request | Same locked-Agent request action and pending-request disabled state; same `/access/request` mutation and invalidation. |
| Individual Half/Full selection, duration, edit authority, agent selection | Same state, integer/cap guards, recipient list, role/module gates and mutations in `InventoryDetailAccess`; semantic cards replace the review prose. |
| Review/Back/Confirm property access | Back and Confirm moved from the content into Sheet footer, retaining `setReviewing(false)` / `grant.mutate(undefined)` and loading/validity guards. Fresh Half capability check and captured account context remain in mutation. |
| Pending access approval/decline | Same pending rows and approval-review step; same expectedUpdatedAt/version, duration, edit mode and approve/reject actions. No autoapproval was introduced. |
| Existing grants/mode/editability/expiry and revoke | Row presentation split across readable text groups; same field values and revoke mutation. |
| Sector delegation | New semantic trigger calls the same hook/open state. Full-only scope, hours/days, preview/review/confirm, recipient selection, active grant count, extend/revoke and fixed server-expiry text remain. |
| Half-media review | Trigger moved into Property access action group. Original Admin/SuperAdmin and delegated-module checks are unchanged/equivalent. Preview, select, explicit privacy attestation, replace approved set, revoke-all, cancel, stale409 refresh and pending-save dismissal guard remain. Success feedback regression noted above. |
| Owner management | Same panel/component and `detailAccessMode !== HALF` guard remain below the access actions. |
| Verify availability | Same Unknown banner, edit gate and `/inventory-edit` route with `makeAvailable:1`. |
| Navigation | Same navigation Sheet, exact/address route and sector-map actions, same permission-aware item projection. |
| Per-contact phone/WhatsApp and footer phone/WhatsApp | Same `tel:` and `wa.me` handlers, recorded contact-derived visibility. Contact fields/notes remain. |
| Add property photo | Moved into Media & sharing as Add photo, retaining explicit accessibility label, original availability/50-photo/edit/busy guards and same `addPropertyPhoto` upload+PATCH. Additional no-photo-header shortcut calls that same guarded function. |
| Extract photos from video | Moved into compact Media & sharing tools as Photos from video; accessibility label remains Extract photos from video. Same picker/upload/poll/frame selection/save/complete callbacks. |
| Review unfinished extractions | Compact label Unfinished retains full accessibility label and same `reviewUnfinished` API read, review/recover/discard paths. |
| Extracted frame keep/remove, Add selected photos, Discard | Same selection mutations, limits, disabled/pending/saved-state checks and finish/recovery handlers. |
| Property cover/gallery/photo/video preview | Existing cover and photo preview Pressables, agent-cover set/remove controls, Watch Property Video, shared `PropertyMediaPreview` and expiry/account media-scope clearing remain. New header preview image is additive; original preview destinations were not replaced by it. |
| Share externally | Moved into Media & sharing, retaining same media-present decision, external share Sheet and details-only fallback. Existing photo-file share, details+gallery link and details-only actions remain in that Sheet. |
| CRM Share footer | Same `setShareWithLead(true)` and `InventoryLeadShare` with inventoryId/message/photo/video; separate from external share. |
| Edit footer | Same canEdit disabled state and `/inventory-edit?id=...` destination. |
| More / Move / archive record actions | Same More Sheet, Half restriction on Move, move parameter route and `NativeInventoryRecordActions` handlers; archive destination remains `goBack('/(broker)/inventory')`. |
| Publication status, review/public-preview/publish | Status and required-review role remain. Trigger now ghost/icon styling but same `inventory:publish` gate and `/publish-rental?id=...` route. |
| Facts, amenities, notes, audit and original source | Data still comes from the same fact groups and item fields; facts now label/value rows. Source image token, raw text, revision/time and Open source review route remain. |
| Generic media editor camera/upload/remove/preview | `compact` defaults false. `NativePropertyMedia` non-extraction paths still contain take/upload photo, upload videos, photo/video previews and remove callbacks. Detail's extraction-only use was already extraction-only in HEAD. |
| PropertyActionCard | New wrapper delegates the supplied onPress once, retains disabled state/accessibility label and renders supplied title/description; no business mutation lives in this primitive. |

## Evidence limits and verification

- Handler wiring and conditional availability were compared against HEAD, not inferred from screenshots.
- Focused component tests cover explicit grant/approval review, unsupported Half writes, recipient caps, sector preview/duration/role/account changes, privacy media review/conflicts/pending-save guards, editor media preview/frame extraction and compact unfinished recovery, plus action-card callback/translation semantics.
- This audit did not execute new uploads, approvals/revokes, calls, WhatsApp, publishing or external shares against real accounts. Device/provider acceptance remains separate.
- Focused current component run passed5 suites/35 tests (`/tmp/brokeriq-native-preservation-focused.log`). This run predates the new compact-success regression requested from root and is not evidence for that specific case.
- No removal of the mapped business actions was found. The compact success-feedback source correction is present; its new focused regression passed.
