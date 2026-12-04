# BrokerIQ redesign - current acceptance state

Updated: 2026-12-04, 13:51 IST. **Staging 2.3.84 / Build125 is active**, from `887aeda89e40b2e409e2a44238eae809fa5b5b18`. Production promotion remains HOLD.

- Web Inbox uses bounded conversation/list panes, independent scrolling, a visible composer, keyboard conversation entry and a header Assistant action. Real restored conversations passed 50 distinct interaction cases across Chrome/Firefox/WebKit and 35 additional contact-header observations. No external messages, deletion, provider sync or grants were submitted.
- Fresh Web breadth: 217 route patterns at 390/768/1440 = 651 observations, no JavaScript errors or horizontal overflow. Seventeen unavailable-record patterns are negative/gated coverage. Actual owner listing editors have six separate loaded observations.
- Native: 107 route/role captures, 25 targeted contexts (three negative), 15 control checks, two real IME/autosave checks, nine dark screens, nine phone/large-text/tablet form checks and seven final activity-edge recaptures. The targeted customer editor was replaced by a confirmed actual-owner loaded capture after reissuing its expired isolated QA session. The parameterized lead composer opened an existing conversation without creating another or sending. A bare composer URL without `leadId` is not populated-workflow acceptance.
- Native compact forms, purple introductions, lavender semantic headings, original-colour backgrounds, exact approved replacement identity and light skeletons are included. The activity indicator stays at the window edge; dark backdrop texture no longer washes out the palette. Mobile typecheck and 43 suites / 224 tests passed. Shared/API functional checks and earlier limitations are recorded in the linked acceptance evidence.
- A verified encrypted backup was restored before the sole additive access migration. All 94 grant records present at migration retained their old-column values exactly; the new `editAllowed` flag defaults false. Existing client compatibility, minimum app version and email OTP requirement were preserved.
- Strict internal/public API, Web manifest, PM2 source paths and all public APK bytes match the release. Live landing passed 40 responsive/theme observations, 12 keyboard checks and 14 exact image/PDF byte checks. Four regenerated guides contain 42 rendered and visually reviewed pages.
- Signed APK: [Build125](https://brokeriq.mymultimeds.com/downloads/BrokerIQ-v2.3.84-build125.apk), 190340782 bytes, SHA256 `5098a0287cee0998ebfd2e098bf5487a813794017a5e5fd1367ed407f7fadcb8`. Its embedded commit/version, signing certificate, six required permissions, 62 64-bit libraries, 16KB alignment and secure-activity bytecode passed inspection.
- The release APK upgraded the owned emulator from 123 to 125 without uninstall/data clear, preserving first-install time and data directory. After correcting the emulator's DNS, cold launch loaded actual staging content without a native crash. This does not establish physical-device or complete account-data acceptance.

Physical Android/iOS, provider delivery receipt and unavailable populated workflows remain explicitly unverified. Sites plugin hosted publication did not succeed because its creation request returned a transport error; the existing repository-based staging landing is live. No production promotion occurred.

Current detailed proof: [Build125 final verification](../evidence/ui-functional-acceptance-20261204/build125-final-verification.json) and [functional acceptance](../evidence/ui-functional-acceptance-20261204/README.md). The entries below retain the historical progression and are superseded by this current release summary.

## Build123 archived acceptance snapshot

Updated: 2026-12-04. Build123 staging activation and live verification complete. Production HOLD.

## Authority
Original BrokerIQ purple/indigo/lavender/saffron, original logo and actual Montserrat400/500/600. Compact enterprise Web, dedicated native Mobile and separate public landing. No business APIs, migrations, permission contracts, routes or draft/data policies were changed.

## Web and landing
- Shared editor families use workspace width, compact groups, adaptive field grids and intrinsic desktop save actions. Requirement/Property/Lead/Visit/Team/CMS/Listing/Settings were covered; gated Deal/Invoice/Campaign editors remain source-reviewed only.
- 30 initial editor views,35 breadth observations at390/768/1440/1920/2560 and10 settled Listing wizard views had no recorded page error/overflow. Five-step Next/Review/Back preserved values with zero Listing writes. Finite Web density review cleared eligible corrections; external map interaction is not claimed.
- The latest optimized Web build passed.40 final gallery observations across desktop/phone and light/dark had zero overflow/page errors;12 keyboard checks passed. All10 current screenshot and4 PDF HTTP bytes matched provenance SHA256. All42 guide pages were rendered and inspected.

## Native
- 107 static route/role observations: six roles, zero runtime errors/role mismatches and two expected aliases.27 existing gated states, two restricted states and initial missing-context routes are recorded separately, not presented as populated workflow success.
- 21 settled views cover12 dynamic patterns and targeted replacements. Automation contrast and transient invalid captures were resolved. Five more eligible/narrow views plus two corrected320px/280px-large-text property views were inspected. An actual CHAT record and non-empty photo gallery replaced invalid generic inputs. Actual gallery Next/Previous and13 native open-state checks passed.
- Native app bars/dock/More, icon-first entry actions, contextual tools, compact records, grouped forms and keyboard-aware submission retain existing callbacks. Tablet metrics use measured pane width. Small-phone property actions stack, footer labels/icons fit and native insets stay clear. Global request feedback is a thin top line. Matching-card contact targets retain48dp touch size.
- Generated dust texture is8.6KB, with18-second native drift and static reduced-motion/inactive fallback. Five lifecycle tests cover preference, pause and cleanup; physical motion/performance remains unverified.

## Tests and preservation
Latest Mobile run:38 suites/209tests passed, including the current compact date/calendar/cancel/clear contract. Current Mobile typecheck passed. Five-project typecheck and optimized Web build passed before owned generated caches were removed for the signed build. Targeted UI ESLint: zero errors,54 warnings from existing any/unused patterns. Final exact critical-call audit is in functional-call-audit.json;983 API/query/mutation/permission/auth/navigation expressions match Build122.

## Evidence boundaries
- Earlier498 static and68 dynamic optimized Web observations predate final density changes; they are breadth evidence rather than the last editor render acceptance.
- Twelve original Web and three Mobile dynamic patterns lacked eligible copied records. Anonymous active/public listing, two customer-owned edit aliases and offer conversion still lack eligible records. The native listing-detail preview is authenticated Broker Admin access and returns404 anonymously; it does not close that Web publication gap.
- Five legacy account aliases were repaired through canonical re-exports, with existing disabled-module gates preserved. Existing gates/restrictions, unavailable-record states and provider/extraction errors are listed rather than bypassed with fabricated fixtures.
- Share-existing correctly kept sending disabled for non-shareable media. No external message/delivery is claimed. Physical Android/iOS, live provider receipt and every populated action remain outside this verification.

## Delivery
Verified **staging** source `cfe66b618006639e3989724b9931d7c8da4d8ed0`, version2.3.82/Build123 is active at https://brokeriq.mymultimeds.com. Signed APK: https://brokeriq.mymultimeds.com/downloads/BrokerIQ-v2.3.82-build123.apk. SHA256 `c764facf5533b53547549c0428aa98c8f1a4b981120253c7b81ad4b468c47d7c`,188737501bytes. Signature, permissions,16KB alignment, FLAG_SECURE and packaged Montserrat/dust checks passed. Strict public identity/full APK byte verification and runtime latest-version/download checks passed. Minimum version and OTP requirement were preserved.

The signed artifact upgraded the owned emulator from Build120 to123 with `adb install -r`, preserving first-install timestamp/data directory; account-data completeness and physical acceptance are not inferred. Live public40views/12keyboard/14assetbyte checks passed. Verified backup/restore, previous Build122 and helper backups remain for rollback. Production stays HOLD. See [release evidence](../evidence/ui-redesign-build123-20261203/README.md).

## Review limit
Delegated documenter and final follow-through reviewer exhausted workspace credits. Their completed finite reviews are retained; documentation and final eligible/narrow verification were reconciled inline from source and actual tool evidence.

## 04 December functional continuation
All five supplied recordings were reviewed locally and converted into tracked issues. Duplicate-sector grouping now preserves all source records, Agent permissions retain roles, timed property/sector work expires with optional detail updates, export needs explicit permission, keyboard-dismiss/autosave form movement is stabilized, and Timeline cards open lead-scoped context without mutation. Full final Web inventory217patterns and Native106screens, actual IME interactions, dynamic real-record views and regression results are recorded in [functional acceptance](../evidence/ui-functional-acceptance-20261204/README.md).

Next release candidate:2.3.83/Build124. It is not yet deployed. Build123 remains the last verified staging release until signed build, safe additive-migration rehearsal and final identity checks finish. Production remains HOLD. The earlier983-call equality describes the UI-only freeze; the newly authorized functional changes intentionally add scoped permission/access and navigation contracts, with new tests and no unrelated flow changes.

## 2026-12-04 — Loading presentation refinement

Replaced oversized shared spinner placeholders with light, theme-aware row, form, metric and media skeletons on Web and native. Small action indicators inherit button colour. Removed the floating Web request pill; background requests use a non-interactive top edge indicator. Native loading pulses stop in the background; reduced-motion placeholders remain visible and static. Existing query/data/error/empty behavior is preserved.

Verification: Web initial inventory requests held and then continued against the real local API at 390/768/1440 in both themes (6 passes); native inventory in both themes with real requests held/released (4 pending/loaded captures); KYC retry/action regressions 6 tests; Web and mobile typechecks. Private visual evidence is in final-acceptance-20261204/loader-web and loader-native. No fabricated records or Save/Grant/Send actions. Not yet deployed. Build124 from e2c2242 completed before this refinement and is not its release artifact.

## 2026-12-04 — enterprise composition and approved replacement identity

Desktop sidebar expansion now reflows header/content at the same width; 5-role hover, leave and keyboard-focus geometry checked in normal/reduced motion (10 passes). Auth composition checked at 320/390/768/1440 in light/dark (8 passes). Landing now leads with real concealed Web/native interface imagery and retains all portal, guide, support, legal, FAQ and download sections (8 responsive/theme checks).

The user then supplied the house/chart/orange-swoosh reference and explicitly requested ImageGen assets everywhere. That identity supersedes the house/sun logo. Clean icon/splash derivatives, shared Web Logo, favicon/PWA/Apple icons, native launcher/adaptive/splash/favicon and monochrome notification variant are tracked in docs/brand/assets.json. First noisy transparent extraction was rejected. Customer/firm-uploaded logos are preserved.

Native grouped surfaces, dock sizing, branded Today/sign-in backgrounds, startup cover and reduced-motion transitions are implemented. Local startup cover tests verify image/layout readiness and failure recovery. Mobile 41 suites/217 tests pass; all 5 workspace typechecks pass. Current full-route visual sweeps and refreshed branded gallery/manual assets remain in progress; no new build is described as deployed.

The exact-match brand follow-up now uses the supplied reference emblem pixels for canonical icons and the supplied emblem/wordmark for the splash lockup. ImageGen supplies the background and retained derivative, rather than replacing the requested mark with a reinterpretation. Current public screenshots and all four guides are refreshed to the ui125 asset set; no APK identity is inferred from these screenshots.

The full 195-route Web sweep found one layout defect: Pipeline's scrollable Kanban board contributed horizontal overflow to the document despite its own scrollbar. Local layout/paint containment keeps all stages, cards, drag/drop handlers and per-column scrolling inside the board. Retargeted geometry checks are recorded separately; the original failed observations are retained.

Current browser coverage: 217 source routes represented at 390/768/1440 (195 primary + 22 supplement, including the 17 unavailable-record negative states). Pipeline has a separately passing 3-width correction. All 42 refreshed guide pages rendered and visually reviewed. Native three-option segmented controls keep every choice visible and allocate space by translated word length, preserving selected values and callbacks; longer groups retain horizontal scrolling. Mobile 41 suites/217 tests pass. Native full-screen recapture remains a separate ongoing check before release activation.

## Connected Web QA correction and final Build125 packaging

The later manual screenshot review detected that the presentation-only local Next build omitted its browser API URL. Earlier `web-presentation-current`, `web-branded-supplement` and their atlas must not be used as loaded-screen acceptance: many captures were skeleton/error states. The corrected optimized QA build points both browser/server API bases to the isolated restored API on3200. It completed217 routes ×390/768/1440 =651 observations with zero JavaScript errors, failed network requests, blocked mutations or horizontal overflow. Existing unavailable-record/module gates remain explicitly separate from populated workflow acceptance.

Two customer listing editors were retested under the actual existing listing owner's QA session; the original default customer was a different actor. All6 width observations and4 Firefox/WebKit owner-editor observations pass with real data and no listing saves. General Firefox/WebKit checks pass40 observations. Connected loader checks pass6; sidebar/auth checks pass18; normal/reduced-motion frame samples preserve matched sidebar/content reservation. The initial fixed-duration motion harness ended before its full interaction sequence; its failure is retained and the corrected sequence-bound sampler passes both modes.

All107 native static route/role captures completed without a capture failure. The Agent Inbox redirect is the existing `agentChatEnabled=false` policy, not an Inbox workflow acceptance. Current populated dynamic contexts and control actions are still being reconciled before activation. Public Web gallery captures now require a loaded connected state; all six are refreshed with private identity concealed, including the Modules screen previously captured while loading. All four guides are regenerated from these reviewed assets. The first signed125 artifact is retained unpublished; final packaging will pin this gallery correction as well. Build123 remains active until the replacement signed artifact and controlled release checks pass.

## 2026-12-04 — native density and supplied visual reference

Implemented compact 14/20 workspace typography, 44dp controls, 48dp native label/value rows, paired and multiline variants, 12dp gutters and centered 760dp editor width. Property, requirement and invitation use purple task introductions and lavender icon headings. Permission rows use semantic icons without changing grant values. Large-text custom-folder compression was found visually and corrected with a labeled folder-options icon. Shared backdrop and section titles carry the same approved colour language across native screens.

Assistant remains the same permission-checked component, launched from More/header on editor screens to keep fields and sticky actions unobstructed. Actual open/close QA exposed an already-released Expo recorder getter during effect cleanup; cleanup now contains native lifecycle release and stops live recording safely. Regression cases cover released, active-rejecting and idle recorders. Native typecheck and 43 suites / 224 tests passed before final artifact preparation; nine phone/large-text/tablet form captures and actual More → Assistant → Close passed. Fresh whole-screen rechecks and release artifact preparation remain in progress.

Inbox report is tracked separately: explicit bounded panes, container-only message scroll for WhatsApp/Website/SMS/Email, keyboard-open conversation rows, visible composer and topbar Assistant are being checked against restored real conversations. These source changes are not yet deployed; staging is still Build123.

## 2026-12-04 — Inbox interaction acceptance and reviewed public proof

Inbox now uses explicit bounded list/message panes, per-pane scroll, keyboard conversation entry, a header Assistant slot and responsive contact-name hierarchy. Real copied conversations passed 50 distinct channel/keyboard/Assistant cases across Chrome (6 viewport/height combinations) and installed Firefox/WebKit (phone/desktop). A further 35 cases checked the narrow contact-header refinement. No sends, deletion, provider sync or grants were performed. See docs/evidence/ui-functional-acceptance-20261204/INBOX.md and its sanitized JSON.

All ten public gallery images were refreshed from connected loaded Web workflows and current native captures, with private identity concealed or verified absent. Four bilingual guides were regenerated, all 42 pages rendered, and the four contact sheets visually inspected. Native 107-route/role and Web 217-route / 3-width rechecks are still running; release is not yet activated.

## 2026-12-04 — completed breadth checks and native activity-edge correction

The fresh Web sweep completed all 217 route patterns at 390/768/1440: 651 observations, no JavaScript errors, horizontal overflow or blocked writes. The stopped-dev-server diagnostics were excluded and all 58 affected routes repeated on the optimized runtime. The native sweep captured 107 route/role combinations; the broker agent Inbox redirect is the real account chat restriction, not a populated chat acceptance. Development Refreshing frames are being recaptured, and dynamic/control/IME/dark checks are tracked separately.

Manual native atlas review found the global 2dp activity line passing through some app bars because the safe-area offset was applied inside an already bounded overlay host. It now anchors to the window edge. Actual held/released inventory GETs in both themes measured the edge at y=0, height=4px on the 720px emulator, above every title; loaded records returned normally. Mobile typecheck and all 43 suites / 224 tests passed again. The incomplete 3843c9d Android build was stopped before this source correction; it is not a published artifact.

## 2026-12-04 — Build126 staging continuation delivered

Staging now serves v2.3.85 / Build126 from `0c841ed0c780d64f31bae70c088beecde6d3562c`, including transparent inline/browser branding, complete hero previews, compact skyline footer, Yarvix credit links, independently sized dashboard widgets, consistent Inbox icons, review-only dictation/AI/follow-up tools and contextual product tours. Shared135/API287/native233 tests pass; all workspace typechecks pass. New changed-surface QA, native reports sheets, live public route checks, in-place emulator upgrade and exact public APK bytes are recorded in `docs/evidence/ui-continuation-build126-20261204/`. Physical-phone/provider/iOS acceptance remains explicitly separate; production is held.
