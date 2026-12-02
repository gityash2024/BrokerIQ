# Restored furnishing step

The client video and accompanying voice note identify the missing Furnished / Semi Furnished choice after choosing a sector. Available inventory now follows Transaction → Sector → Furnishing → Properties on Web and Android. Only furnishing values present in the selected scope are offered, with scoped counts.

The existing folderFurnishing query field is reused. Search, custom folders, Survey, Rented out, permissions, organization boundaries and the legacy month/type view retain their existing behavior. Back and breadcrumbs return through the added step. Add property inherits the selected furnishing using the existing form defaults.

Validation: inventory folders API suite 18/18 tests; mobile suite 193/193; shared suite 121/121; workspace typecheck passed. Chrome DevTools inspected the restored folders and matching properties at desktop and 390px, including parent navigation and zero page overflow. QA Android emulator loaded the current source against an isolated database copy and displayed the restored folders and scoped counts. No production record, message, KYC decision or reminder was changed for these checks.

This is an intentional navigation/query change beyond the UI-only contract comparison recorded separately in contract-audit.json. No schema migration is required.
