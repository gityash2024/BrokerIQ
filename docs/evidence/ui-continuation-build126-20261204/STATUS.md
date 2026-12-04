# UI continuation — 4 December 2026

Build126 is activated on staging and the immutable public APK bytes are verified against the signed local artifact. Final source: 0c841ed0c780d64f31bae70c088beecde6d3562c.

## Requested changes

- References are motion/quality inspiration only. BrokerIQ screens, original palette, actual data and flows stay authoritative.
- Transparent browser/inline logo; complete hero previews; balanced compact footer and landing motion.
- Dashboard independent widget heights, same real metrics/charts, all-role Web and native presentation.
- All four Inbox channels use icons. Voice transcription and AI rewrites produce editable drafts only. Smart follow-ups are review suggestions linking to existing task/visit forms; no automatic save/send.
- Contextual, skippable, replayable Web and native product tours. Existing startup splash remains; navigation uses lightweight loading states rather than repeated blocking splash screens.

## Verification ledger

- API: 33 suites / 287 tests pass, including five new inbox privacy/read-only tests. Shared: 135 tests pass, covering schema, guidance and draft preservation.
- Native: 45 suites / 233 tests pass, including tour skip/replay, account/route cleanup, late draft preservation, cancellation, missing permissions and pre-request account fencing. Six role surfaces rendered; tour Open/Next/Skip/Replay succeeds on the owned emulator.
- Web: dashboard neighbour stays 72px before/after sector expansion. Inbox at 390/768/1440 retains all four channel icons, visible composer, >379px message pane at 900px height and zero document overflow. Landing/hero/footer rendered at 390/768/1440; intrinsic phone/Web previews stay complete. Web Driver tour opens and Escape dismisses it. All six Web roles rendered at 390/1440 with zero document overflow; the initially missing Owner tour was added and repeated successfully. Mobile welcome-prompt clipping was found visually, fixed and measured at x=12,width=366 on a 390px viewport. Search focus expands to 358px; Driver popup fits, Escape closes it and Replay works.
- All workspace typechecks pass. Final signed Android artifact, 62 checked 64-bit libraries, 16KB alignment, secure activities, exact-source staging API/Web/process identity and public APK checksum pass. In-place owned-emulator upgrade and cold launch pass; original installation time and data directory remain unchanged.
- User-owned: physical-phone APK acceptance; no external provider messages are sent during UI QA.

## Evidence boundaries

- Previous Build125 breadth acceptance remains historical: 217 Web route patterns × 3 widths, 107 native route/role captures, 50 Inbox interaction cases and 35 header cases. This continuation retests changed surfaces and shared headers; it does not relabel those older checks as Build126 checks.
- Real restored QA data only. No provider message, invitation, grant or destructive action is sent during these checks. Available empty, unavailable-record and policy-denied states are not populated-flow acceptance.
- Voice transcription and AI generation require the configured integration and real microphone/provider acceptance. Local component/service tests prove preview/draft safety; they do not prove live speech quality or external message receipt.
- Inline logo/favicon are a reviewed transparent ImageGen derivative. Launcher/PWA/Apple platform tiles intentionally retain a background. Original supplied reference remains unchanged.
- Web tours use Driver.js 1.14.0, loaded on demand. Native tours use the existing Sheet controls, preserve native navigation and never advance forms automatically.

## Footer image follow-up

The requested skyline background is integrated into the same footer. Original generated artwork is optimized to a 34,590-byte 1920×640 WebP, loaded lazily as decorative media. A dark overlay protects links and legal copy. Mobile uses a bounded 300px bottom image. Rendered at 390/1440; image loads, no document overflow.

## Fresh release backup

A fresh scoped encrypted backup was restored into a new local scratch database with no application/jobs started: 127 tables and row digests, 3,757 media files and 35 private KYC documents verified. Schema migration set is unchanged for this release. No live credential is decrypted for QA.

## Company credit follow-up

Yarvix company credit in the landing footer, marketplace footer and Contact page links to https://yarvixhq.com in a separate tab. Native Privacy shows an accessible company link opening the system browser. Support email remains a mail action; CIN and all existing legal content are preserved. The earlier 3603b5f APK is retained as an unpublished intermediate; final delivery must contain this follow-up commit.

## Last native visual correction

Actual reports-sheet review found that a long metric label could break within a word beside its icon and arrow at 360dp. The icon/arrow retain their row and the label now uses the complete card width underneath. The same data, value, accessibility label and navigation handler remain. Native typecheck and 45 suites / 233 tests pass. Final native reuse is limited by a hash check over all unchanged platform configuration, assets, plugins, native modules and dependency inputs; the actual signed artifact must still embed the final source commit.

## Final delivery — staging only

- Staging: https://brokeriq.mymultimeds.com
- APK: https://brokeriq.mymultimeds.com/downloads/BrokerIQ-v2.3.85-build126.apk
- Source: `0c841ed0c780d64f31bae70c088beecde6d3562c`; 190,105,202 bytes; SHA256 `c5370d56021a061b03ef5e7401b1cb9572143da4cc5356391f59e21caa4dd682`.
- Published 4 December 2026, 17:28 IST. The intermediate 3603b5f/13667bc APKs were not published.
- Live public home/contact/guides/login/marketplace at 390/1440: all 200, zero JavaScript errors or document overflow. Live skyline, transparent logo and Yarvix target verified.
- Native actual reports sheets for all three broker roles rendered with revised full-width labels, existing metrics and chart data. Consumer overview rendered. Actual system-browser URL verified for the company link.
- API/Web/landing/shared source and dependency inputs are unchanged by the last native-label correction; hash/diff-verified artifacts/dependencies were reused, Web rebuilt independently, and final APK metadata verified. No schema migration, production cutover or external message was performed.

Remaining acceptance boundaries: physical-phone microphone quality/OS permissions and live transcription/AI provider quality, real external message delivery, unavailable-record populated paths and iOS device acceptance are unverified. These are not represented as passing from component tests or empty/gated screens. The user retains physical-phone testing and production signoff.

The actual signed delivery APK was also tested against live staging after activation: Product Tour Open/Next/Skip/Replay and marketplace Search navigation pass. Live configuration, marketing copy and 101+ locality master-data summary loaded. Its process remains running with no fatal exception. These checks do not require sign-in or send any messages.
