# BrokerIQ combined master-plan release

Build 147 is the previously approved live baseline. On 16 December, the user asked to complete the remaining master plan together, show the Web and Android screenshots after completion, and deploy the combined release after approval. This changes the release order in the original [master plan](README.md).

## Scope and evidence

- Track the 45 registered modules, 32 feature contracts, and 89 screenshot references in the [coverage ledger](coverage.json) and [reference patterns](reference-patterns.md). Carry forward the [session decisions](session-request-ledger.md) and client add-ons. A deployed part of a module closes only the cases its evidence covers.
- Start with Token Record. Continue through Locality Reviews, Near My Office, Flatmates, Rent Agreement, Move-in Services, WhatsApp Search Bot, Photo Watermark & Enhance, Digital Visiting Card, Comparison PDF, Reports Export, Owner Report Link, Rent Reminders & Receipts, Move-in/out Checklist, Fair Rent Estimator, Video Visits, Agreement OTP-sign, Compare & Shared Shortlist, Website Push, Invite Friends and New Projects & Sale CRM.
- Check the gaps in earlier releases too, including the remaining Marketplace Extensions contract, Campaigns delivery and attribution, deferred provider evidence, user and owner workspaces, broker navigation and delegated access, Moderator/Support/Super Admin, Connect and localization. Keep all release-appropriate device, provider, performance, recovery and cutover checks in the ledger.
- Keep Coming soon on the current live build. Once all pending workflows have passed their checks in the combined candidate, remove the Coming soon tab and empty roadmap labels from Web and Android. Verify search and existing available destinations on both platforms.
- Keep the final candidate and unpublished versions private. Gather actual Web and Android screenshots and action evidence throughout verification. Present the full review set together. Obtain explicit approval before activation, then verify the exact signed upgrade, pinned deployment and live Web/mobile landing information.

## Working order

1. Audit current routes, actions, access and evidence before replacing or editing any workflow. Map each open requirement to the source, screen and acceptance proof.
2. Complete independent work while unresolved business decisions are with the user. Use the accepted choices already recorded in the master plan.
3. Run the relevant regressions as each change is implemented. Run full CI, the signed upgrade, provider/device checks, and final release rehearsal on the combined candidate.
4. Keep server cleanup scoped to proven unused BrokerIQ outputs. Protect the current release, its accepted rollbacks, published APKs, data, dependency stores, source, backup chains and other services.
