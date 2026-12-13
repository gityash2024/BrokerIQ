# Marketplace Extensions — next module audit

Status: **implementation in progress on a separate branch; not deployed or approved for release**. Legacy AI Tools141 and the approved grades/sharing/assigned-Agent additions142 are released. Their existing functions remain the baseline; do not implement them again here.

## Master-plan contract

Complete existing Web/native discovery, search/maps, owner submission/review/publication, enquiries, saved searches, requirements, shortlists and visits. Preserve consumer, Property Owner, Broker Admin, Sub-Broker Admin and Agent boundaries; retain separate private Inventory and reviewed public listings. Each implementation needs actual Web/native screenshots for user approval before its own deployment.

## Existing surfaces and first audit targets

| Flow | Current sources | Evidence to establish |
| --- | --- | --- |
| Discovery/search/property | Web `/user/search`, `/user/property/[slug]`; native `(user)/search`, `property/[slug]` | Search/filter pagination, map/list parity, archived/unapproved/private record exclusion, existing canonical links |
| Save/search/enquiries | Web `/user/account/saved`, `/user/account/searches`, `/user/account/enquiries`; native `(user)/saved`, `enquiries` | Own-user isolation, dedupe, stale/removed properties, authenticated versus guest behavior |
| Submission/review | Web `/user/post-property` and compatible old post-property route; native `post-property`, `owner-property-edit` | Existing Draft/review/publish transitions, owner scope, broker hierarchy and media; no automatic publication or duplicate private Inventory |
| Requirements/visits | Native `customer-requirements`, `customer-requirements/new`, `my-visits`; existing API enquiries/requirements/trust flows | Existing confirmation, explicit sharing, assignments, notifications and cancellation/time handling |
| Shared client shortlists | Existing `/shortlist/[token]` and the retained master-plan request for multiple selected Inventory properties in one client link | Audit current support first; authorized snapshot/update, copy/share preview, expiry/revoke/Half privacy and token scope without replacing existing single-property links |

The recorded runtime and registry have active `consumer`, `tenant_requirements` and `slot_booking`, with coming-soon `marketplace` and `compare_shortlist` among separate owning modules. Route overlap alone must not activate those modules or broaden public access. The32module contracts and89reference acceptance matrix remain intact.

Next: inventory every existing action/caller and role/plan policy, run relevant baselines against isolated data, identify narrowly scoped gaps, implement/test and capture actual responsive Web/native journeys. No external enquiry, client message, provider charge or production fixture is authorized merely by this audit.

## Confirmed reusable selected-Inventory client link —14December

This is a new, independent link, not a replacement for existing single-property photo/video/Half galleries or consumer saved-home shortlists.

- Hide owner contact, exact house/unit and precise address/location. Grade and tenant eligibility remain internal. Expose only approved property facts and permission-checked media.
- Always show latest permitted details; deleted, withdrawn and access-revoked properties disappear.
- Default validity7days, editable when sharing; allow the sender to revoke early.
- Only privacy-reviewed photo/video renditions may cross this public boundary. Require Admin review for other media; never infer that a Full Agent grant permits public disclosure of originals.
- Explicit copy/share popup, no automatic message or client enquiry. Recheck creator, firm, current permission, grant expiry and approved rendition revision on reads and media requests. Token/metadata payloads must not leak hidden fields.

These choices were explicitly confirmed in this chat. Implementation, actual Web/native review and its release cycle remain pending.

## Existing-flow baseline and first integrity fixes

A new local isolated PostgreSQL database applied the existing migration set and real master data only. The four existing tenant-tools, growth, publication hierarchy and visit suites passed55tests. No production fixture suite or provider send was used.

Three additional scenarios failed against the existing source: six retries of Save produced count6 for one saved relation; stale ACTIVE public rows could bypass a withdrawn private origin in saved/compare/shortlist/matches; unpublished/deleted homes could be saved. These failures are retained as evidence.

The next-module source now uses the same live-public eligibility predicate across those projections and recent views, keeps underlying saved history, rejects new saves for ineligible records, locks one listing while updating the saved relation/count atomically, and rejects public shortlist reads when its owner is deleted/disabled. Concurrent shortlist creation uses the existing unique-user upsert, preserving the existing token. Existing access/review/publication/module policies remain intact; no schema change or production backfill was made for these fixes.

Regression exercises concurrent save/remove, token reuse, withdrawn exclusion, restoration of retained saved history, foreign-user requirement denials and deleted owner/token boundaries. API typecheck and formatting pass; ESLint has0errors with existing warnings retained. These changes remain next-module work and are not included in the live142pin.

Continue existing Web/native discovery/maps, post-property/review, enquiries/saved searches/requirements/visits journeys, implement the new confirmed client link, then capture actual screenshots and obtain approval. Full45-module/32-contract/89-reference acceptance remains open.
