# Half/Full access UI — source documentation

Date: 7 December 2026. Scope: ordinary extension of the incumbent BrokerIQ UI. This pass inspected source; it did not render screens, exercise a device, validate API redaction or certify deployment.

## Authority and checked source

Preserved `apps/web/PRODUCT.md`, `apps/web/DESIGN.md` and `apps/web/.impeccable/design.json` unchanged. The extension does not establish a new visual world or alter system tokens, so no refresh/overwrite/merge decision is needed.

Checked Web source:

- `apps/web/src/components/broker/inventory-detail-access.tsx`
- `apps/web/src/components/broker/inventory-half-media.tsx`
- `apps/web/src/components/broker/launch/{half-property-form,inventory-details,inventory-record-page,property-form}.tsx`
- `apps/web/src/components/broker/sector-delegation.tsx`
- `apps/web/src/components/ui/{button,field,dialog}.tsx`
- `apps/web/src/app/{layout.tsx,globals.css,workspace-redesign.css,property-fonts.css}`

Sampled native equivalents: `apps/mobile/src/components/{inventory-detail-access,inventory-half-media,sector-delegation}.tsx` and `apps/mobile/src/lib/theme.ts`. Checked the Half numeric-field helper in `packages/shared/src/inventory-half-edit.ts`, Web translation wiring in `apps/web/src/lib/i18n.tsx`, and all 13 `packages/shared/src/i18n/locales/*.json` dictionaries.

## Extension fit

| Surface | Observed source behavior | Incumbent fit / evidence boundary |
| --- | --- | --- |
| Individual property access | Shared select offers Half/Full; recipient count, duration, permission-gated editing, review, confirmation and expiry copy remain explicit. Active sector Full precedence is stated. | Existing Button/Field/Input/Select, indigo action roles, muted supporting copy, wrapping rows and compact spacing; no new palette or font. |
| Sector access | Separate SectorDelegation dialog records fixed Full access, current-property scope, duration, recipients and confirmation. | No Half/Full selector in the sector dialog. Its hours/days selector changes duration only. |
| Admin media review | Broker Admin/Super Admin plus approve-details permission gate; shared large Dialog; explicit preview, selection, replacement/revocation confirmation, current counts, loading/error/stale states. | Reuses themed surfaces, borders, 8px controls and existing dialog presentation; actions and checkbox labels request at least 44px height. Photo/video previews are contained and bounded by viewport height. |
| Half property editing | PropertyForm routes Half records to HalfPropertyForm; fields are monthly rent, sale price, deposit, area and BHK only, with revision-aware save and error state. | Shared fields and button; single column becomes two from `sm`; no contact, house/unit, notes, source or media field is introduced. Area uses the shared specialised area-control branch. |
| Half detail display | Owner panel and agent cover are suppressed; photo/video components are read-only with uploads/cover changes withheld; copy identifies Admin-approved media and hidden owner contacts. | Existing responsive fact/contact/media sections retained. Contact, notes, source and navigation rendering still consume the supplied LedgerItem; backend projection must independently remove identifying values and unapproved URLs. This pass does not prove that boundary. |
| Native media/access | Shared native Button/Txt/Sheet/Chip, theme roles and icons; media confirmation uses checkbox semantics and 48px rows, native image/video previews. | Platform-specific composition stays within the existing purple/Montserrat theme; no native device rendering is claimed. |

Preview readiness is load/readiness gating, not proof of full-video viewing: Web uses image `onLoad` / video `onLoadedData`; native uses image load / player `readyToPlay`. The checkbox attests that the Admin reviewed every frame and audio. Actual privacy review remains a human responsibility.

## Five-line system summary

1. Palette: existing Web indigo primary `#4F46E5`, lavender support, saffron accent and themed neutral light/dark surfaces; native retains its incumbent `#4F20FF` primary adapter.
2. Type: self-hosted Web Montserrat and native Montserrat 400/500/600; existing Devanagari/script fallback is preserved.
3. Scale: Web body 17px, workspace section/subsection 21/18px; access forms retain compact 12–14px data/control copy and shared 13px field labels.
4. Geometry: existing 4px spacing rhythm, 8px shared controls, 12px cards, 16px dialogs; responsive wrapping and shared focus/loading/disabled behavior remain in use.
5. Named rules: incumbent Identity Rule and Platform Purpose Rule still apply; this extension adds no system-wide visual rule.

## Drift and gaps not canonized or repaired

