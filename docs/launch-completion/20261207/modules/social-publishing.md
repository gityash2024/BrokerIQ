# Social Publishing — Buffer Free implementation / review checkpoint

The user requested a free API-capable alternative to Metricool on 14 December 2026. Buffer Free was verified through official pricing/API documentation and the user's logged-in Free account. The user selected **Facebook Page + Instagram Professional + LinkedIn**. No provider plan was purchased and no social post was sent. Current production remains Co-broking v2.3.104 / Build145, source `a5b1f6272f1f69b3b874942b0decb99715be0fb2`.

## Provider decision and configuration

[Buffer pricing](https://buffer.com/pricing) documents three Free channels and ten queued posts per channel. [API access](https://support.buffer.com/en-us/articles/using-buffers-api-GtIYIQilz5) includes the Free plan; [API limits](https://developers.buffer.com/guides/api-limits.html) apply separately. Official pages disagree on the number of Free API keys, so the implementation does not assume a key count or buy extra capacity.

The logged-in account showed Free Plan and zero connected channels at the last account inspection. Its private BrokerIQ OAuth App Client was registered with account:read, posts:read/write and assets:read/write; the consent flow also requests offline_access. Client credentials were captured without printing them, kept in a mode0600 ignored local file and encrypted isolated QA Settings. Production Settings were not changed. The server callback is `/api/webhooks/social/buffer/callback`. Real customer account consent, connected-channel discovery, uploads, publication/status/cancellation and mobile OAuth return are **not yet real-provider accepted**. Browser login and app-client registration do not establish publishing acceptance.

[Building third-party apps](https://developers.buffer.com/guides/building-apps.html) calls for OAuth with PKCE. The implementation uses one-use hashed server state, encrypted verifiers and tokens, current firm/Admin/device-session checks, explicit organization selection and a durable single-use refresh claim. An uncertain refresh disables reuse and requires reconnection. Native versus Web return is stored in server state; arbitrary callback destinations are not accepted. API tokens are never returned to Web/native clients. Buffer quota failures do not trigger a paid upgrade or a BrokerIQ logout.

The existing optional Meta listing autopost, branding, legacy SocialPost history and routes are preserved. Metricool remains an optional eligible-account provider; there is no automatic fallback to it.

## Implemented application checkpoint

New additive tables store firm-owned verified provider channels, explicit brand/channel grants, publication revisions, immutable approval hashes, attempts and OAuth state. Source selection is limited to current public listings in the same firm. Default captions omit exact addresses, owner contact, tenant preferences and grade. Only current public listing media / branded photo renditions / Cloudinary upload origins are accepted; private document endpoints and arbitrary caller URLs are rejected.

Agents prepare their own drafts and require Admin review unless channel approval/publish authority was explicitly delegated. Existing role hierarchy remains authoritative. Edits reset approvals. Creator, approver, publisher, organization, plan, source and connection are reread before outbound work, including the final post-create boundary after media preparation. Local schedules dispatch only when due. A persisted attempt claim prevents overlapping workers and transport retries from creating a duplicate publication. Accepted scheduler responses remain distinct from published delivery. Ambiguous creates remain blocked pending provider evidence; Buffer has no assumed undocumented idempotency key. Local cancellation and provider-pending cancellation are distinct; published posts are not silently deleted.

Dedicated Web/native screens include setup, source search, media selection, caption preview, drafts, approval review, scheduling/calendar, delivery history and scoped team access. All selected preview media are available for review. Native OAuth is designed to return to the app; actual provider/device return remains a release gate.

## Verification and review evidence

Private run logs and actual screenshots are in `output/social-publishing/`. These UI images use an explicitly isolated fixture firm and intercepted provider transport. They are actual rendered application screens, **not proof of a real connected/publishing account**. The Android preview uses the existing owned Build142 debug shell with the current Metro JS; a new signed APK upgrade has not been verified yet.

- Shared checks: 267 tests passed before the final release checkpoint.
- API provider/settings/OAuth/lifecycle suites passed; see the latest `social-final-tests.log` for the final count.
- Mobile regression: 81 suites / 458 tests passed. Web ownership/storage: 26 passed.
- API, Web and mobile typechecks passed at the implementation checkpoint; rerun after final changes before release.
- Responsive Web: 1440, 390 and 320 px, no document horizontal overflow and all post images loaded.
- Browser UI: create -> draft save -> request review -> full preview -> exact revision approval passed. No provider publish was requested.
- A full legacy run initially used the wrong broker-first profile. A subsequent fresh run omitted its required MEDIA_ROOT. These runs are not accepted as release evidence. With the documented legacy profile/media configuration, 160 suites passed and the only failing suite was the new Social suite while its provider-boundary callback was being edited. The corrected Social suite passed separately. **A complete immutable-pin CI run remains required**; this is not an all-green CI claim.
- Native UI inspection found and fixed raw whitespace children. Development startup also emitted an ExpoRoot navigation state warning and the existing UI/product-tour require-cycle warning; captured notices are retained in private evidence. No Expo/other module code was changed to suppress them. Inspect the final signed runtime separately.
- Android review correction: the device was at normal 360dp / font scale 1.0; the horizontal stats and filter strips caused the cut-off appearance. The Social overview now fits all four stats and tabs within the viewport, uses compact spacing and adapts to two columns on narrow screens or larger system fonts. Touch targets remain at least 48dp and font scaling stays enabled. Actual 360dp, 320dp and 130% font captures are retained in `output/social-publishing/screenshots/`; the four filter tabs were exercised on-device. These remain development-shell / isolated-QA captures, not signed release evidence. User approval is still pending.
- CI for source `6be2009c` stopped at Prettier on `packages/shared/src/modules.ts`; its formatting-only correction is included with the Android review fix. No CI pass is claimed until the new source run completes.
- Server read-only check: approximately 28 GB free; current release still `rc-a5b1f6272f1f`. No additional deletion or service restart was needed.

## Release gates still open

Real connected channels and controlled provider acceptance; native return/device verification; final localization coverage and accessibility/permission review; actual Web/native UI approval; immutable-pin CI and signed APK/upgrade verification. Only after those gates pass may the module be deployed and landing/download pages updated. No Social release, module activation or production migration has been performed.
