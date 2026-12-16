# Approved completion and launch execution

The user-approved plan in this chat on 7 December 2026 is authoritative. This directory records implementation and evidence; it does not replace or narrow that scope. Baseline: verified Build 132, commit `f2dc373f05a451474b6b899281f6b1daf280d6e4`. Worktree: `/Users/yashjangid/.codex/worktrees/launch-completion/BrokerIQ`, branch `codex/launch-completion-20261207`.

## Combined review and release for the remaining work

The 16 December user instruction supersedes the earlier module-by-module release sequence below for work after Build 147. Complete and verify the remaining master plan together. Present the Web and Android screenshots as one review set and deploy the combined release after explicit UI approval. [Working scope and review order](MASTER-PLAN-FINAL-REVIEW.md).

## Release status

**Build141/v2.3.100 is deployed to the existing connected Web/API and signed Android download.** Exact source `28de0c531575298ded06dd7d4a473e62153088c3`. Legacy AI Tools and the first two13December sharing fixes are released; public desktop/mobile landing and `/updates` retain all eight module entries. See [STATUS.md](STATUS.md) and [release verification](evidence/legacy-ai-tools/verification.json). Next: [Marketplace extensions](modules/marketplace-extensions.md) with [late13December client additions](CLIENT-ADDONS-20261213-NEXT.md). Whole-product, physical-device/provider and final cutover gates remain separate.

On8December the user explicitly authorized releasing all completed work now and testing it while remaining performance/device checks continue. The failed latency/soak checks remain pending; this exception does not create future module approval or whole-product acceptance. The specific unapproved Property/Sharing layouts stay in the launch checkout.

## Binding access contract

- Sector delegation is always Full, with no Half/Full selector or accepted API mode parameter. Default duration 12 hours; 1–168 hours / 1–7 days, server expiry.
- New Survey Pending entry snapshots only current Pending properties in the selected canonical sector and firm; exclude No Answer, Available and Rented. Existing sector entry points retain their original scope.
- Record IDs and revisions are reviewed; changes invalidate the preview. Future additions need a new reviewed grant. A later status change does not remove already delegated access.
- Sector recipients have independent, auditable grants. Full visibility does not imply editing, export, assignment or publication authority. Recipient-wise extend/revoke must preserve other grants and assignments.
- Individual property/non-sector sharing and access-request approval expose Half/Full. Half hides owner phone/WhatsApp and house/unit number across responses, notes/sources, addresses/navigation, media, notifications, PDFs, exports and onward shares. Hidden fields cannot be erased by sparse updates.
- Half media shows only explicitly Admin privacy-approved photos/videos. Review uses authenticated immutable encrypted previews and short-lived actor/property/revision/hash-bound tokens; changed-source bytes require fresh review. Unapproved originals never substitute for missing previews or revoked renditions.
- Active Sector Full outranks individual Half. Expiry/revoke restores only still-valid individual/underlying access; never revive expired grants. Old individual rows remain Full, authorized Admin visibility is unchanged.

## Work and review order

1. Access contracts, additive migrations, isolated DB regression tests; coverage ledger.
2. Web/native sharing and permission review; foundational Dashboard, Inventory, Lead Detail and Inbox previews for user review.
3. Role/workspace navigation, five native destinations, searchable Work hub, firm switches, responsive record/detail/form states, tours and notifications.
4. Complete all 32 coming-soon entries below with actual journeys, role/plan/entity/integration enforcement and per-module commits/pushes.
5. Thirteen-language coverage (including Urdu RTL), all 89 screenshot references, Connect and full Super Admin Web.
6. Provider/device acceptance, 100 concurrent sessions and two-hour soak, backup/restore and pinned release checks.
7. Verified staging Web/API and signed private BrokerIQ/Connect APKs; physical acceptance; exact production domains/cutover; Play requirements and submission.

Dependencies may run before later UI reviews, but dependent business decisions require explicit answers. Keep independently useful work moving. No iOS store, Stripe live charging or automatic bank payouts in this release.

## Coming-soon acceptance contracts

