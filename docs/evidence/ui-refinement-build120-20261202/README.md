# Build 120 verification — 02/12/2026

Live Web/API and signed Android 2.3.79 (120) use source commit `a9ad84481f5233410fb950d8969296310dc3d98d`. Published 20:31 IST. Immediate rollback: Build 119 / `de673826db6a22354a3633c175f38f212b0966bd`. No schema migration was introduced. Existing credentials, WhatsApp settings and unrelated PM2 processes were preserved.

## Final fixes

- Inventory calendar facts and owner change summaries display DD/MM/YYYY on both clients. Historical year-first dates are normalized for display; stored values, invalid legacy values and clearing semantics remain intact.
- Time Logging's mobile work-summary heading and Web empty-location message use the shared date formatter.
- Added six delivery regression cases covering missing/expired push tokens, deduplication, recipient identity, partial/empty provider acceptance and ambiguous timeout handling. These tests were added after the release source was pinned; they do not change the deployed runtime.

## Requirement checklist

| Requested behavior | Implementation and verification |
| --- | --- |
| Separate property messages, including Select all | Per-property message preparation and sequential sending retained; composer/API/component regression; native preview confirmed two properties → two messages → zero accepted. Manual WhatsApp mode offers a separate draft action per message. |
| Photo/video choice before sending | Photos + videos, photos only, videos only and details only remain explicit choices before preview/send. |
| Share Property filters | Matching inventory filters, six multi-select controls, budget/area controls and persistent selection; native and Chrome controls inspected. |
| Map gestures stay within map | Chrome wheel changed zoom 13→14, default was prevented and page scroll stayed unchanged. Native ADB drag changed map centre while parent heading/count bounds stayed identical. |
| Budget sliders | Rent 0–₹5 lakh with ₹500 step; Sale 0–₹100 crore; plus/manual override and unlimited state retained. Shared/native regression. |
| Area sliders | Existing unit-aware ranges/steps, unknown state and manual plus retained. Shared/native regression. |
| Date picker + manual entry, DD/MM/YYYY | Shared calendar/manual controls retained; final inventory and attendance display gaps fixed and visually checked on both clients. Source/provider message text is preserved. |
| Inventory photos/videos open larger | Real inventory photos opened from Web detail/edit and native edit. Web video playback advanced; native WebView loaded the full video and playback advanced. |
| KYC review permissions | Approve/reject, verified→rejected reason/confirmation, preserved documents/history and other access; component/API regression. |
| KYC actions stay on agent card | Status, review, reminders, document requests, history, last channel results, next reminder and per-agent schedule remain together. Real copied cards and private documents inspected. |
| KYC history validation | Previous-submission button hidden when history is empty. Rejection presets/comment and confirmations retained. |
| KYC reminders | Manual and scheduled, per-agent overrides plus firm default, five frequencies, all four requested channels. Queue/deduplication/permission regression passed. No real agent KYC was changed or reminded during this acceptance run. |
| Private Inbox folders | One custom folder per chat/user, All chats retained, bulk move and drag handlers retained for all four channels. Chrome create→move→filter→unfile→remove exercised on isolated data; folder presence checked in WhatsApp, Website chat, SMS and Gmail. |
| Compact UI across modules/roles | Existing shared controls, filters and layouts refined. Source ledger: 318 routes, 253 components, eight authorization roles. Native renders and expected launch gates inspected separately from source coverage. |
| Clear sector selection | Select all/search/Clear regression and Chrome behavior verified; clears selection/search/map focus. |
| Missing inventory middle step | Transaction → Sector → Furnishing → Properties restored on both clients; read-only live count/record verification passed again on Build 120. |
| Tools installation/use | Impeccable, UI UX Pro Max, Vercel Web Design Guidelines and Chrome DevTools installation/use are recorded in the linked coverage report. No tool dependency was added to product runtime. |

## Checks

- Workspace typecheck passed; API typecheck also passed after the new tests.
- Shared: 122 tests passed. Native: 37 suites / 195 tests passed.
- Delivery/composer/media/KYC/email regression: eight suites / 55 tests passed. Initial empty test database lacked locality master data; after the standard real-master-data seed, all eight suites passed.
- Push delivery boundaries: six additional tests passed. Prior API/role/native-protection checks are retained in Build 119 evidence.
- Native render sweep: 107 route/role observations, 18 repeat observations, 13 real-record/dynamic observations and five final state observations. Contact sheets were visually reviewed. A loading badge over populated content is distinguished from a blank screen; Owner access outside its portal correctly offers “My properties”. Agent Inbox redirects when chat access is disabled. Unpublished public property records correctly return not found. These are expected states, not newly enabled workflows.
- Web static/dynamic responsive route sweep and role-boundary checks are linked from the coverage report. Screenshots, auth-bearing QA files and copied KYC/inventory data stay private.
- Real copied KYC: all 21 displayed image previews loaded; full document viewer loaded and fit within the viewport.
- APK identity, signing certificate, permissions, secure activities, 62 native 64-bit libraries and 16 KB alignment passed. QA emulator upgrade retained first-install time 28/11/2026; cold launch displayed the real guest home.
- Live Web/API identities match, database health is good, APK link/hash match and authorization guards remain enforced. Existing encrypted backup was independently restored and verified before activation; no schema/data migration was needed.

## Delivery evidence and ownership

One explicitly authorized email test was accepted by Zoho. One explicitly authorized WhatsApp test reached READ status through the live provider callback. Test recipient details and internal message id are excluded from this report. No unrelated agent/client received a test.

The user reserved physical-phone testing for themselves. Push device receipt and recipient email inbox receipt therefore remain user acceptance steps; provider acceptance is not described as an inbox/device receipt. The six push boundary tests and notification ownership/pagination tests verify code behavior without contacting other real devices. Full acceptance of every possible record/state/action combination is not inferred from a route screenshot or a passing typecheck.

Coverage: [source and route ledger](../../ui-refinement-20261202/README.md). Previous evidence: [Build 119](../ui-refinement-build119-20261202/README.md).
