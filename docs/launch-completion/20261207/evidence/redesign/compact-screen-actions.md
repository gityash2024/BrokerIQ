# Compact Inventory, Leads and KYC: preservation and verification

Design-only correction requested8December2026. Existing API contracts, eligibility, queries, filters, drafts, confirmations and route destinations remain. These screens are local and not user-approved/deployed.

| Screen | Same actions retained in compact presentation |
|---|---|
| Inventory | Available Inventory→Browse, All Inventory→All, PDF Inventory→PDF, Publication Review→Review, Publish Listing→Publish. Full accessible labels and previous guards retained; All still opens inventory-ledger. Available/Rented/Survey remain separate status choices with the same setShelf callbacks/path reset. Search/filter draft/apply/reset, folder tools, show-nonempty toggle, Survey Pending/No Answer and sector delegation remain. |
| Leads | Search and debounce unchanged. Add lead retains create permission and add-lead destination; Filters retains draft copy and opening callback. Requirements, Pipeline, Follow-ups and Visits retain the same routes. All filter fields/reset/apply and active-filter chips remain. Lead list, call/message/swipe behavior untouched. |
| KYC | Team and Firm states remain; My KYC uses the same onOpenMine or agent-kyc route. Team counts/status filters remain. Full name/email/phone and complete status are contained in the card. Remind→Send reminder; Auto→Automatic reminder; Documents→Request documents; History→Review and reminder history. Existing inline panels, recipient/channel selection, preview/confirm, schedule confirmation and history remain. Approval/rejection/media and personal/delegated permissions remain. |
| Shared chrome | Product tour remains in More on compact screens. AI assistant remains available from the header or More, using the same enabled checks and event; it no longer covers these records. |

Source checks are separate from action tests and actual emulator captures. No reminder, external message, approval, publish or account data change was performed for visual captures.

Final combined native regression:54suites292tests passed; native typecheck and shared155tests passed. This does not establish physical-phone, external-provider or deployment acceptance. Current rendered matrix is recorded separately.

Large-font follow-up: native KYC status receives the full identity-column width above 110% system font scale so translated status can wrap without shrinking the text height. Standard-font badges remain compact. Final rendered recapture is tracked in compact-review-index.json.

Remaining broader UI acceptance: at 320dp and 130% Hindi font scale, the existing six-destination bottom navigation still wraps long labels, and some KYC reminder explanatory copy remains English. These are recorded for the shared-navigation/localization pass; this preview does not mark all-language or whole-product UI completion.