| Module | Required completion journey |
|---|---|
| Deals & Invoices | Lead/property-linked deal, agreed commission/share, versioned documents, lifecycle, invoice PDF, partial verified payments, outstanding, reminders, audited corrections and closure. |
| Invite Other Broker Firms | Admin invitations with attribution, expiry/caps, resend/revoke and joined status; separate independent workspace and network approval. |
| Billing & Subscriptions | Cumulative Free/Starter/Pro/Business, once-only 30-day Business trials, Stripe test checkout, replay-safe webhooks, manual/scheduled grants and expiry. |
| Analytics & Reports | Actual filtered funnel/source, assignments, responses, follow-ups, visits, inventory, deals, collections/outstanding and team totals with drill-down. |
| Owners & Leases | Owner/property/unit/tenant links, invitations, terms, lease activation/renewal/end, dashboards, utilities, maintenance, move-out and settlement; history retained. |
| Legacy AI Tools | Existing helpers use shared free-provider capability-aware AI with editable preview, approvals, preserved drafts and compatible callers. |
| Marketplace Extensions | Native/Web discovery, search/maps, owner submission/review/publication, enquiries, saved searches, requirements, shortlists and visits. |
| Campaigns | Real listings/segments, channel/language/content/audience preview, approval, schedule/pause/cancel, delivery/attribution, opt-out, deduplication and explicit paid budgets. |
| Co-Broking Network | Firm-isolated approved networks, masked marketplace, submissions, client options/shortlists, atomic dispatch/accept, proof/outcome, owner confirmation and audited payout ledger. |
| Social Publishing (Buffer Free / optional Metricool) | Firm-owned API-enabled scoped brands, media drafts/previews, approvals/calendar, publish/schedule/status/retry/cancel and duplicate prevention. |
| Other Future Workflows / Legacy | Every promised route/job/action mapped to an owning module; preserve supported actions and remove unexplained empty/dead entries. |
| Token Record | Payer/amount/mode/reference/proof, receiver verification, refunds/cancel records; unverified proof never confirms token or reservation. |
| Locality Reviews | Rated utilities/safety/parking/connectivity/maintenance, comments/edit/resubmit, abuse reports and moderation; only approved public aggregates. |
| Near My Office | Office hubs/location, budget/preferences, commute filters/maps, honest car/metro estimate basis and insufficient-location state. |
| Flatmates | Real room/profile preferences and explained matching, requests/accept/decline, pause/block/report; contact privacy before mutual acceptance. |
| Rent Agreement | Prefill parties/terms/clauses, editable/versioned PDF, review/signing evidence; never overwrite completed versions. |
| Move-in Services | Real public/private vendors; staff-managed request/quote/customer acceptance/slot/progress/complete/cancel/support; changed quotes reapproved; direct partner payment. |
| WhatsApp Search Bot | Public platform and firm-approved inventory scopes, pagination/shortlist/alerts/visits/handoff/STOP; no private/cross-firm leaks. |
| Photo Watermark & Enhance | Approved branding/contact placement/opacity, batch variants/crop/rotation/brightness/compression, originals preserved and no invented property features. |
| Digital Visiting Card | Approved public profile/areas/specialization/contact actions, QR/VCF/microsite, preview/update/deactivate; no private owner fields. |
| Comparison PDF | 2–5 real properties, photos/facts/order/branding, lead sharing history, audience-aware effective permissions and expiring/revocable access. |
| Reports Export | Authorized filtered CSV/PDF for CRM/finance/rental/tax summaries; locale, formula-safe CSV, correct totals and audited scope. |
| Owner Report Link | Own-property activity/publication/availability, opt-in weekly reports, auth/expiry/revoke, masked tenant contacts and owner isolation. |
| Rent Reminders & Receipts | Lease rent, actual utilities, dates/opening balance/partials/arrears/proof/reminders; Owner/Admin verifies before final receipt/balance. |
| Move-in/out Checklist | Items/photos/meters/keys/furniture/deposits/deductions, before/after comparison, both-party confirmations/disputes; changed versions invalidate confirmations. |
| Fair Rent Estimator | Actual complete comparable data, median/range/sample count and locality/zone/furnishing basis; honest insufficient-data state. |
| Video Visits | Scheduling/invites/provider-compatible join, reminders, reschedule/cancel/outcome and stale-link/job handling. |
| Agreement OTP-sign / Digital Signing | Identity/consent/version/hash/invitations, signed PDF/evidence; free-first or signer-paid provider; distinguish OTP/upload/verified signature/stamping. |
| Compare & Shared Shortlist | Interactive 2–4 comparison, saved read-only family/client shares, revoke, availability and effective field privacy. |
| Website Push | Browser consent/preferences, account-scoped subscriptions, relevant event/deep links, cleanup/deduplication and logout/switch isolation. |
| Invite Friends | Link/code, signup/visit/move-in attribution and non-cash badges; duplicate/self-referral controls. |
| New Projects & Sale CRM | Builder/project/tower/unit/prices/brochures/possession/RERA, enquiry/visit/reservation request, Admin atomic confirmation/hold expiry, payments and sale deal. |

