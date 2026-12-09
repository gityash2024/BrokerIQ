# Billing & Subscriptions — implementation and review

Updated 9 December 2026. Status: **local verification / predeployment review**. Billing is not deployed or advertised as released. Live remains the approved Build135 release. The candidate Android source is v2.3.95 / Build136; a source version is not a signed-artifact verification.

## Approved decisions

- Free / Starter / Pro / Business are cumulative. Approved prices remain ₹0, ₹999/₹9,990, ₹2,499/₹24,990 and ₹5,999/₹59,990. Existing quantitative defaults remain editable.
- Overlapping manual grants: newest start time wins, then creation time and stable ID. Revocation/expiry restores another currently valid grant or underlying subscription; no expired grant revives.
- A late older, different-plan purchase is a separately held credit. It never replaces the newer purchased plan. Super Admin reviews it with a reason. Recording a completed, referenced adjustment reduces the balance transactionally; this operation does not initiate a charge/refund or change a plan. The original paid payment, capture, invoice and append-only review/audit history remain.
- Test Stripe only; no Stripe live charges, automatic bank payouts or automatic trial activation at migration/deployment.
- Purchases before Business trial expiry preserve the remaining trial and start the paid calendar term at its exact end. Original trial claims cannot renew. A second different-plan capture while a paid term is already scheduled is held for audited credit review; the already purchased term remains intact.
- Preserve free-mode behavior until a separately reviewed activation. Existing firm trials require the exact count/hash/cutoff review. New eligible signup trials are claimed once.

## Delivered code paths

1. Additive PlanGrant, OrganizationTrial, BillingActivation and Payment provider/idempotency fields. Historical Razorpay payments retain their provider and evidence. Migration backfills known old trial claims only.
2. Server-authoritative effective access, grants, one-time trial claims, module entitlements and new-activity quotas. Read/history, existing authoritative financial actions and lossless inbound lead ingestion remain available.
3. Stripe TEST session creation, encrypted settings, read-only connection test, raw signed webhooks, payment/session/org/amount/currency binding and common transactional settlement. Browser redirects cannot confirm payment.
4. Legacy Razorpay routes retained with captured-provider verification, actor/firm permissions, account-switch fences and replay-safe common settlement. Timeouts cannot create blind duplicate orders.
5. Coupon reservation/redeem locks, invoice sequence lock, calendar-clamped same-plan renewal, stale different-plan credit and durable receipt/notification outbox.
6. One-time 30-day Business activation and signup trials; grant precedence and paid-plan fallback. Late webhooks never overwrite manual grants.
7. Durable, deduplicated 7/3/1-day and expiry reminders with stale-period/current-membership checks, 13-language copy and conservative handling of ambiguous sends.
8. Localized paid receipts/PDFs and exact financial precision. Stripe test receipts explicitly state that no real charge/tax invoice exists. Existing Admin-customized legacy receipt templates remain supported.
9. Compact native/Web Overview, Plans and Payments; usage, source/expiry, grant history, yearly/monthly pricing, coupons, renewal/cancellation and authorized PDF actions. Large-font/long-language tabs scroll horizontally rather than breaking words.
10. Super Admin firm picker, grant preview/confirmation/revoke, trial activation preview and held-credit review history. Stripe TEST history is labelled and excluded from collected revenue.
11. Role-appropriate Work/Tools plan hints, real deduplicated Admin access requests and native/Web Billing discovery; existing records/navigation remain accessible.

## Current evidence

All fixtures and credential/operator/browser/device evidence are private and ignored because origin is public. No customer database was seeded, restored or altered for tests.

- Real PostgreSQL/API full regression before the final trial/concurrency refinement: **126 suites / 1,158 tests passed; 7 conditional suites / 38 tests skipped**. Earlier complete run also passed; a historical connector socket interruption is retained in earlier logs, not relabelled green.
- Two-connection-pool focused verification: **141 tests passed**, plus14 policy tests including the final exact-boundary cases across settlement/credit/trials/grants/reminders/Stripe. Cold-cache concurrent retries no longer request another connection from inside the settlement transaction. Earlier CI at93a6287 failed that concurrency case; it is retained as failed evidence, not accepted. Final CI will run on the corrected source.
- The exploratory full two-connection run found a photo-gallery nested-connection timeout and an ephemeral HTTP test-listener parse error. Gallery reads now reuse the locked transaction for both Full and Half paths; the new billing test server has one lifetime listener. The focused real-PostgreSQL Billing/inventory/half-media rerun passed60checks with two connections. The failed exploratory run is retained; the corrected full run is pending.
- Billing settlement/credit: **32 real PostgreSQL tests** including concurrent replay, coupon/invoice locking, same-plan renewal, different-plan credit, actor/firm isolation, stale revision and duplicate adjustment protection.
- Native **65 suites / 376 tests**, shared **214 tests**, workspace typechecks and Web production build passed. Focused lint has zero errors; existing warnings remain.
- Trials/grants, quotas/inbound preservation, reminder policy/durable outbox, worker entitlements, Stripe signature/binding/settings, receipt delivery, account-switch checkout and PDF checks passed in isolated suites.
- Additive migration rehearsal on a restored baseline preserved original-column digests across **133 tables**. No application/provider started during this rehearsal; no global trial grants were activated.
- Actual Web actions: create/review/confirm manual grant, revoke it and observe valid Business fallback, cancellation review/back, monthly/yearly plans, payment history and credit keep-review/history. The 390px payment view uses compact cards with all four sort controls, statuses/credit and PDF actions; actual amount sorting and PDF download passed, and document/viewport widths both measured390px.
- Actual native Overview render captured for all 13 languages at 360dp. English/Hindi/Tamil and Urdu dark/large-font renders were visually inspected. Long Tamil usage labels were constrained to leave count space. This does not claim every module/action in all languages has been accepted.
- Hindi/Urdu actual PDF pages visually inspected; 13-script PDF generation checked. Native QA uses a separate package and real component/API; it is not the signed full-router APK or physical-device acceptance.

Private local evidence: `docs/evidence/billing-20261209/` and `output/playwright/`. No tokens, keys, provider payloads or private images are included in this public document.

## Release gates still open

- Real Stripe sandbox credential setup, controlled provider checkout, signed webhook/replay and cancelled/failed payment verification. User confirmed an account is available; setup troubleshooting is ongoing. Local unit tests are not provider acceptance.
- Final actual Web/native screenshots and user UI approval. Authenticated Web PDF download and native Android PDF share chooser were exercised; test-document disclaimer was verified. The chooser was cancelled without contacting any recipient. Physical-device acceptance remains separate.
- Exact source-pin CI, signed Build136, certificate/alignment/full-router verification and upgrade evidence. Earlier bounded source compilation exceeded the1.5GB Node heap; the next isolated build will use a measured2.25GB limit without modifying running services. No signed candidate is claimed from the source version alone.
- Production backup/restore rehearsal at final pin, approved activation/migration, Web/API/APK identity checks, landing/download/release-history updates and bounded safe cleanup after deployment.
- Physical Android acceptance and master-plan 100-session/two-hour soak remain separately open; neither is claimed complete by local tests.

Deploy only after required verification and user approval. Retain current and rollback releases, data/media/configuration and dependency-linked folders. Never package a local workspace containing private preview credentials; prepare candidate builds from the exact committed source checkout.
