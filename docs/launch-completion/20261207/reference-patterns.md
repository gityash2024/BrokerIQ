# Whole-product reference and migration audit

## Evidence boundary

The two latest same-screen Web/native images define the replacement visual system. Earlier BrokerIQ screenshots show workflows, data density and failure states; their rejected visual structure must not be restored. Competitor screenshots contribute familiar interaction patterns, not their logos, personal content, commercial claims or literal product features.

All 89 original JPEG files exist in the supplied screenshots directory. `reference-patterns.json` inventories every file; its `F01`–`F89` keys are filename inventory keys, not original attachment order. Only explicit user attachments47–89 have been bound to original reference IDs. The 46 earlier attachment IDs still require their original ordered manifest; guessing lexical order would mis-map them. All 46 earlier files were inspected locally, and the later 43 images were reviewed from the supplied conversation attachments. Each file records its inspection source. No target BrokerIQ screen is marked verified by this audit.

## Reference → pattern → product use

| Pattern | Reference evidence | Composition/interaction to carry forward | Applicable modules |
|---|---|---|---|
| P01 | Latest Web direction + earlier Super Admin drawer | Persistent dark-indigo desktop shell; clear selected destination; searchable grouped modules; explicit compact-width drawer. | Every Web workspace; native destination/rail adaptation, never copied desktop sidebar. |
| P02 | Latest Web/native property direction;11.30.29/.30/.31 | Integrated summary/media, semantic related actions, organized editor and review summaries. | Inventory/Sharing, owner properties, marketplace listing/project detail. |
| P03 | 11.17.04 variants;11.23.17/.18; Flipkart categories | Scope-aware folder/search/count tabs; filter sheet/pane with stable Apply/Reset and no nested-sheet trap. | Survey/Inventory/Directory, Leads/Requirements, customer search, reports/queues. |
| P04 | 11.17.01/.02(1)/.03;11.30.27; attachment89 | Readable conversation list/thread, source context, real attachment preview, composer and keyboard-safe tools. | Inbox/website chat/WhatsApp, customer/support conversations; drafts remain scoped. |
| P05 | 11.20.29 variants/.30 | Scrollable stage trail, contextual timeline, source-linked expansion and searchable assignment. | Lead detail, deal/case/activity history and assignment approval. |
| P06 | 11.17.06(1) | Clear main scan/PDF choice, source/destination review, bounded long-running upload/progress. | Capture/OCR/import review; independent imports and resumable uploads preserved. |
| P07 | 11.17.07;11.20.32/.33; account/category references | Grouped searchable tools, role/workspace switch and contextual settings rows. | Work/Tools hub, Super Admin, team/permissions/settings/integrations/coming-soon entries. |
| P08 | 11.23.16; rental home63–65 | Task-first home with meaningful pending/empty states and useful shortcuts. | Broker/Agent Today, owner/customer rental home, Moderator/Support queue. |
| P09 | 11.17.06; AI onboarding66 | Focused spotlight/tour with visible target, skip/replay and route/scroll awareness. | Role/module tours and setup onboarding; retain real control targeting. |
| P10 | 11.17.05(1) | Compact review actions, explicit status, private document/liveness previews and history; destructive action separated. | KYC/tenant verification, moderation, agreement evidence and administrative approvals. |
| P11 | Rental52/55–59/61–65; payments77 | Clear bills/receipt/history/lease/status grouping and authoritative payment state. | Owners/Leases, Rent tracker, Invoices/Token, inspections/move-out and billing. |
| P12 | Support54; issue empty60; move-out52 | Actionable help methods and request lifecycle with clear primary action, rules and status. | Maintenance/support/issues, services/move-out, KYC review, vendor coordination. |
| P13 | Flipkart Play49; Instagram79–82; LinkedIn feeds87 | Media-first visual hierarchy with compact contextual actions, progress and honest availability. | Property gallery/video visits, approved social drafts, public listing/project media; not a social-network clone. |
| P14 | Discovery50–51; Swiggy/Zomato68/71–72/76/78; jobs84/88 | Location/search first, categorical browsing, filter chips, saved/recent/reorder equivalents. | Marketplace/customer discovery, locality/commute/flatmates/services, inventory and projects. |
| P15 | Account48/67/80; rental59 | Strong identity/member context and grouped relevant account actions. | Account/Profile, owner/customer workspace, Team/member/public visiting card and plans. |
| P16 | Assistant11.17.04(2)/.05; AI66/70/73–75;89 | Persistent composer; concise tool/action result; actual loading/failure/retry; confirmation before writes. | BrokerIQ AI, search helpers, campaign/social extraction and Inbox suggestions. |
| P17 | 11.20.31(1);53/73–75 | Skeleton follows actual rows/cards/forms, background refresh preserves content, setup/empty/error differ. | Every module and native/Web async surface. |
| P18 | Property47; lead11.20.30; LinkedIn share85 | Contextual action sheet/share popup; copy/native share preview; destructive action separated. | Single/multi-property sharing, comparison/shortlist/PDF, invites/QR, media review and record actions. |
| P19 | LinkedIn notification86; unread Inbox | Grouped event feed, severity, unread state, short permitted preview and correct deep link. | Notifications, assignment/emergency/payment approval, website push and audit history. |
| P20 | LinkedIn network83 | Invitation/partner status, concise relationship context and clear accept/connect next action. | Team/firm invitations, Co-broking partners and Invite Friends. |

