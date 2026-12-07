# Timed sector delegation — local Web review packet

Scope: review this new Web extension at 1280×800 and 390×844 in English. Native source and component tests exist, but browser captures are not native acceptance. Localization, native device captures, the individual Half/Full flow, foundation previews and overall release remain pending.

THESIS: A Broker Admin delegates a fixed snapshot of current Pending survey properties to active firm agents for a reviewed time window. Sector delegation is always Full; viewing and editing are independent. No permanent assignment or status change.

OWN-WORLD: Inherit BrokerIQ's existing purple/indigo/neutral surfaces, Montserrat and shared controls. Compact, labelled operational form, 44px Web targets; preserve the incumbent system and DESIGN files. This is an ordinary code-led extension, not a new visual world or comp-led page.

STORY: Pending sector folder → Delegate sector → choose agents, hours/days and optional detail editing → refresh and review actual count, recipients, permissions and exact server expiry → explicit confirmation. Current grants can be extended or revoked separately. Folder opening stays separate. Future properties are excluded; other grants survive.

FIRST VIEWPORT: The focused dialog presents sector context, labels, current count and agent selection. Review shows properties, scope, agents, Full/view-or-edit permissions, duration and signed expiry, with Back and Confirm. At narrow width content wraps, scrolls where needed and both actions remain reachable.

FORM: Existing Dialog and input/button primitives. No identity change or generated property assets. Duration 1–168 hours / 1–7 days, default 12 hours. Signed review valid five minutes; stale inventory or eligibility requires a new review. Active grants display recipient, count and expiry. Source files use server-authoritative permissions and preserve the legacy sector record scope.

Required captures: sector-web-selection.png, sector-web-review.png, sector-mobile-browser-review.png, relative to this file. Controlled fixtures in a new loopback-only test database; never staging records. Native UI is outside this capture verdict.

Observed actions on local candidate: open Pending folder delegation; convert days to hours; fresh review; confirm with signed token and exact returned expiry; extend; revoke and observe no active grants. API integration and native component evidence are separate text files here. Overall release status is NOT READY.
