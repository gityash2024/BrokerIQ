# Deals & Invoices completion review

State: IMPLEMENTED_LOCAL_REVIEW_CANDIDATE. The requested code and scoped automated/rendered acceptance are complete; final UI approval and release gates are open. This is not a deployed release or whole-product completion.

## Behavior and preservation

- Existing Deal lead/listing/agent linkage, percentage/fixed commission, share, received amounts, Open/Closed/Cancelled/reopen behavior and old whole-Paid invoice flow remain. New optional direct private Inventory linkage creates no duplicate Listing. Atomic close includes stage/activity/follow-up/listing/audit and a version-keyed durable close job; concurrent recovery creates one tenancy when rental operations are enabled.
- Additive receipt ledger separates PENDING reports from authorized verification. Partial receipts reduce outstanding and proportional pretax commission once; overpayment/replay, audited rejection/void/correction and old PAID baselines are covered. Old columns/commission values and immutable original image/PDF evidence remain intact.
- Private Deal document versions retain originals, history, replacement ancestry and historical property scopes. Half/expired/revoked access cannot expose prior title/notes, listing slug, document metadata or bytes by clearing/relinking a property. Sparse/legacy masked echoes do not erase originals.
- User-confirmed invoice Half rule: financial amounts/status, plain payment reports and existing legacy Paid remain. Contacts/name, raw descriptions/notes/references, evidence and new public-sharing actions require effective Full. API responses remove tokens/links and mask private free text; UI actions stay present but locked with a reason. Existing Admin/client payment links and their tokens remain valid, as explicitly selected by the user.
- Account/workspace-scoped encrypted local drafts support explicit restore/discard, stale revision review, immediate-back recovery and compare-and-swap protection. Recovery never queues a financial submission. Forms freeze the server revision; stale updates fail without overwriting collections or hidden notes.
- Outstanding is consistent across lists, client invoice, UPI/QR/PDF and reminders. Durable reminder attempts prevent retry after uncertain acceptance; only authorized audited review releases uncertainty. Unknown transport/post-provider persistence errors are uncertain. Explicit rejection is retryable. Provider acceptance does not certify delivery to a recipient.
- Web and native keep original permitted actions in compact groups. All13locale catalogs cover transaction text; raw names/IDs/URLs/references are protected from DOM translation. Urdu module content is RTL; global product-wide RTL acceptance is separate. Invoice-only licensed fonts preserve multiscript facts, correctly order Urdu numeric/Latin runs, label cancellation, omit cancelled QR and paginate maximum supported invoices.

## Current verified evidence

- API units:41suites351tests. Real Broker-first PostgreSQL/HTTP:4suites52tests, including dedicated property-invoice privacy. Existing full-platform Growth/follow-up:3suites44tests. Intentional audit500 exceptions are passing rollback cases.
- Native:63suites361tests. Shared:172tests. Web pure form checks and build/typecheck logs are indexed separately. API/Web production builds and workspace typechecks pass; existing Web dynamic manifest tracing warning remains a packaging consideration, not deployment acceptance.
- Financial load:100concurrent sessions,50Half/50Full,2,100requests, p95 about206ms, no leaks/errors/duplicate receipt writes. The initial200socket harness burst exceeded this Mac's128connection accept backlog; final100session runs keep per-session replay sequential. Same-receipt true races are tested separately. Production throttles/host settings were not changed.
- Three additive migrations preserve original-column/document digests. No invented historical proof/reviewer/ledger rows. Public client links remain valid through the confirmed Half transition.
- Actual Web desktop/390px,13locale render matrix, native320/360dp/130%font/Hindi/Urdu/dark captures, document upload/save/authenticated preview, Half reporting/locked controls and13locale PDF/three-page/cancelled renders are in local evidence.32Weblocale/state entries contain52list renders and six payment render checks. Twelve native matrix captures have route/render assertions and environment/source hashes; Half capture uses an actual Payments tap.

## Release boundaries

1. The exact reviewed source commit must exclude unapproved Property/Sharing layout work and re-pass candidate checks. Other work remains preserved locally.
2. User reviews the final Web/mobile screenshots and approves that revision before deployment. No deployment has happened; the public staging manifest is still Build132.
3. Signed production-identity APK/upgrade, private distribution, physical-phone acceptance, scoped provider delivery, actual pinned backup/restore/live smoke and accurate module activation/release history are separate applicable gates. Physical device and real-recipient provider delivery have not been claimed.
4. The independent full-product two-hour CRM soak is running with checkpointed raw metrics; it is not yet a pass and does not replace financial-module load evidence. The completed sample uses baseline CRM/Inventory/Lead routes, not every new financial endpoint.
5. Future finance exports/reports must reuse this property-aware financial projection; their unrelated coming-soon modules are not released by this work.

Original user references, private QA auth/session runners and image/PDF/UI dumps remain local handoff artifacts because origin is public. Sanitized verification metadata, source/tests and font licenses may be committed. No live business data, production setting, integration or neighboring service was changed.
