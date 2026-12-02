# Existing UI refinement coverage

Scope: preserve BrokerIQ identity, route structure, APIs, permissions, workflows and data. Refine existing Web and native interfaces; no replacement design or new product screens.

Coverage entries distinguish source review, shared-control coverage, rendered inspection, behaviour tests and device acceptance. A route is not visually verified merely because its source compiled.

318 routes; 253 component files; 8 application roles.

Tools: Impeccable 4.13.0, UI UX Pro Max pinned 1edeab8d34078fe4d785c80889de447ed1c9fa86, Vercel Web Design Guidelines, Chrome DevTools MCP 1.14.0. Tools are installed globally for Codex, not added to product runtime dependencies. Chrome MCP uses an isolated profile with usage statistics and CrUX disabled.

`coverage.json` is the per-route/component ledger.

## Shared controls and action validation

- Compact controls retain larger touch hit areas; forms, dialogs, tabs and navigation keep their existing structure.
- Team Reset now also resets sorting on Web and native. Web table headers use keyboard-operable buttons.
- Field labels/descriptions reach custom switches. Standalone switches, search/sort controls and sliders have explicit accessible names.
- Confirmed in Chrome MCP: sorting creates one sorted column; Reset returns zero sorted columns and hides Reset. Sector Select all, search and Clear return zero selections, empty search and all 15 sector choices.
- Native component/flow suite: 37 suites / 195 tests passed. Web private storage suite: 25 tests passed. Workspace typecheck passed.
- API regression runs use their intended launch modes: 78 suites passed in broker-first mode; 11 historical full-platform suites passed when rerun with broker-first disabled (118 tests). KYC/role checks after explicit endpoint role annotations: 3 suites / 25 tests passed. Two existing suites are skipped. The initial full run mixed launch modes and is not reported as a passing run.
- KYC mine/history now declare their existing intended broker/admin role boundary explicitly; service-level organization ownership checks remain in place.
- Contract comparison against 521f11e checked 139 modified Web/native files for API calls, navigation, delegated permission and message-send expressions; no differences in these contracts. This is supporting evidence, not a substitute for behavioural tests.

Visual results remain separate from source coverage. An empty, disabled, denied or missing-record route does not count as a successful populated workflow. Screenshots and auth-bearing local QA files are private and excluded from Git.

## Final targeted checks

- Client-reported furnishing step restored and regression-tested; see client-furnishing-step.md. This intentional query/navigation change is outside the earlier UI-only contract comparison.
- Final filter label, Inbox/Pipeline overflow, role-specific inventory and DD/MM/YYYY calendar/manual controls were rechecked with Chrome DevTools.
- Profile & Settings reads version/build from the existing Expo release configuration. Small KYC document previews retain an accessible retry action without squeezing an error paragraph into a 50px thumbnail; full viewers retain their explanatory error. Two recovery tests passed.
- Fresh encrypted backup verification restored all 127 tables and verified 3,210 current media files and 35 private KYC documents. The verifier supports a rotated base-archive identity and a loopback scratch PostgreSQL port. Only fresh-manifest media is counted; current checksums remain mandatory.
- Native route captures distinguish confirmed screens, permission/feature gates, loading states and internal routes without public deep links. They are not reported as successful populated workflows merely because a capture exists.

## Build 120 acceptance continuation

Live source is now `a9ad84481f5233410fb950d8969296310dc3d98d` (2.3.79 / 120). Inventory detail/owner-summary dates and two attendance display gaps were corrected without changing ISO storage. Shared 122, native 195 and delivery/flow 55 tests passed, plus six new push delivery boundary tests. Workspace/API typechecks passed.

The native continuation recorded 143 route/role states and reviewed contact sheets, real media, card actions and map gestures. Populated screens with an in-flight background request badge are distinguished from blank/loading-only screens. Owner access to a non-owner route displays its existing My properties gate. Disabled Agent Inbox redirects to the dashboard. No new master/product records were fabricated to populate unavailable public listings or disabled modules.

Live WhatsApp reached READ for the authorized test recipient; email was accepted by Zoho. The user reserved real-phone testing. Exact evidence, scope and the complete request checklist are in [Build 120 verification](../evidence/ui-refinement-build120-20261202/README.md).
