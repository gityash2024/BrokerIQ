# Team & Agents — next module

Status: **source audit started after Owners & Leases Build139 deployment**. No Team release, render acceptance, or device acceptance is claimed yet.

Scope includes the Broker Admin Team & Agents workspace, member detail and permissions, invitations, KYC links, chat access, role changes, assignment and performance records, time logging, and the authorized native mobile team surfaces.

The first review targets are the client-reported role-badge overflow, long member names and emails forcing card content outside its bounds, oversized calling and messaging controls, full-width Performance & location controls, and clipped horizontal separators. Compact cards must preserve role, KYC status, activity totals, location state, actions, and existing navigation.

Before implementation, audit the existing Team API contracts, firm and delegated permissions, role transitions, invitation expiry and cancellation, KYC links, chat-access toggles, location privacy, drafts, and export paths. Reuse existing entities and endpoints. Preserve every existing action and record scope.

The module cycle will cover Web and native source inventory, actual list/detail/invite/permission renders, role and permission actions, loading/empty/error/offline states, responsive layout checks, regression tests, signed build verification, landing-page history update, and deployment only after the final review gate.
