# Team & Agents — UI review candidate

Status: **reported overflow fixes implemented; local regression checks passed; Web and native UI approved by the user on 13 December 2026**. Owners & Leases Build139 remains the deployed release while Team & Agents Build140 completes CI, signing and release checks. This candidate has not been deployed or accepted on a physical device.

Scope includes the Broker Admin Team & Agents workspace, member detail and permissions, invitations, KYC links, chat access, role changes, assignment and performance records, time logging, and the authorized native mobile team surfaces.

The first review targets are the client-reported role-badge overflow, long member names and emails forcing card content outside its bounds, oversized calling and messaging controls, full-width Performance & location controls, and clipped horizontal separators. Compact cards must preserve role, KYC status, activity totals, location state, actions, and existing navigation.

Before implementation, audit the existing Team API contracts, firm and delegated permissions, role transitions, invitation expiry and cancellation, KYC links, chat-access toggles, location privacy, drafts, and export paths. Reuse existing entities and endpoints. Preserve every existing action and record scope.

The module cycle will cover Web and native source inventory, actual list/detail/invite/permission renders, role and permission actions, loading/empty/error/offline states, responsive layout checks, regression tests, signed build verification, landing-page history update, and deployment only after the final review gate.

## Changes in this candidate

- Web roster and member detail constrain long names, email addresses, organization names, roles and status badges to their cards. The existing table remains available at wide desktop widths.
- Card mode clears inherited table-cell separators that previously crossed member headers and badges.
- Permission fieldsets and action labels wrap without displacing their checkboxes. The permission selection and save handlers are unchanged.
- Native member cards use a rounded border and compact Stats/Details actions. Role badges remain visible below the identity; email ellipsis preserves the full accessibility label. Stats still expands the existing location, KYC and target information.
- Native detail identity and badges wrap safely. Pull-to-refresh, retry and a filtered-empty message support the existing roster query.
- The Inbox property-sharing sheet now uses a full-height picker with a compact selection toolbar, a bounded filter panel, and a single format chooser beside Preview. All four existing formats remain available, and the picker keeps selection through search, pagination and clear/reset actions.
- Client-facing property messages continue to omit tenant suitability while broker/agent picker highlights retain the internal Lift and Family facts. No share, draft, access or send handler changed.
- No API, database schema, role transition, invitation, assignment, chat-access, KYC or time-logging behavior was changed.

## Screen and access inventory

| Surface | Purpose and existing actions | Access preserved | Actual evidence |
| --- | --- | --- | --- |
| Team roster | Search, role/status/KYC/date filters, sorting, selection, exports, member details, actions and pending invites | Broker Admin; delegated viewing remains server-scoped | Web 1440/390; native 360; native 320 at 130% text |
| Member detail | Identity, role/status, profile, targets, location, chat, KYC/time links and membership actions | Existing full-admin, self and owner restrictions remain | Web 1440/390; native 360; native Stats/Details navigation |
| Team invitation | Name/email, role choice, module grants and invitation creation | Full Broker Admin enforced by the existing API | Web invitation journey test; native role chooser |
| Permission editor | Module actions, assignment-dashboard agent selection, conflict reload and save | Full Broker Admin; no self-edit or implicit Agent promotion | Web 1440/390; native 360; permission/delegation regression tests |
| Leaderboard and time logging | Existing performance and original location history | Existing firm, role and delegated permission boundaries | Existing Web time-logging journey; further release smoke remains required |

## Verification on 13 December 2026

- Web and mobile TypeScript checks passed.
- Shared build and production Web build passed.
- Full mobile regression: **75 suites, 432 tests passed**.
- Web browser journeys: **7 tests passed**, covering team invitations, explicit Sub-Broker Admin permissions, chat disable/restore, delegated workspace/lead access, roster overflow and time-logging refresh. The final divider adjustment also passed the UI review journey again.
- PostgreSQL integration: **3 suites, 10 tests passed** for Sub-Broker Admin boundaries, assignment dashboards and Agent chat access.
- Native delegated navigation: **3 tests passed**.
- ESLint: no errors; existing warnings remain in these Team source files.
- Actual native QA APK installed in place on the isolated Android emulator. The list, role bounds, Stats expand/collapse and Details navigation passed. Permission editing and invitation-role selection rendered using existing navigation.
- Actual native Inbox share-sheet QA passed at 360 dp and at 320 dp with 130% text: the revised sheet shows six visible property rows in the normal viewport, keeps the selected count and compact actions inside the sheet, exposes all four media formats through the chooser, and keeps Preview available beside the format control. Selection, search, select-all, clear and details-only preview were exercised without sending a message.
- Focused share/privacy and picker tests passed; the full mobile regression then passed **75 suites, 437 tests**.
- Desktop sidebar geometry was verified at 272 px expanded, 80 px collapsed and 272 px restored; no app shell change was necessary. Screenshot capture now disables animations to avoid a capture-only overlap artifact.

Review images are local-only under `../evidence/team-agents/`; the public repository excludes PNG/XML captures and all private sessions. The emulator preview is debug-signed and is not the signed public release.

## Remaining release gates

User UI approval is recorded for the Team surfaces and the compact Inbox sharing panel. Remaining gates are the acceptance-state checks, CI on the final pinned release commit, signed release APK and upgrade verification, final regression smoke, landing-page release identity/history update and atomic deployment. No new Team release is claimed until these gates pass. Physical-device and broader master-plan gates remain tracked separately in the coverage ledger.

## Client report carried into this release

On 13 December the user clarified the 12 December voice note: it reinforces the compact Inbox property-sharing panel request and additionally removes allowed tenant type from client-facing property messages. Stored tenant suitability and internal broker/agent highlights remain. Build140 is being repinned and rebuilt to include this clarification; the earlier `c0bc7db` CI/artifact proof alone does not certify this later change. The request ledger tracks the superseded earlier sharing instruction and the focused native share-panel verification separately.
