# BrokerIQ manuals

The two copy files each contain Hindi and English editions. The renderer produces four A4 PDFs with linked contents and embedded BrokerIQ fonts. The supplied 12-page SoftLogic brochure informed the cover, section hierarchy, number markers and screenshot layout. The manuals use BrokerIQ product text and assets.

Use Python with ReportLab 4.4 or later and uharfbuzz for Devanagari shaping. Pass the release manifest for the intended version.

```sh
python3 ops/render-user-guides.py --release /path/to/release.json --output output/pdf --draft
```

Add `--captures /path/to/captures.json` for captured UI. The manifest is keyed by `broker/inventory`, `super-admin/records` and the other role/chapter IDs in the copy. Each entry contains `path`, `sha256`, `commit`, `privateDataMasked`, `surface` and `capturedAtIst`. Review the crop against the underlying role, source identity and private fields before setting the privacy flag. Keep unredacted source captures outside Git. Mobile captures must come from the matching release commit using the controlled QA capture build. The final renderer requires a reviewed capture for every chapter. Use `--draft` for work in progress with partial coverage.

Build 61 adds a reviewed workflow supplement without relabelling core Build 57 screenshots. Reproduce from the four PDFs at commit 8f716dd5f1972786ce83285b82033d2ba97621fa using `ops/append-guide-updates.py --base-dir /path/to/base-pdfs --output /path/to/guides`.

## Current UI edition — 03 December 2026

The public PDFs now use `ops/render-current-ui-guides.py` and the current bilingual chapter copy. This renderer verifies the reviewed gallery asset checksums in `docs/ui-redesign-20261203/GALLERY-PROVENANCE.json`, uses actual current UI illustrations with private identity values concealed, and embeds Montserrat for English plus the existing Devanagari font for Hindi. It does not assign an unbuilt APK version to an illustration. Download identity remains the signed release manifest's responsibility.

Run with ReportLab, Pillow, uharfbuzz and pypdf available. Output paths remain the existing four public PDF links. All 42 generated pages were rendered and inspected. The older Build 57/61 workflows above are historical reproduction instructions, not the current public edition.
