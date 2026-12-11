# Analytics & Reports — completion and UI review

Status: **implemented; local verification and actual UI review evidence collected; not deployed**. Current production remains Billing **v2.3.95 / Build136** at `265e4878322411ce6eb4f6fed1a224f52c8ec18e`.

## Coverage and preserved behavior

- Web `/broker/analytics`, `/broker/reports`; native `/analytics`, `/reports`.
- Existing lead source/stage/response charts, closed-deal commission, visits, agent performance, top listings, monthly/agent/GST reports, sorting and all five CSV/PDF export options remain available to authorized accounts.
- Added inclusive IST calendar periods, custom dates, source/stage/agent filters, assignments, follow-ups, current inventory snapshots, verified invoice receipts/outstanding/overdue, and paginated record drill-down. Financial drill-down opens the exact read-only Deal or the existing authenticated Invoice Payments view; opening it never edits financial state.
- Compact Web/native layouts use the existing visual system. Optional filters and export selection retain each action without filling the screen with full-row buttons. Dynamic identities remain untranslated. Urdu Web direction and native text, long labels, dark theme and font scaling are part of render acceptance.
- No production records, payments, permissions, drafts or imports were changed. There is no data migration for this module.

## Calculation and permission rules

- Leads and conversion use the same lead-created cohort and current stage/source/assignment; deleted operational leads are excluded. Visits use scheduled dates and follow-ups use due dates. Financial history survives a lead deletion.
- Agent scoping follows the authoritative list endpoints: assigned leads; both assigned task and live assigned lead; own-agent deals; own-created invoices with permitted linked lead. Current inventory includes existing catalogue, individual and timed sector permissions. Half access exposes safe references in analytics rather than private property titles/contacts/notes.
- All summary components and drill-down counts run within a consistent transaction snapshot. IST boundaries do not depend on the database session timezone. Zero-minute responses are valid; negative legacy durations are excluded.
- Issued `SENT`/`PAID` invoices are grouped by creation date. Verified `paidAmount` supplies current received/outstanding; pending proofs, drafts and cancelled invoices are excluded. These are cohort balances, not cash events received during the selected period. Deal commission and invoice collections are separate measures.
- Legacy null commission amounts use the existing authoritative percentage fallback with two-decimal rounding; explicit zero is preserved. This is a read projection, not a historical rewrite. Analytics, monthly/agent reports, CSV and PDF use the same value.
- Reports has separate `view` and `export` grants. Detailed exports additionally require source-module view grants. Current role, firm, integration/module and Pro-plan checks apply server-side; launch free-mode and access to existing transaction lifecycle remain intact.
- Signed system-browser downloads last ten minutes, bind the issuer and locale, and recheck active membership, current grants and module availability. Legacy unbound tokens expire on upgrade (their old lifetime was at most ten minutes). Tampered, expired, deleted/suspended-issuer or revoked-grant links fail. Responses are private/no-store and export/link creation is audited.
- CSV retains numeric/date/factual values and neutralizes spreadsheet formulas including leading whitespace/control characters and CR. All thirteen languages are supported for UI and export headers/PDF. Existing invoice fonts/shaping preserve factual names; Urdu PDFs paginate and mirror tables. Unsupported glyphs produce an explicit error rather than dropping original text.
- Weekly previews and opt-in scheduled summaries use current recipient permissions and plans. Notifications and built-in email copy follow the recipient locale; custom Admin email templates remain authoritative. The unchanged historical built-in wrapper is recognized without rewriting stored templates. WhatsApp uses the configured approved provider template/language.

## Verification evidence

Private render sessions, fixture credentials, provider-free test records, APK previews and screenshots are ignored in `output/analytics/` and `output/pdf/reports/`; they are not published to this public repository. The review database is isolated from production and contains only test fixtures plus real master data.

- Shared tests: 230 passed after the final locale, access and native-intent routing changes. API unit tests: 58 suites / 620 passed. Native unit tests: 69 suites / 392 passed at the final UI checkpoint.
- API: date/permission/plan tests, real PostgreSQL cohort/boundary/filter/pagination/privacy checks, partial-receipt reports and legacy commission tests passed. Reports CSV/PDF tests cover all thirteen scripts, original text preservation, pagination and repeated headers. Launch-mode tests exercise anonymous signed downloads, issuer removal, module disable and localized PDFs.
- Existing Broker tools: 8 passed. Existing invoice-payment regression: all 20 passed on a fresh isolated database. A prior run against reused fixtures counted old reminder-eligible test invoices (13 rather than 1); the fresh-database result is the accepted isolated run, not a concealed passing claim for that earlier run.
- Actual Chrome: source filtering, clear, paginated record sheet, exact Deal/Invoice focus, close/reload and missing-record states passed without page errors. All five downloads and sorting passed. Both screens rendered in all thirteen languages at 390px with document width equal to viewport width.
- Native: actual authenticated React Native screenshots use a private capture APK with current JS and unchanged Build136 native runtime. This is UI evidence, **not a newly built/signed production APK or physical-device acceptance**. Actual render caught and fixed native module/deep-link allowlist gaps for Reports/Analytics/Billing; inactive module/role gates remain enforced.
- Initial e2e bootstrap against the old local default database failed because an existing column was missing. All accepted integration evidence instead uses explicitly created, migrated, isolated test databases; production was not migrated or restored.

## Release gate and next step

Show actual Web/native previews and obtain user UI approval before activation. Finish exact-pin GitHub CI, full signed APK verification and applicable regression/device checks, then use a fresh encrypted off-host backup/restore and pinned activation/rollback. Update landing/download/release history only after successful deployment, retain the previous release, and inspect only provably unused build/cache files for cleanup. Reports finance exports share the historical `broker_reports` policy/feature dependency; this does not claim completion of the later all-module Reports Export scope.

Physical Android accounts/drafts, full device acceptance and the 100-session/two-hour product soak remain explicit global acceptance items. No Analytics deployment, live provider send, Stripe charging or payout was performed in this review pass. After verified deployment, continue Owners & Leases under the master plan.
