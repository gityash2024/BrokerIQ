# Owners & leases — next module

Status: **initial source inventory started after verified Build138 deployment**. No new Owners release, render/action acceptance or physical-device acceptance is claimed.

Existing surfaces to reuse and preserve:

- Web: `apps/web/src/app/broker/owners/page.tsx`.
- Native: `apps/mobile/app/owners.tsx`, including the existing Owners/Leases switch, search, owner actions and lease management.
- API: `apps/api/src/modules/owners/owners.controller.ts` and its existing service/module.
- Registry scope: `/broker/owners`, `/owners`; existing Owners, Leases, broker Tenancies and Rent-payments contracts.

Include the authorized Owner workspace/account surfaces and property-linked owner access in the scope map; source inventory is not render verification.

Start with a before/after action and permission inventory. Audit existing entities, delegated access, firm isolation, linked properties, reports/share links, lease dates and existing reminders before changing them. Reuse current entities and ledgers; preserve data, drafts, field semantics and established owner/property/tenant workflows.

Next: map API/Web/native behavior and gaps; implement the approved scope with compact responsive layouts; exercise actual list/detail/forms and all retained actions/states; run applicable regression/provider/device checks and CI; show actual Web/native screenshots for the user review; then prepare the next pinned signed release and update both platform availability/history only after verified activation.

The complete45-module/32-coming-soon/89-reference coverage matrix, physical account/draft verification and100-session two-hour soak remain open in the master ledger. Reading this source inventory does not verify a screen.
