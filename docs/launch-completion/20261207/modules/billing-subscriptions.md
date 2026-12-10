# Billing & Subscriptions — implementation and review

Updated10December2026. Status **deployed as v2.3.95 / Build136** at source `265e4878322411ce6eb4f6fed1a224f52c8ec18e`. User-approved Web/native UI, successful exact-pin CI, actual sandbox acceptance, signed artifact checks, fresh backup/restore, live migration preservation and public Web/API/APK identity verification are recorded.

Signed APK191339364bytes, SHA256 `b5c231acd8e3ba84c17b712fa1462279e40700c628a510c41b399a19f284b570`. Native62library/16KB checks and emulator135→136 identity preservation/cold launch passed. Fresh backup authenticated133tables and4702media files. Billing is ACTIVE and appears in public release history alongside earlier Deals and Invite releases. Actual desktop updates and390px mobile landing renders show Build136.

Release recovery observations were retained. Expo57 default clean caused extra compilation and the reuse helper now explicitly opts out. The local review worktree disappeared between sessions and was recovered from committed source plus server artifacts. Activation initially selected the Web shell PID and then rejected the approval timestamp offset format. The actual Node PID and UTC timestamp were corrected, followed by successful public identity/checksum and module-record verification.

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

- Corrected full real PostgreSQL/API regression with a two-connection pool: **126 suites / 1,165 tests passed; 7 conditional suites / 38 tests skipped**. Earlier failed exploratory runs remain historical failed evidence.
- Two-connection-pool focused verification: **141 tests passed**, plus14 policy tests including the final exact-boundary cases across settlement/credit/trials/grants/reminders/Stripe. Cold-cache concurrent retries no longer request another connection from inside the settlement transaction. Earlier CI at93a6287 failed that concurrency case; it is retained as failed evidence, not accepted. Final CI will run on the corrected source.
- The exploratory full two-connection run found a photo-gallery nested-connection timeout and an ephemeral HTTP test-listener parse error. Gallery reads now reuse the locked transaction for both Full and Half paths; the new billing test server has one lifetime listener. The focused real-PostgreSQL Billing/inventory/half-media rerun passed60checks with two connections, followed by the corrected full run above.
- Broker-first preservation rerun: **15 suites / 152 tests passed**, including Deals/Invoices, invitations/signup, KYC privacy, team, route roles and customer/firm boundaries. The obsolete expectation that public plan discovery returned403 was corrected; the same test now additionally verifies customer denial on private firm Billing routes.
- Billing settlement/credit: **32 real PostgreSQL tests** including concurrent replay, coupon/invoice locking, same-plan renewal, different-plan credit, actor/firm isolation, stale revision and duplicate adjustment protection.
- [Exact source-pin CI48261902880](https://github.com/gityash2024/BrokerIQ/actions/runs/48261902880) succeeded at265e4878322411ce6eb4f6fed1a224f52c8ec18e: API unit539; full API1165passed/38conditional skips; Broker-first127+25; native376; Web browser47passed/one conditional skip. Shared214, workspace typechecks, protection checks and API/Web production builds passed. Focused lint has zero errors; existing warnings remain.
- Trials/grants, quotas/inbound preservation, reminder policy/durable outbox, worker entitlements, Stripe signature/binding/settings, receipt delivery, account-switch checkout and PDF checks passed in isolated suites.
- Additive migration rehearsal on a restored baseline preserved original-column digests across **133 tables**. No application/provider started during this rehearsal; no global trial grants were activated.
- Actual Web actions: create/review/confirm manual grant, revoke it and observe valid Business fallback, cancellation review/back, monthly/yearly plans, payment history and credit keep-review/history. The 390px payment view uses compact cards with all four sort controls, statuses/credit and PDF actions; actual amount sorting and PDF download passed, and document/viewport widths both measured390px.
- Actual native Overview render captured for all 13 languages at 360dp. English/Hindi/Tamil and Urdu dark/large-font renders were visually inspected. Long Tamil usage labels were constrained to leave count space. This does not claim every module/action in all languages has been accepted.
- Hindi/Urdu actual PDF pages visually inspected; 13-script PDF generation checked. Native QA uses a separate package and real component/API; it is not the signed full-router APK or physical-device acceptance.
- User approved the actual Web/native Billing layout. Actual sandbox checks now passed: hosted declined card without payment/invoice/receipt confirmation; successful hosted test payment and signed webhook; preserved Business trial with paid Starter term starting at its exact expiry; actual expiry event without invoice/receipt/access changes; duplicate event replay without extra invoice/audit/receipt; current checkout retries reuse one payment/session; unsigned HTTP callback rejection; authenticated PDF and cross-firm denial. The real receipt was visually inspected and opened in the native Android share chooser, then cancelled without contacting a recipient.
- The real provider test found Stripe Endive no longer accepts the old checkout payment-method parameter. The supported allow-list parameter is now used and its42 contract/security tests pass. The old unshipped sandbox request key remains historical evidence: Stripe correctly refuses changed parameters under that old key; no blind replacement session/charge was created. No production Stripe attempts existed or were changed.

Private local evidence: `docs/evidence/billing-20261209/` and `output/playwright/`. No tokens, keys, provider payloads or private images are included in this public document.

## Remaining product acceptance

- Physical Android accounts/drafts, camera/pose and other hardware acceptance remain open.
- Master-plan100-session CRM performance and uninterrupted two-hour soak remain open.
- Analytics & Reports is the next module. Its previews require user review before its release.

Private encrypted backup, local sessions and runtime artifacts remain ignored. Production free mode and global trial activation retain their existing configuration.
