# Team & Agents — released Build140

Status: **approved and deployed on 13 December 2026 as v2.3.99 / Build140**. Exact Web/API/Android source `e471a11a5889a357cd84e28fb85e50d679c2f3f4`; published at `2026-12-13T10:42:48.999Z`. Public identity, APK checksum, retained module history and desktop/mobile landing checks passed. Physical-device and full-product acceptance remain open.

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

## Release verification

The final approved source passed [CI49090785149](https://github.com/gityash2024/BrokerIQ/actions/runs/49090785149), signed APK checks, isolated139→140 upgrade preservation, private candidate smoke and exact public Web/API/APK verification. Both public landing and release history rendered at1440/390px with no horizontal overflow or page errors. All134–140 original signed downloads are reachable; the six preceding module entries are unchanged.

No schema migration, production seed or data restore ran. Login email OTP, minimum Android version2.3.0, neighboring runtime processes and unrelated saved boot entries were preserved. The fresh encrypted off-host snapshot was actually restored into scratch PostgreSQL before activation. Scoped cleanup retained current/rollback runtimes, dependencies, source, data, published artifacts and backup chains.

The 12 December client report is included: the compact Inbox property-sharing panel is user-approved and released; all four formats, selection, previews, drafts and send handlers remain. Client messages omit tenant suitability while internal broker/agent facts remain. Actual360dp and320dp/130% renders and local action checks are recorded in [share panel evidence](../evidence/team-agents/share-panel-verification.json).

[Sanitized release verification](../evidence/team-agents/verification.json). Next module: [Legacy AI Tools](legacy-ai-tools.md), with its own actual UI review before deployment. Physical customer account/draft and broader master-plan gates remain open.
