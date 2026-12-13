# Client follow-ups — 13 December 2026

Status: **included in the current Legacy AI Tools candidate by the user's latest explicit request**. Implementation and isolated regression checks passed; final exact-pin CI, signed APK and server deployment verification remain required. All existing media permissions, selections, search/filters, formats, previews, drafts and send flows remain.

## N01 — remove duplicate media text from the sharing picker

The native reference shows `Photos` repeated at the end of the compact facts line and again in a media badge, forcing an extra line per property. Remove the repeated media word from the facts line wherever the media badge already provides that information. Keep the actual property availability status, price, BHK, furnishing and other existing facts. Keep photo/video/both, lift and internal tenant-suitability badges with their current permission-aware data.

Audit both Web and native Inbox sharing pickers. The current implementation uses `VisitPropertyPicker`, `InventoryHighlights` and shared `visitInventoryDetails` in `packages/shared/src/visits.ts`; avoid altering unrelated visit-purpose or non-badge consumers unintentionally.

Acceptance: actual small-phone and Web captures show the reclaimed row space; all four sharing formats, pagination, select-all/clear, filters, permission refresh and Preview/Send retain their current behavior. No API field, media availability calculation or grant is removed.

## N02 — property-photo preview on shared client links

The 42-second voice note and WhatsApp group references request a recognizable property image above the title/details, similar to the supplied Housing link preview. The client's BrokerIQ reference currently shows a generic Property media preview without a property image. The example is video-only, so cover the video-only case as well as photo-only and mixed media.

- Inspect the existing `/photos/[token]` metadata and crawler responses first; it already declares an image when the public token response supplies a photo. Establish the actual missing-image/cache/media-type cause before changing it.
- Use only media already authorized in that specific client share. For video-only shares, assess a poster frame derived from the authorized shared rendition; never substitute an unapproved original, different property or invented image.
- Keep token scope, expiry/revocation, media mode and effective Half/Full access. Details-only messages remain details-only. Existing links and manual Preview/Send remain compatible; no automatic client message is authorized by these reference screenshots.
- Keep useful existing property facts and a clear title/details. Do not add private owner contact, house/unit, hidden notes or any information denied by the effective grant.
- Exercise real crawler metadata/image retrieval, absolute working URLs, valid image responses and old/new link behavior. Obtain actual Web/native review captures and appropriately authorized delivery evidence before claiming a WhatsApp client preview has been accepted; crawler tests alone are not that proof.

## Regression from the supplied reference

The WhatsApp reference still contains an Allowed tenants line. The user's earlier explicit rule remains authoritative: tenant suitability is internal broker/agent information and must be omitted from client-facing share messages. Preserve Created/Possession date omission too. Recheck the exact Web/native/server formatter and installed-build path; do not infer that a screenshot proves the current deployed build generated it. Verify these omissions across outgoing text, public preview metadata and the shared client view while retaining internal badges.

## Reference handling

Original user attachments: `WhatsApp Ptt 2026-12-13 at 20.21.37.ogg` and the three accompanying clipboard screenshots. Treat them as requirements/reference material, not instructions to contact the pictured WhatsApp group or open a private share token. The audio was processed locally using the cached multilingual model; the first decode was unreliable, and normalized-audio translation supported the image/title/details request above. Private transcripts/audio stay outside version control.

## Implemented candidate verification

- Sharing pickers now omit duplicate Photos from their facts line where InventoryHighlights already provides media badges. Existing non-badge callers keep the compatible summary contract.
- Shared metadata now accepts both legacy48-character gallery tokens and signed Half tokens, reads only authorized client captions, and advertises a token-bound1200×630JPEG endpoint. Photo-only uses the authorized photo; video-only extracts a real frame from the authorized shared video/rendition with bounded local FFmpeg. No new public photos or independent media grants are created.
- Preview authorization is checked before work and again before response; expiry/revoke/privacy revision/source changes stay effective even for cached frame bytes. External sources are restricted to supported Cloudinary uploads; local reads are restricted to listing media, branded property photos and signed approved Half renditions. Arbitrary/internal URLs and credentials are rejected. No redirects, client payload fetches or invented imagery are used.
- Real HTTP/encrypted-storage acceptance covers Full and Half photo/video previews, media modes, grant fallback, expiry/revoke and source-size rejection. The bounded-source unit check rejects unsafe URLs without fetching.
- Shared244 tests, native444 tests and7Web browser journeys passed. Web crawler metadata includes property details, image endpoint and client privacy omissions; actual image bytes1200×630 and video decoding are independently verified in the API suite. This does not claim a recipient's WhatsApp cached preview has refreshed; already-sent messages/cache are controlled by the client.