- Pre-existing documentation drift: DESIGN.md's older Layout/Navigation prose and sidecar navigation/motion preview still describe an overlay with a permanent 72px main reservation. Current `workspace-redesign.css` changes `--sidebar-current` from 72px to 248px and uses it for main padding; DESIGN.md's later 4 December appendix already records that reflow. No system rewrite was authorized.
- Existing global `.section-kicker` styling is not adopted as a new rule by this extension. It is outside the checked Half components and is not promoted into the system.
- Localization remains incomplete: exact keys for “Half access”, “Full access”, “Review Half-access media”, “Confirm property access”, the media approval explanation and the Half-only detail-media explanation are absent from every one of the 13 source dictionaries at inspection. The translation infrastructure exists; these new strings need localization work. Their English source copy is not an approved language-system decision.

Only this evidence note was written by this pass. No implementation/design-system edits, commit or push were performed.

## Final source follow-up — frozen privacy previews

This later source inspection supersedes the earlier generic preview description. The incumbent PRODUCT.md, DESIGN.md and design.json remain unchanged; the frozen-preview work is an ordinary extension of existing components and tokens.

Rechecked both `inventory-half-media.tsx` components, both `inventory-detail-access.tsx` components, Web shared Field/Input, and these API sources: `apps/api/src/modules/inventory/inventory-half-media.{service,controller}.ts`, `apps/api/src/modules/media/media.controller.ts`, and `apps/api/src/core/media/local-storage.service.ts`.

- Web/native require both `previewUrl` and `reviewToken`, with an exact authenticated API path for the current property and token. An absent, foreign or failed privacy preview has a refresh/unavailable state and cannot be selected. Neither component falls back to the original media URL. Web fetches preview bytes through authenticated `apiBlob`; native supplies the authorization header to its preview source.
- The options query is enabled only while review is open, includes the property revision in its key, avoids focus refetch, and refreshes on opening/review refresh. Merely displaying the property record no longer starts preview conversion. Saved-count feedback uses the successful review response.
- API source prepares an Admin-bound, property/revision/privacy-revision-bound preview, signs its source/preview hashes and expires it after 10 minutes. The dedicated `halfpreview` snapshot and approved rendition are written through encrypted storage. Preview reads recheck the active Admin permission and current property; the ordinary public file route rejects the `halfpreview` bucket.
- Approval revalidates the token, snapshot and current source hash, copies the exact inspected frozen snapshot into the approved rendition, and returns conflict on expired/changed review state. It does not regenerate the shared file from mutable source bytes. Existing preview-readiness gating and explicit full-frame/audio attestation remain; frozen bytes do not establish that a person watched an entire video.
- Individual-access duration now has a 1–168 whole-hour hint and validation message. Web Field/Input associates hint/error through `aria-describedby` and marks invalid input; native includes the range in the field label and exposes invalid-duration alerts. Existing confirmation, expiry and sector-Full precedence copy remains.
- Media buttons/checkbox rows and individual-access review actions/recipient rows request Web 44px minimums; native access chips/recipient rows/media checkboxes request 48px. The individual grant-duration Input and edit-permission label now also explicitly request 44px minimums. These reuse shared controls and theme roles; no global size change to incumbent fields outside this extension is claimed.

### Separately supplied visual evidence and acceptance limits

The parent supplied the fresh final reviewer's scoped SHIP outcome for English Web after the following four valid captures; this documentation follow-up did not independently run or re-review those renders:

- [Frozen Admin confirmation, desktop](half-frozen-web-confirmation-desktop.png)
- [Frozen Admin confirmation, 390px](half-frozen-web-confirmation-390.png)
- [Half agent detail, desktop](half-frozen-web-agent-desktop.png)
- [Half agent detail, 390px](half-frozen-web-agent-390.png)

The parent also reports a native phone-format Admin sharing/review flow confirmed for five hours and rendered frozen photo/video previews, represented by `half-native-admin-review-5h-phone.png`, `half-native-admin-confirmed-5h-phone.png` and `half-frozen-native-preview-phone.png`. Final native acceptance remains in progress. These reported runs do not establish physical-device, tablet, all-locale or deployment acceptance.

### Remaining drift and localization

The earlier navigation prose/sidecar drift remains outside this extension. A fresh exact-key check of all 13 source dictionaries still finds no entries for “Half access”, “Full access”, “Review Half-access media”, the new whole-hour hint/error or the frozen-copy/10-minute explanation. English Web's scoped visual outcome does not resolve those language gaps or turn them into a design rule. No palette, typography, geometry or named-rule changes are warranted by this source follow-up.