## Other binding business rules

Keep the Coming soon tab while the master plan still has pending workflows. After all planned workflows have been completed and verified, remove the Coming soon tab and any empty roadmap labels from Web and Android. Keep Product features search and available links.

Latest client-sharing clarification, **13 December 2026**: allowed tenant types (Any, Bachelor, Family/Married and other tenant-suitability labels) remain information for the broker/agent workspace. Omit them from generated client property-sharing messages, including Inbox/WhatsApp drafts, previews, media captions and client gallery captions. Keep media, lift, price and other approved property facts. This supersedes the earlier request to include allowed tenants in client messages; it does not remove or overwrite the stored fields or internal broker/agent displays. The 12 December recording/voice-note request also requires a compact Inbox property-sharing panel with Preview/Send easy to reach; actual native render/action evidence is required.

Plans: Free ₹0; Starter ₹999 monthly / ₹9,990 annual; Pro ₹2,499 / ₹24,990; Business ₹5,999 / ₹59,990. Higher tiers cumulative; current quantitative defaults remain Admin-editable. Existing firms get one activation trial; new firms one signup trial. Active dated manual grants outrank delayed billing webhooks. Notify 7/3/1 days and on expiry. Downgrades preserve records/history. Historical Razorpay records remain. A purchase before Business trial expiry starts after the remaining trial; original trial claims do not renew. Overlapping manual grants use the newest start time; after expiry, other valid access applies. A late older different-plan payment becomes separately held credit for audited Super Admin review and adjustment; it does not overwrite the newer plan.

Public broker signup plus verification and Admin invitations are supported. Sub-brokers default to delegated team/assigned records; preserve explicit existing grants. Agent campaign/social drafts default to Admin approval unless specifically delegated brand/channel/budget authority. Project reservation requires Admin confirmation. Tenant proof stays pending until authorized verification.

AI is free-provider only, including repairing Groq exclusion under BROKER_FIRST; enforce actual provider quotas, capabilities, retries/cooldown and once-only plan credit accounting. Supported deterministic reads survive model outages. User-facing diagnostics say BrokerIQ AI; provider details stay in Admin. Social provider accounts are firm-owned. Per the 14 December user instruction, Buffer Free is the default integration option, with its channel/queue/API quotas enforced by the provider; Metricool remains optional and requires eligible API access. Never buy upgrades or automatically switch to a paid provider. Housing remains assisted unless official write API is available. Signing fallback is signer-paid directly, never platform prepaid credits. Missing integrations produce the structured setup error and destination.

Rental automation follows configured terms; utilities come from actual bills/meters. Proration/late fees require configured terms and review. Staff manage vendors without a separate vendor login. Move-out reviews notice/lock-in/waivers, inspection, dues, deductions and settlement; payments go directly to owner/partner.

Co-broking: firm/network isolation and privacy-safe global visit conflicts. Normal T−2h, Urgent T−45m, Emergency immediately, late-ready immediately. Assisted 120-second atomic first valid accept, initial plus two retries then Operations escalation. Full Auto ranks opted-in eligible approved/on-duty/no-conflict partners; 120-second acknowledgement timeout advances. Configurable workload/distance/response/tie-break/priority/caps/break policies; rescheduling invalidates stale offers. Live camera/liveness/GPS/client OTP/server-context proof; documented Admin exceptions on failure. Mandatory outcome, agreed commission snapshot before broadcast, owner confirmation/issues/documents/dispute holds, manual payout proof after clearance with two-hour target and 24-hour overdue escalation; sensitive views/exports/freeze/revoke audited.