## Source roots and why changing tokens is insufficient

Current source inventory: 230 Web app TSX files, 110 mobile app TSX files and 8 Connect Kotlin files. Counts are structural inventory, not UI verification.

| Source seam | Foundation reach | Explicit work still required |
|---|---|---|
| `apps/web/src/components/panel/shell.tsx`, `src/app/globals.css`, `workspace-redesign.css`, `property-fonts.css`, `layout.tsx` | Web panel shell, typography, tokens and common primitives | Each page still chooses layout, data grouping, summary/detail panes, primary actions and empty/error behavior. A dark sidebar does not redesign Lead Detail or Inbox. |
| `apps/web/src/components/ui/*`, `components/broker/launch/*` | Common controls plus reusable broker flows | Review actual forms, tabs, data tables/cards, filter panels, private media dialogs and nested-sheet/modal placement. |
| `apps/web/src/components/site/*`, `app/(site)`, `app/account`, `app/user`, `app/owner`, `apps/landing` | Public/customer/owner/marketing experiences with separate compositions | Broker PanelShell changes do not migrate search/results/maps, property pages, user/rental/account screens, public links or the landing page. |
| `apps/web/src/app/admin` and `src/app/broker` | Super Admin and firm workflow routes | Check every permitted module, role scope and authoritative approval action; do not expose hidden tools through visual changes. |
| `apps/mobile/src/lib/theme.ts`, `src/ui/index.tsx`, `src/launch/screen.tsx`, `src/components/workspace-heading.tsx`, `app/_layout.tsx` | Native type/color/controls/sheets and shared shell | Root primitives cannot replace screen-specific giant stacks, action hierarchy, metadata rows, filter sheets, media headers or keyboard layout. |
| `apps/mobile/app/(broker)`, `(user)`, native detail/editor routes and `src/launch/*` | Phone navigation and actual routed tasks | Migrate the110 route files by workflow, including customer/owner, local drafts, media/camera/scan/import and expanded-width panes. |
| `apps/connect/app/src/main/java/com/brokeriq/connect/ConnectDesign.kt`, `MainActivity.kt`, `ConnectDialer.kt` | Separate Compose theme, setup/history/sync and live calling | React Native tokens have no effect here. Redesign Compose surfaces separately while retaining permission/consent, call controls, recording folder and sync state. |
| `packages/shared/src/modules.ts`, `workspace-navigation.ts`, `design.ts` | Module registry, role/destination contracts and shared design values | This is routing/token infrastructure, not render evidence; preserve permissions and validate every destination on both clients. |

