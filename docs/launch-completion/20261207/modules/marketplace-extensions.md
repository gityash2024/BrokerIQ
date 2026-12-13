# Marketplace Extensions — next module audit

Status: **source/contract audit started; no new module availability or deployment claimed**. This follows the Legacy AI Tools release cycle. The13December sharing feedback belongs to the current Legacy release per the user's latest instruction; do not queue or implement it a second time here.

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

The registry separates active `consumer` from coming-soon `marketplace`, `tenant_requirements`, `slot_booking`, `compare_shortlist` and other owning modules. Route overlap alone must not activate those modules or broaden public access. The32module contracts and89reference acceptance matrix remain intact.

Next: inventory every existing action/caller and role/plan policy, run relevant baselines against isolated data, identify narrowly scoped gaps, implement/test and capture actual responsive Web/native journeys. No external enquiry, client message, provider charge or production fixture is authorized merely by this audit.

## Confirmed additions alongside this module

The late13December [grade/picker/history/matching/assigned-Agent scope](../CLIENT-ADDONS-20261213-NEXT.md) is distinct from N01/N02 already released in141. Internal grade mapping/authority and picker improvements are being implemented after that pin; separate UI approval, regression, CI and signed release remain required. Existing public consumer shortlists share saved public Listings, not private selected Inventory: do not treat that service as completion of the requested Inventory multi-property client link. Its owner-contact/unit disclosure choice remains unresolved in S37. Existing lead PROPERTY_SHARED activity can support successful-send evidence but must be audited for recipient and media coverage before exposing history.
