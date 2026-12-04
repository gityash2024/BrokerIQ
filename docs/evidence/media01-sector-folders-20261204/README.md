# MEDIA-01: duplicate sector folder merge

A legacy property value, `Sector sector 46`, created a separate folder after Sector69. Numeric sector prefixes now share one canonical identity for grouping, filtering and drilldown. No property, source value, media, custom-folder assignment or folder definition is deleted or silently rewritten.

The real restored copy now shows one Sector46 folder containing52 properties, preserving the earlier51+1 records. Four selector variants return the same52 property IDs and the furnishing drilldown also totals52. PostgreSQL READ ONLY source checks and GET-only HTTP checks retained the exact inventory snapshot; the legacy stored sector value remains present. CSV export is checked only in the isolated regression database because exporting records audit metadata.

Validation:3 new canonical-sector tests;132 shared tests;19 inventory-folder API regression tests; API typecheck. Four Web views (390/1440, light/dark) show one correctly sorted folder, matching drilldown totals, no overflow and no page errors. Regression fixtures cover padded/repeated aliases, multi-sector selection, cross-firm isolation, CSV, bulk preview, address matching, idempotent legacy sector definitions and unchanged stored rows.

This is local implementation/verification evidence. Final staging release identity and signed-artifact checks are recorded separately after source freeze. Production deployment and user-owned physical-device acceptance are separate.