## 45-module migration checklist

For every row below: inspect all relevant Web/native routes and roles → recompose using the new design → verify actual actions and loading/empty/error/setup/offline/privacy states → capture small phone, expanded layout and desktop → check dark/large text/representative long locale/Urdu RTL → obtain user approval for that exact revision → deploy pinned release/live smoke/update truthful release information. A future module remains unavailable until its actual behavior exists.

| Registry module | Screen-specific acceptance beyond shared styling |
|---|---|
| `consumer` — User marketplace • ग्राहक पोर्टल | Search/results/map, listing detail, saved/enquiries/messages, account/workspace switch, real publication and empty states. |
| `today` — Today • आज का काम | Actionable overdue/visit/approval queue first; role-specific quick actions, scoped metrics, pending tasks and meaningful empty state. |
| `directory` — Area Directory • क्षेत्र निर्देशिका | Locality/sector browser, property counts, filters, detail map and selected-record context. |
| `inventory` — Inventory • इन्वेंटरी | Folder/list/table variants, filters, sector snapshot flow, property summary/media, editor, Half/Full review, owner/actions and audit. |
| `leads` — Leads & Requirements • लीड्स | Identity/contact strip, inline stage trail, searchable assignment, timeline/tasks/shortlist/AI tabs, source navigation and action sheets. |
| `inbox` — Inbox • इनबॉक्स | Channel/search/folder/filter list plus thread; real media previews, keyboard-safe composer, attachment/voice/AI tools and handoff. |
| `automation` — Automation & Housing • ऑटोमेशन | Provider/setup/configuration versus runtime/error states, scoped jobs/status and confirmation. |
| `deals` — Deals & invoices | Deal lifecycle and linked records; invoice editor/PDF, verified partial payments, outstanding and audited correction. |
| `team` — Team & agents | Member list/profile/invite, delegated team scope, permission editor and confirmation. |
| `kyc` — KYC Verification | Compact review queue, protected document/video previews, history, decision reasons and separated destructive action. |
| `time_logging` — Time Logging • समय ट्रैकिंग | Duty/shift status, punch/attendance/location, history and offline/server-confirmed feedback. |
| `broker_referrals` — Invite other broker firms | Firm invite/code/expiry/caps, joined status, resend/revoke and independent-workspace explanation. |
| `billing` — Billing & subscriptions | Plan comparison, entitlements/usage/trial, invoices/status, dated manual grants, pending test-checkout state. |
| `reports` — Analytics & reports | Scoped filter bar, charts/tables, source drilldown, accurate totals, export and no-data state. |
| `owners` — Owners & leases | Owner/property/unit/tenant navigation, lease terms/history, maintenance/utilities/move-out/settlement dashboards. |
| `assistant` — AI assistant | Conversation/tool result hierarchy, voice input, working/retry/provider-unavailable states and editable action approval. |
| `legacy_ai` — Legacy AI tools | Existing caller destination, editable result preview and preserved save/approval path. |
| `marketplace` — Future marketplace extensions | Owner submission/review/publication, discovery/maps/search, enquiry-to-lead/visit, saved searches and shortlist. |
| `campaigns` — Campaigns | Listing/audience/content/channel steps, budget/approval, schedule/pause/cancel/delivery and opt-out states. |
| `cobroking` — Co-broking network | Partner directory/duty, offers with countdown, dispatch map, assignment/proof/outcome, dispute and payout ledger. |
| `social_autopost` — Social publishing | Brand/channel scope, media draft/preview/calendar, approve/publish/retry/cancel and integration setup. |
| `legacy` — Other future workflows | Each promised route/action has one owning module; remove dead headings while preserving supported workflows. |
| `tenant_requirements` — Tenant requirements | Requirement list/form/detail, filters, matching explanations, shortlist and authorized share. |
| `slot_booking` — Visit slot booking | Available times/calendar, agent/client invitation, request/confirm/reschedule/cancel and stale-slot feedback. |
| `visit_tokens` — Token record | Token/proof input and pending/verified/refunded status with clear authorized confirmation. |
| `locality_reviews` — Locality reviews | Ratings/comment form, edit/resubmit/report and moderation versus public verification labels. |
| `commute` — Near my office | Office location/preferences, results/map, commute basis and missing-coordinate state. |
| `flatmates` — Flatmates | Profile/preferences/match reasons, requests/accept/decline/pause/report with pre-accept contact masking. |
| `rent_agreement` — Rent agreement | Prefilled terms/parties, version review, PDF/signing state and completed-version history. |
| `move_in_services` — Move-in services | Vendor scope, request/quote/accept/slot/progress/completion/support with changed-quote reapproval. |
| `whatsapp_bot` — WhatsApp search bot | Search/pagination, shortlist/alerts/visit/handoff/STOP state and firm-public scope. |
| `photo_branding` — Photo watermark & enhance | Original versus variant preview, batch/crop/rotate/enhance/watermark controls and explicit save. |
| `visiting_card` — Digital visiting card | Approved public identity/areas/contact actions, card/microsite/QR/VCF preview and deactivate. |
| `comparison_pdf` — Comparison PDF | Two-to-five real records/photos/facts/order, branding, preview and expiring permitted share. |
| `broker_reports` — Reports export | Filtered export scope/locale, progress/failure/download and audit; no unpermitted fields. |
| `owner_reports` — Owner report link | Property-specific views/enquiries/visits/publication, masked contacts and authenticated expiry/revoke. |
| `rent_tracker` — Rent reminders & receipts | Bills/receipts/history, pending proof/partial amounts/arrears, verified receipt and reminders. |
| `inspections` — Move-in/out checklist | Room/item photo/meter/key checklist, before/after, deductions, confirmations and dispute/version state. |
| `fair_rent` — Fair rent estimator | Actual comparable sample count, range/median/locality basis, filters and insufficient-data state. |
| `video_visits` — Video visits | Schedule/invites/reminders/link/join, reschedule/cancel and outcome with provider compatibility. |
| `agreement_esign` — Agreement OTP-sign | Identity/consent/OTP/signature evidence/version/hash, invitation status and explicit verification boundary. |
| `compare_shortlist` — Compare & shared shortlist | Two-to-four interactive compare, saved list, permitted family/client share and revoke/availability. |
| `web_push` — Website push notifications | Consent/preferences/account-scoped subscription state, relevant deep links and switch/logout feedback. |
| `referrals` — Invite friends | Personal link/code/share, attribution/recognition, signup status and duplicate/self-referral feedback. |
| `sale_listings` — New projects & advanced sale tools | Project/tower/unit/availability/pricing docs, enquiry/visit/reservation request/Admin confirmation and schedule. |

## Release and coverage gaps

- Original screenshot ledger currently contains 89 unbound `mappedScreens`/render/action arrays. Use the filename inventory to finish those bindings explicitly; retain pending states until actual target evidence exists.
- The latest visual rejection invalidates old UI approval, screenshots and candidate APK acceptance. Backend source/tests can remain useful when unchanged; they cannot certify the redesigned surface.
- The two newest direction images show only one property/Sharing state. They do not by themselves specify every list/editor/dashboard/approval/error state; use the pattern matrix plus product workflow rather than repeatedly reusing that one card arrangement.
- The reference property photo must never become fictional listing evidence. Show real permitted property media or an honest missing-media state. Half-access media still requires Admin privacy approval.
- Fresh Web and native capture/action evidence is still required for each module; public/customer, owner, Super Admin and Connect need their own passes.
- Exact revision approval is a deployment gate, not implied by a plan approval, a screenshot being shown, a test pass or a shared token change. No production mutation/deployment occurred in this audit.
