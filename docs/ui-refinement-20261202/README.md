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
- Native component/flow suite: 36 suites / 193 tests passed. Web private storage suite: 25 tests passed. Workspace typecheck passed.
- API regression runs use their intended launch modes: 78 suites passed in broker-first mode; 11 historical full-platform suites passed when rerun with broker-first disabled (118 tests). KYC/role checks after explicit endpoint role annotations: 3 suites / 25 tests passed. Two existing suites are skipped. The initial full run mixed launch modes and is not reported as a passing run.
- KYC mine/history now declare their existing intended broker/admin role boundary explicitly; service-level organization ownership checks remain in place.
- Contract comparison against 521f11e checked 131 modified Web/native files for API calls, navigation, delegated permission and message-send expressions; no differences in these contracts. This is supporting evidence, not a substitute for behavioural tests.

Visual results remain separate from source coverage. An empty, disabled, denied or missing-record route does not count as a successful populated workflow. Screenshots and auth-bearing local QA files are private and excluded from Git.
