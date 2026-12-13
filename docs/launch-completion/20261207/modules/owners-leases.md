# Owners & leases — retained Build139 release

Status: **released as v2.3.98 / Build139**, source `8373f259578f8f0ab0cf137f851704e13dda394c`, published `2026-12-12T22:59:27.347Z`. Public history and the original signed download remain verified after Team140. The source-inventory notes below are retained historical planning, not a new pending Owners deployment. The later compact Inbox sharing follow-up and clarified client tenant-type exclusion are implemented, user-approved and released in [Team140](team-agents.md).

## Client follow-up UI requirements for the next release

The 12 December client recording shows the mobile Inbox property-sharing sheet on a 384×850 Android screen. The following release requirements are recorded against this module.

- Keep the share sheet at the available mobile height so the preview and send actions remain reachable.
- Keep the property picker list compact with a bounded scroll region. Selection controls must not expand into oversized rows.
- Keep Select all, Filters and Clear selection compact and on the same control line when space permits.
- Preserve selected properties while the user searches, filters or loads another page.
- Keep property highlights such as media, lift and tenant type readable inside each row.
- Keep the existing access checks, preview generation, draft flow and send flow unchanged.

The user clarified the voice note on13December: compact the property-sharing panel and omit tenant type from client messages. Keep tenant type for authorized brokers/agents internally. This overrides the earlier client-message highlight request and is released in140.

Existing surfaces to reuse and preserve:

- Web: `apps/web/src/app/broker/owners/page.tsx`.
- Native: `apps/mobile/app/owners.tsx`, including the existing Owners/Leases switch, search, owner actions and lease management.
- API: `apps/api/src/modules/owners/owners.controller.ts` and its existing service/module.
- Registry scope: `/broker/owners`, `/owners`; existing Owners, Leases, broker Tenancies and Rent-payments contracts.

Include the authorized Owner workspace/account surfaces and property-linked owner access in the scope map; source inventory is not render verification.

Start with a before/after action and permission inventory. Audit existing entities, delegated access, firm isolation, linked properties, reports/share links, lease dates and existing reminders before changing them. Reuse current entities and ledgers; preserve data, drafts, field semantics and established owner/property/tenant workflows.

Next: map API/Web/native behavior and gaps; implement the approved scope with compact responsive layouts; exercise actual list/detail/forms and all retained actions/states; run applicable regression/provider/device checks and CI; show actual Web/native screenshots for the user review; then prepare the next pinned signed release and update both platform availability/history only after verified activation.

The complete45-module/32-coming-soon/89-reference coverage matrix, physical account/draft verification and100-session two-hour soak remain open in the master ledger. Reading this source inventory does not verify a screen.
