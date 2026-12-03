# BrokerIQ UI redesign — current release gates

## Current authority
Retain the original BrokerIQ purple/indigo/lavender/saffron palette, exact Web/native theme adapters and actual Montserrat 400/500/600. The user rejected earlier superficial screenshots; current structural and module refinements need current evidence. Discarded palettes and earlier layout sweeps do not approve later source.

## Implemented source
- Desktop rail is 72px collapsed, 248px expanded on hover/focus, with a stationary 72px main reservation. Narrow Web retains the drawer.
- Inventory is a split explorer: 264px desktop refinements beside status/search/context and folder rows, narrowing then stacking responsively. Existing query/filter/drill-down behaviour remains.
- Landing has one stylesheet, compact two-line hero, unframed conceptual architecture, four compact portals, four brief workflows followed by the keyboard role/screen Product Tour, ten existing actual UI images, phone 2x2 role tabs and stacked screen choices. Release timestamps appear once in a disclosure; header workspace action is labelled Broker.
- Team performance/secondary filters disclose below 1024px; controls use a real responsive grid. Phone search spans a full row, Role/More filters use two columns, export/count uses its own row, and secondary filters use two phone/three tablet columns. The roster table scrolls locally. Empty Settings cover is 64px with the existing upload preserved. CMS uses nonwrapping short headings; phone cards render the primary custom name/key identity once in a semantic heading and omit that same column from the definition list, preserving the key and actions. Inbox has four-channel navigation and a bounded work area. Owner has an app bar and compact property records. Dashboard metrics are flat; Leads dates use a disclosure with existing state/controls.
- Native keeps native bars, record rows/forms/sheets, bottom navigation, expanded rail, scaled-text labels, horizontal sections, 48dp fields and native loader. It does not embed the Web composition.
- Hero `/product/brokeriq-property-workspace-v2.webp` is generated conceptual architecture, not a listed property. Existing logo/photos and product facts remain.

## Current source audit
`functional-call-audit.json` records 779 preserved API/query/mutation/permission/auth/navigation expressions across 217 changed TypeScript files against `b90d18b1574a6e72a4e6965229d7b0ed9fa62b6e` (Build 122), excluding whitespace: zero differences. This is source preservation evidence, not exhaustive runtime-action acceptance.

## Tests and delivery state
- Recorded tests: 122 shared, 195 native, 25 Web storage/privacy and 282 API checks passed. The API run first exceeded a timing threshold under concurrent load; all 282 passed on the subsequent isolated, low-load run. Do not describe this as a first-run clean pass.
- Native module is committed and pushed as `e49ea98`. The latest Web refinements are not yet committed/staged at this checkpoint.
- Latest workspace typecheck passed for all five checked projects (`packages/shared`, API, landing, Mobile and Web), recorded in `/tmp/brokeriq-finish-typecheck.log`. The current Web production build has compiled successfully in 5.3 seconds but remains at the TypeScript stage in `/tmp/brokeriq-final-web-build.log`; completion is NOT yet recorded.
- Four bilingual public guide PDFs have 42 pages rendered for inspection. The current cover removes the internal test disclaimer; guides are not evidence that a new APK was built.

## Screen and interaction evidence
- Earlier Web ledger: 498 observations with zero recorded page overflows/runtime errors, plus 68 dynamic observations. The later full sweep was interrupted after 96 observations when disk space filled; that run is NOT a pass. Fresh optimized-server 498-route and 68-dynamic probe runs are prepared but have not started at this checkpoint.
- Current module evidence is being reviewed under private `web-module-fixes`; inventory and landing evidence are in `inventory-studio-viewports-v2` and `compact-landing-v2`. The initial module review and subsequent finite correction pass now have a scoped SHIP disposition: Team control-grid finding F2 and CMS identity finding F5 are resolved, and the 390px Owner capture is valid. This approves only that review/fix scope, not the whole product, complete route sweeps, all actions or a release.
- Recorded sidebar checks covered three role shells and the narrow drawer with 23 passing interactions. Inventory evidence covered Available/Survey/All at 1440/1024/768/390, local folder drill-down and browser-back state restoration; those are targeted checks, not all actions.
- Native review covered 107 captured states plus 12 existing-record dynamic states. Two expected route aliases were identified separately. `/wa/compose` without a lead context remained unsettled/loading; settled composer acceptance is not claimed.
- Fifteen dynamic cases lack eligible existing records in the isolated copy. Keep them explicitly unverified; do not create live fixtures to erase this gap.
- All-action, physical Android/iOS and provider-delivery acceptance are not implied by source/tests/emulator captures. Private screenshots and test sessions stay outside Git.

## Release gates and scope
Web production-build completion, execution/inspection of the prepared optimized-server route/dynamic sweeps, targeted preserved interactions and signed artifact verification remain release gates. The five-project typecheck and finite F2/F5 visual verdict do not substitute for those remaining checks. Prior backup restore evidence covered 127 tables, 3354 media files and 35 KYC documents; it does not verify a new APK.

Production activation remains on HOLD. Build 122 is the last verified current staging release. No signed Build 123 APK or new deployment is established at this checkpoint. Candidate preparation and verified staging release remain authorized after the gates pass; they do not require lifting the production hold.


## Final optimized-build checkpoint
- All five workspace projects passed the latest typecheck. Final optimized Web build completed successfully, including TypeScript and all generated routes.
- The optimized-server static matrix (166 routes × 3 widths = 498 observations) and 34 existing-record dynamic routes × 2 widths = 68 observations are now running; completion is not yet asserted.
- Final finite Web review scored Team phone controls, CMS identity density and Owner capture validity resolved. Original full module review and the finite correction verdict retain their scoped boundaries.


## Latest native rejection correction
- The user rejected the earlier native captures as oversized and web-like. Native shared controls now use a compact app bar, icon-first Inventory actions, native sheets for Views/Folder/Capture tools, 72px record rows, a five-destination dock with More, contextual secondary actions, and a restrained secondary assistant.
- Added the generated dust texture `apps/mobile/assets/backgrounds/brokeriq-dust-v1.webp` with provenance sidecar. It is canvas-only, low opacity and reduced-motion aware; it does not replace content surfaces.
- Current native final matrix has settled route-identity captures across broker/admin, delegated and agent states, tablet, dark and large-text variants under the private `native-sharp-v1` / `native-composition-final` evidence roots. These are visual route/state evidence, not every-action, iOS or physical-device acceptance.
- Latest Mobile suite: 37 suites / 200 tests passed. Latest five-project typecheck passed. Web optimized build completed successfully. Production remains HOLD; no Build 123 artifact or deployment is established.
