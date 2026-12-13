# Legacy AI Tools — source and flow audit

Status: **next module started after verified Team140 release**. No new Legacy AI Tools UI, availability change or deployment is claimed. The approved contract is to use the existing shared free-provider, capability-aware AI service while preserving editable previews, approval, drafts and compatible callers.

## Existing surfaces to retain

| Surface | Current source and contract | Verification still required |
| --- | --- | --- |
| Web rental draft scanner | `/broker/scanner/listing-drafts`, `components/broker/legacy-listing-scanner.tsx`; multi-page scan, editable rows, duplicate suppression, save draft or submit for review | Actual responsive renders, retry/partial failure, permission and draft-preservation actions |
| Native rental draft scanner | `/listing-scanner`, `src/legacy/listing-scanner.tsx`; same scan/import contracts | Actual small-phone/tablet, text scaling, account switch, failed scan/import and draft recovery |
| Property description helper | Web `components/site/listing-form.tsx`, native `app/post-property.tsx`; `/listings/ai/description` returns a suggestion for editing | Preview-before-apply, existing text preserved on failure, factual output, role/plan scope |
| Shared AI service | `apps/api/src/core/ai/ai.service.ts`, free OpenRouter routing policy and configured local/fallback capabilities | Missing/unsupported capability states, no accidental paid provider use, quota/cache/fallback isolation and safe failure |
| Existing APIs | `/ai/scan`, `/ai/scan/import`, `/listings/ai/description` | Firm/role/module/plan enforcement, immutable reviewed input, replay/partial-import behavior and compatibility |

The current `/broker/scanner` is the separate Inventory Capture workspace; do not replace it with the legacy public-listing draft scanner. Existing module routing intentionally maps `/ai/scan` to Inventory; review the remaining legacy gating before changing registry availability.

## Audit findings and next checks

- Scan and description helpers already call the shared AI service. Scanner import saves Draft or Pending Review; it must never publish automatically.
- Scanner has a vision/model requirement while description generation needs text. A configured provider name alone is not proof that either capability is available.
- Scan/import and description clients must retain their existing editable content and explicit approval/save boundaries when calls fail or permissions change.
- The current import schema has locality/price checks and partial per-row errors. Preserve supported callers and inspect partial-success/retry semantics before changing it.
- Shared AI baseline is included in the632 passing API unit tests at released140. An additional local baseline also passed61suites/632tests. These tests do not establish actual provider or scanner UI acceptance.

Next: complete the action/permission/draft inventory, identify capability or stale-response gaps, implement narrowly, run meaningful API/client regressions, capture actual Web/mobile screens and obtain user approval before a separately pinned release. No new provider recipients or paid operations are authorized by this audit.
