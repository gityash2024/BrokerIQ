# Other Future Workflows / Legacy

Baseline: Social Publishing Build 146. The master plan calls for assigning workflow ownership, preserving supported actions and removing empty or inactive catalogue links.

## Ownership audit

The audit inspected 814 registered NestJS HTTP declarations and 47 queued job registrations. All 24 declarations using the shared Legacy policy now resolve to an owning workflow. Both previously unclassified jobs have owners: Owners & Leases for renewal notification and Co-broking for collaboration notices. The CI audit fails on an unmapped Legacy route, an unmapped job or an unresolved declaration.

| Area | Legacy declarations | Owning workflow |
| --- | ---: | --- |
| Owner properties | 5 | Owners & Leases |
| Account profile, preferences and tokens | 8 | Tenant marketplace, account and visit tokens |
| Reviews, inventory and sharing | 5 | Marketplace and Inventory |
| Calling and Exotel callbacks | 3 | Leads |
| Social posts and Buffer callback | 2 | Social Publishing |
| Notification images | 1 | Notifications |

The ownership lookup is metadata. Route guards, job dispatch and firm grants continue to use their existing policies. The lookup also covers feedback, public share and signing links, and legacy client and lead actions. Empty catalogue groups are suppressed, roadmap entries stay disabled, and available entries open existing screens under their current access rules.

## Pre-deployment review

- Shared unit suite: 270 passing tests, including policy and catalogue regressions. Mobile unit suite: 458 passing tests. API: 74 passing cases across real PostgreSQL regression suites for Social Publishing, Buffer OAuth, Co-broking, production permissions, route roles and inventory client links. Web private storage: 26 passing tests. Workspace typechecks passed.
- Actual Web renders were exercised at 1440 and 390 pixels. The desktop test covers entry from the broker sidebar. Tests cover Admin and Agent visibility, search, links and disabled roadmap items.
- Actual Android review covered filters, search and navigation to Owners & Leases at 360 dp. A separate 320 dp render with enlarged text verified the roadmap and filter layout.
- Screenshots are in the local `output/legacy-workflows/` review folder. The Android screenshots use the development client and isolated QA data. Signed upgrade verification and deployment follow UI approval.

## Release verification

Build 147 / v2.3.106 is live on the existing Web/API domains and the Android download. The user approved the Web and Android layout. The pinned GitHub CI run passed. The signed 146 → 147 emulator upgrade preserved installation identity, an app-owned file and preferences. Certificate, selected notification sound, permissions and all 62 native library alignment checks passed.

A fresh encrypted backup restored 154 tables and verified 5,428 media files. The source and deployed Prisma migration sets match. The private candidate ran with workers disabled. Public health, signed APK bytes and 1440/390 px home and release history passed. All 13 previous download files and history entries remain available. The initial eight public observation samples retained process identities. [Release evidence](../evidence/other-future-workflows/verification147.json).

Build 147 retains the Coming soon tab. The user requested one combined review and deployment for the remaining master-plan work.
