# Owners & leases — next module

Status: **Owners & Leases implementation and review evidence prepared after verified Build138 deployment**. Deployment remains gated on the final pinned release checks.

## Client follow-up UI requirements for the next release

The 12 December client recording shows the mobile Inbox property-sharing sheet on a 384×850 Android screen. The following release requirements are recorded against this module.

- Keep the share sheet at the available mobile height so the preview and send actions remain reachable.
- Keep the property picker list compact with a bounded scroll region. Selection controls must not expand into oversized rows.
- Keep Select all, Filters and Clear selection compact and on the same control line when space permits.
- Preserve selected properties while the user searches, filters or loads another page.
- Keep property highlights such as media, lift and tenant type readable inside each row.
- Keep the existing access checks, preview generation, draft flow and send flow unchanged.

The follow-up voice note was transcribed locally with low confidence. It was treated as reinforcement of this property-sharing issue and was not used to infer a separate business rule.

Existing surfaces to reuse and preserve:

- Web: `apps/web/src/app/broker/owners/page.tsx`.
- Native: `apps/mobile/app/owners.tsx`, including the existing Owners/Leases switch, search, owner actions and lease management.
- API: `apps/api/src/modules/owners/owners.controller.ts` and its existing service/module.
- Registry scope: `/broker/owners`, `/owners`; existing Owners, Leases, broker Tenancies and Rent-payments contracts.

Include the authorized Owner workspace/account surfaces and property-linked owner access in the scope map; source inventory is not render verification.

Start with a before/after action and permission inventory. Audit existing entities, delegated access, firm isolation, linked properties, reports/share links, lease dates and existing reminders before changing them. Reuse current entities and ledgers; preserve data, drafts, field semantics and established owner/property/tenant workflows.

Next: map API/Web/native behavior and gaps; implement the approved scope with compact responsive layouts; exercise actual list/detail/forms and all retained actions/states; run applicable regression/provider/device checks and CI; show actual Web/native screenshots for the user review; then prepare the next pinned signed release and update both platform availability/history only after verified activation.

The complete45-module/32-coming-soon/89-reference coverage matrix, physical account/draft verification and100-session two-hour soak remain open in the master ledger. Reading this source inventory does not verify a screen.
