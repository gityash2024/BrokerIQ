# Marketplace Extensions — next module audit

Status: **deployed as v2.3.102 / Build143 after explicit UI approval and final exact-pin CI/signed/regression checks**. Legacy AI Tools141 and the approved grades/sharing/assigned-Agent additions142 are released. Their existing functions remain the baseline; do not implement them again here.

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

These choices were explicitly confirmed in this chat. The implementation and actual Web/native captures below follow them; explicit UI approval and the final release cycle remain pending.

## Existing-flow baseline and first integrity fixes

A new local isolated PostgreSQL database applied the existing migration set and real master data only. The four existing tenant-tools, growth, publication hierarchy and visit suites passed55tests. No production fixture suite or provider send was used.

Three additional scenarios failed against the existing source: six retries of Save produced count6 for one saved relation; stale ACTIVE public rows could bypass a withdrawn private origin in saved/compare/shortlist/matches; unpublished/deleted homes could be saved. These failures are retained as evidence.

The next-module source now uses the same live-public eligibility predicate across those projections and recent views, keeps underlying saved history, rejects new saves for ineligible records, locks one listing while updating the saved relation/count atomically, and rejects public shortlist reads when its owner is deleted/disabled. Concurrent shortlist creation serializes the existing unique-user upsert with a per-user transaction advisory lock, preserving the existing token. The earlier upsert-only attempt raced on Linux CI and is retained as failed evidence. Existing access/review/publication/module policies remain intact; no schema change or production backfill was made for these fixes.

Regression exercises concurrent save/remove, token reuse, withdrawn exclusion, restoration of retained saved history, foreign-user requirement denials and deleted owner/token boundaries. API typecheck and formatting pass; ESLint has0errors with existing warnings retained. These changes remain next-module work and are not included in the live142pin.

Continue existing Web/native discovery/maps, post-property/review, enquiries/saved searches/requirements/visits journeys, implement the new confirmed client link, then capture actual screenshots and obtain approval. Full45-module/32-contract/89-reference acceptance remains open.

## Selected-Inventory client link implemented and locally verified

Private Web `/broker/inventory/client-links` and native `/inventory-client-links` retain the existing compact Inventory picker and selected properties. Inventory tools and the Inbox picker provide entry points. Explicit preview refreshes each property revision; Create is retry-idempotent. No message is sent automatically. Four media modes, default7days (editable1–30), up to20properties, copy/share/open and audited early revoke are available. Native uses the OS share action only after an explicit tap. Existing Inbox drafts, formats and single-property links stay intact.

Public `/client-properties/[token]` renders an allowlisted safe caption/facts and only current frozen privacy-reviewed media. Owner/contact/exact address/unit/free text, grades, tenant suitability and dates remain internal. Current creator/firm/module/assignment/delegated/grant scope is rechecked on reads and media, including changes during media reads. Prices/details remain current; unavailable properties disappear. Public responses/media prohibit storage/referrers/indexing, and an open page refreshes on focus/visibility and every30seconds. Production Next response headers remain a final release verification item.

The schema adds only two tables and their indexes/foreign keys. No existing production table, policy or record is changed in this review stage. Existing `marketplace`/`compare_shortlist` coming-soon policies remain unchanged; new private Inventory links use the owning Inventory view policy.

Local checks passed: shared256; native456/80suites; six owning API suites65; separate Broker-first permission suites40; focused Gmail/media/eligibility/link suites24; final media-race recheck6; new client-link browser tests3 at320/390/1440; retained sharing/grade/assigned-Agent browser checks5; all three typechecks; formatting and0ESLint errors (existing warnings retained). Full local suite intermittently failed Gmail authorization4checks despite1321passes/43conditional skips; the focused recheck passed. Do not describe that local full run as passed. Final exact-source CI is required.

Actual isolated Web review covers select/review/create/copy/public approved-image loading/manage at1440/390, plus12existing customer route renders at those widths. Actual native review covers selection, two-property preview/create, explicit copy action, options, manage and confirmed revoke at360dp, with320dp/font1.3 bounded checks. It uses the existing QA debug APK with current Metro source, not a newly signed release or a physical phone. Device font/resolution were restored. Test-only labelled media is confined to isolated storage.

[Verification and screenshots](../evidence/marketplace-extensions/verification.json). UI approval, complete final-pin CI, signed release/upgrade, migration recovery, backup/server checks and the landing/download update are pending; live Build142 is unchanged. This scoped module does not close the full45-module/32-contract/89-reference acceptance ledger.

14December: user approved these actual Web/native layouts and authorized final CI, signed143release, deployment and landing/history update. Build143/v2.3.102 is reserved for this module; live142 remains unchanged until every release gate passes.


## Final release —14December2026

Build143, pin `8787f811f3abc182d0721699cd7e91d2b760183a`, is active. Final CI49175625240 passed, signed upgrade/certificate/sound/alignment passed, all136 original table digests survived the additive two-table migration, public Web/API/APK identities and full checksum passed, and1440/390landing/history renders passed. All nine older entries and134–142downloads are retained. Runtime minimum/auth/module policies and neighboring processes/boot entries remain unchanged. Earlier pending paragraphs document the review stage, not current deployment status. [Final evidence](../evidence/marketplace-extensions/verification.json).

The first15-minute health/process observation passed20samples. Physical-phone, real provider delivery and full45-module acceptance remain open. Next module is Campaigns; new module UI will be staged for approval while independent implementation continues under the user's overnight instruction.