Olive cleanup requires exact source/activity/revision/dependency manifest, verified backup/restore, quarantine and the user's reviewed deletion list. UNKNOWN or an approximate 900-record count is never sufficient. No deletion is authorized by the completion plan alone before that review.

## Verification and release gates

Shared build first; workspace typechecks, API/shared/mobile tests, Web build, Connect Gradle, PostgreSQL integration/race tests. All roles × workspaces × modules × plans × permissions, all states, account switches/drafts, links/back navigation and 13 locales. Actual small Android/tablet/browser renders, keyboard/sheets/themes/accessibility/44dp targets/font scaling/reduced motion. Controlled provider sends/posts use reviewed real content/audiences only. Physical Android upgrade, camera/scan, 300 MB resumable imports, media/GPS/offline/reconnect/push/Connect calling/sync.

One hundred CRM sessions and two-hour soak require measured latency/errors/backlogs/duplicates/resources. Any infrastructure cost needs a measured proposal before purchase. Preserve other products/services. Pinned release identities, encrypted off-host backup with actual scratch restore, additive migrations, disabled-worker candidate smoke and atomic activation/rollback. Signed APK in-place upgrade and public checksum match Web/API release identity. Open failures, missing reviews or absent device/provider evidence block deployment.

## Module-wise deployment cycle — नया निर्देश, 7 December 2026

पूरे बड़े plan के समाप्त होने की प्रतीक्षा में किसी तैयार module की release नहीं रोकी जाएगी। अब हर module के लिए यह क्रम लागू होगा:

1. **Complete:** उस module के Web/API तथा लागू native mobile/Connect workflows, permissions, languages और states पूरे करें। आवश्यक dependent changes उसी reviewable release में रखें; बाकी अधूरे modules सुरक्षित रूप से disabled/coming soon रहें।
2. **Test और verify:** module के automated checks, वास्तविक UI/actions, संबंधित पुराने flows के regressions और उसके लागू review, device/provider तथा performance checks पूरे करें। Test evidence और शेष सीमाएँ दर्ज हों; केवल source/build pass को deployed या device-verified न मानें।
3. **Commit, push और deploy:** verified commit को pin करें और उसी module का निर्धारित staging/production release क्रम पूरा करें। लागू backup/restore, additive migration, existing-data preservation और rollback gates सुरक्षित रहें। दूसरे अधूरे, अलग modules की completion इस module की deployment की शर्त नहीं होगी।
4. **Live smoke check:** deploy के बाद Web/API तथा लागू mobile flows, role/data scope और release identities फिर जाँचें। Regression होने पर rollback/fix और पुनः verification करें; उसके बाद ही आगे बढ़ें।
5. **Landing page और Web/mobile updates:** वास्तविक availability के अनुसार landing page के relevant feature/release notes तथा mobile download/update information अपडेट करें। Web और mobile availability अलग स्पष्ट हो; केवल verified released APK/build, version, download link और checksum दिखाएँ। जिस platform पर feature अभी उपलब्ध नहीं है, वहाँ उसे live न बताएं। Existing public content, logo और download flows सुरक्षित रहें; pending Play Store/native delivery को released न कहें।
6. **Progress और अगला module:** coverage/release ledger में module का tested commit, deployed target, verification evidence, उपलब्ध Web/mobile versions और release/update status दर्ज करें। ऊपर का cycle पूरा होने पर अगला module शुरू करें और यही क्रम दोहराएँ।

यह latest module-wise delivery instruction पहले के पूरे-product release gates को module-appropriate क्रम में लागू करता है। Whole project completion अभी भी सभी approved modules और final acceptance के बाद ही घोषित होगी। iOS store, Stripe live charging, automated bank payouts और reviewed Olive deletion की पुरानी सीमाएँ यथावत हैं।



Also make sure al things cmpleted and wokring for user panel also .

