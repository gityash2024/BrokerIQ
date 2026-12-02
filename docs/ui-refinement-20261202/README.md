# Existing UI refinement coverage

Scope: preserve BrokerIQ identity, route structure, APIs, permissions, workflows and data. Refine existing Web and native interfaces; no replacement design or new product screens.

Coverage entries distinguish source review, shared-control coverage, rendered inspection, behaviour tests and device acceptance. A route is not visually verified merely because its source compiled.

318 routes; 253 component files; 8 application roles.

Tools: Impeccable 4.13.0, UI UX Pro Max pinned 1edeab8d34078fe4d785c80889de447ed1c9fa86, Vercel Web Design Guidelines, Chrome DevTools MCP 1.14.0. Tools are installed globally for Codex, not added to product runtime dependencies. Chrome MCP uses an isolated profile with usage statistics and CrUX disabled.

`coverage.json` is the per-route/component ledger.