I need one more feature, like broker admin or every users can, like, select the property from inventory, like multiple properties, and they can select and share the property means it can create one link, and they can copy or a share pop-up will be there. So they can share those selected properties with the client with all the details. nd do this without affecting any functionality and flow .


## Whole-product visual replacement and explicit release approval — latest user instruction

The user rejected the prior UI. The binding scope and new Web/native direction are in [REDESIGN.md](REDESIGN.md), with both supplied references retained in references/. This covers all existing/new modules, all roles and public/customer/owner experiences, not just Sharing or a token recolor. Original89 references remain in scope.

**Per module: implement the new design and behavior → test and inspect actual Web/native screens/actions → user reviews final screenshots/results and explicitly approves that revision → deploy pinned release, verify live behavior and update landing/Web/mobile information → next module.** No deployment without that explicit approval; any rejected or changed UI returns to review.


## 8 December: confirmed invoice privacy and review artifacts

The user confirmed that linked-invoice Half access retains financial amounts/status and payment reporting. Client contacts/name, private item descriptions/notes/references, payment evidence, PDF access and public-sharing actions require effective Full property access, including historical property scopes. Existing authorized Admin/client payment links remain valid; their tokens are not rotated. Sparse or installed-client masked echoes must not erase original invoice fields.

Origin is a public repository. Original user reference screenshots, private QA auth/session runners, image/PDF review captures and UI dumps remain local handoff evidence and are excluded from public pushes. Sanitized verification metadata, source/tests and font licenses may be versioned. A local preview or passing build never becomes a public module-availability claim.

The first release candidate must exclude unrelated unapproved Property/Sharing layout work still in progress. Stage the completed module and its reviewed dependencies explicitly; preserve other local work. Verify the exact selected commit again before deployment. Final UI approval, signed Android upgrade/device acceptance and applicable backup/restore/provider/performance gates remain distinct from source completion.

## हर module release के बाद server cleanup

Dependency audit और exact manifest के बाद केवल unused generated build outputs/caches हटाएँ। Current और rollback runtime, signed APK/download paths, source/configuration, databases/uploads तथा unique encrypted backup chains सुरक्षित रखें। Process cwd/executable/open files, symlinks, container mounts और service configuration जाँचें। सफाई के बाद disk capacity, artifact checksum, public Web/API और neighboring services फिर verify करें; परिणाम release ledger में दर्ज करें। केवल पुराना होने से कोई folder unused नहीं माना जाएगा।


## 11 December — queued client Inventory/media and completeness add-ons

Analytics & Reports Build137 and its final public Web/mobile landing/history checks are complete; next complete the client-reported compact media/lift/tenant highlights, Inbox picker/client-share consistency, effective Agent media access and valid partial-save completeness confirmation before the next module/release. The binding additive requirements and acceptance checklist are in [CLIENT-ADDONS-20261211.md](CLIENT-ADDONS-20261211.md). Existing fields, flows, privacy grants, imports and authoritative publication/payment validation remain preserved. This entry records requested work; it does not claim implementation, verification or deployment.

The same queued [client add-on tracker](CLIENT-ADDONS-20261211.md#d-rich-mobile-push-previews-and-property-access-notification-sound--next-release-add-on) also includes permission-aware rich mobile push image previews with existing deep links/preferences preserved, plus a distinct property-access request/grant sound. The user supplied `mixkit-software-interface-remove-2576.wav` instead of all generated previews. Selection is `USER_PROVIDED_SOUND_SELECTED`; its unchanged original is retained privately, with private build-input handling, applicable asset terms and later device verification retained in the tracker. Sound activation remains queued for the next reviewed client-add-on release; no further sound choice is pending. It is not part of the completed Analytics Build137 release.

Additional next-release Property UI scope is recorded in the same tracker: compact responsive property-access/sector/media-review/owner/navigation actions, polished fact-preserving listing cards, unclipped price/header layout, and existing Top/Middle/Bottom controls that reveal during scrolling and hide after approximately1.5seconds idle without interrupting interaction/accessibility focus. Both Created/Possession dates remain in the app and stay out of client-share text. These additions are not part of Build137.
