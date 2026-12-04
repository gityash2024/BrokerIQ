---
name: "BrokerIQ Web"
description: "Original BrokerIQ purple, indigo, lavender and saffron identity with compact Montserrat workspaces."
colors:
  primary: "#4F46E5"
  on-primary: "#FFFFFF"
  brand-control: "#4F46E5"
  brand-text: "#4338CA"
  selected-text: "#4338CA"
  brand-soft: "#EEF2FF"
  brand-soft-strong: "#E0E7FF"
  canvas: "#F7F8FC"
  surface: "#FFFFFF"
  surface-secondary: "#F1F3F9"
  line: "#E4E7F0"
  ink: "#0F172A"
  muted: "#475569"
  subtle: "#64748B"
  public-deep: "#1E1B4B"
  on-public: "#FFFFFF"
  dark-canvas: "#080B16"
  dark-surface: "#0F1424"
  dark-surface-secondary: "#161D31"
  dark-line: "#232B43"
  dark-ink: "#E8ECF6"
  dark-muted: "#A3ADC4"
  dark-subtle: "#9AA8C0"
  dark-brand-text: "#A5B4FC"
  primary-hover: "#4338CA"
  accent: "#F59E0B"
typography:
  headline:
    fontFamily: "Montserrat, Noto Sans Devanagari, sans-serif"
    fontWeight: 500
    letterSpacing: "-0.035em"
  body:
    fontFamily: "Montserrat, Noto Sans Devanagari, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.65
  title:
    fontFamily: "Montserrat, Noto Sans Devanagari, sans-serif"
    fontSize: "21px"
    fontWeight: 500
    lineHeight: 1.25
  caption:
    fontFamily: "Montserrat, Noto Sans Devanagari, sans-serif"
    fontSize: "14px"
    fontWeight: 500
  emphasis:
    fontFamily: "Montserrat, Noto Sans Devanagari, sans-serif"
    fontWeight: 600
  metric:
    fontFamily: "Montserrat, Noto Sans Devanagari, sans-serif"
    fontSize: "28px"
    fontWeight: 500
    lineHeight: 1.2
rounded:
  control: "8px"
  field: "8px"
  chip: "7px"
  card: "12px"
  sheet: "16px"
  row: "0px"
spacing:
  unit: "4px"
  compact: "8px"
  group: "12px"
  section: "16px"
  gutter: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
    height: "36px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    height: "40px"
  navigation:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    width: "72px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    rounded: "{rounded.chip}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
  metric:
    backgroundColor: "{colors.surface}"
    padding: "16px"
  public-hero:
    backgroundColor: "{colors.public-deep}"
    textColor: "{colors.on-public}"
    rounded: "{rounded.sheet}"
    padding: "32px 36px"
  public-footer:
    backgroundColor: "{colors.public-deep}"
    textColor: "{colors.on-public}"
  navigation-expanded:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    width: "248px"
  inventory-refinements:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    width: "264px"
    padding: "20px"
  product-tour:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
---

# Design System: BrokerIQ Web

## Overview

**Creative North Star: "BrokerIQ identity, clearer workspaces"**

Retain BrokerIQ's original purple, indigo, lavender and saffron identity while replacing the layout and interaction presentation with a compact, readable workspace. Actual Montserrat typography, revised icon treatment and a new conceptual architectural illustration support the redesign. Colour replacement is outside the latest brief.

This document records current source in `src/app/globals.css`, `src/app/workspace-redesign.css`, `src/app/property-fonts.css`, shared UI, inventory explorer and the public landing package. The latest layout is a structural recomposition; captures from its earlier layout are historical evidence. Existing BrokerIQ sections, content, routes, permissions, flows and data contracts remain binding. Source now also includes module-specific Team, Settings, CMS, Inbox, Owner, dashboard and Leads refinements; their latest review is separate from earlier screen sweeps. Earlier green and orange proposals are obsolete. Source extraction does not certify current rendered or interaction acceptance.

**Key Characteristics:**
- Original BrokerIQ indigo and lavender surfaces with saffron accents.
- Montserrat typography and compact data hierarchy.
- Themed navigation, light rules and dense responsive workspaces.
- Distinct public discovery and operational compositions.
- Conceptual imagery clearly separated from real listing data.

## Colors

The original theme is authoritative. Web and native adapters retain their exact platform values rather than being silently normalised.

### Primary
- **BrokerIQ indigo** (`primary`): the current solid workspace/public primary action fill.
- **Purple control tone** (`brand-control`): the restored Web brand 600 value; it matches the current solid workspace primary fill.
- **Deep indigo text** (`brand-text`, `selected-text`): readable links and selected navigation roles.
- **Pale lavender** (`brand-soft`, `brand-soft-strong`): original brand50/100 selected and supporting surfaces.
- Primary action labels and icons use the white on-primary role.

### Secondary
- **Saffron** (`accent`): the existing BrokerIQ accent and related semantic treatment. It does not replace the primary action identity.

### Neutral
- **Cool paper canvas**, **white surface**, **cool supporting surface** and **light line** retain the original page hierarchy.
- **Ink**, **muted** and **subtle** serve content hierarchy.
- Dark page roles retain the original navy surfaces and pale text. Navigation uses the current surface/foreground context in both themes; it is not the superseded forest or charcoal rail.
- **Deep public indigo** (`public-deep`) anchors the inset public hero, CTA, footer and auth story.

**The Identity Rule.** Keep the original BrokerIQ palette and theme preferences; improve hierarchy through layout, type, icons and spacing rather than a new brand colour scheme.

## Typography

Actual Montserrat is self-hosted as a variable WOFF2 in `src/app/fonts/montserrat`. Legacy `--font-inter` and `--font-jakarta` aliases now resolve to Montserrat; their names do not identify the visible face. Noto Sans Devanagari and the existing script fallback remain available.

- Body paragraphs use regular (400), size (17px) and comfortable leading.
- Public hero introduction uses (18px) with line height (1.75).
- Navigation and headings use medium (500); buttons and emphasis use semibold (600).
- Workspace section headings use (21px), subordinate headings (18px), desktop navigation (14px).
- Data labels and controls retain their compact scale; desktop table content uses (14px), table headers (13px).
- Dashboard values use the metric role and reduce to (25px) on narrow screens. Metrics and tables retain tabular figures.

## Layout

Desktop workspaces use a collapsed (72px) navigation rail from (1024px). Hover or keyboard focus within the rail expands it to (248px) as an overlay. Main content keeps its (72px) left reservation, so expansion does not shift the working list. Collapsed navigation retains its icons and accessible controls; labels, child navigation and account details appear in the expanded state. Narrow screens retain the existing drawer. The main content maximum remains (1800px), and the top bar minimum height remains (64px).

Inventory is a two-part explorer. On desktop, a (264px) refinement panel sits beside the results workspace, with status controls, search, breadcrumb/context, counts and folder rows on the right. Refinements narrow to (232px) below (1200px). Below (768px), the workbench stacks and refinement fields form two columns where practical. Folder rows use a leading icon, folder name, right-aligned property count and destination chevron. The existing queries, handlers, filter values and destinations remain authoritative.

Dashboard metrics retain two columns on narrow screens and four from (768px). Inventory sections occupy one horizontal row; the new explorer uses a flat underline selection rather than the earlier filled track. Tables keep dense spacing and local overflow regions. Coarse-pointer shared controls retain their existing minimum target rules.

The landing page now has one stylesheet and a compact deep-indigo hero with a concise two-line headline. Desktop art is (330px) tall with hero padding (32px 36px), producing the intended compact, roughly (394px) desktop composition rather than the former oversized banner. The headline caps at (50px). Conceptual architecture is displayed without the former sticker/caption framing. Four compact portal choices follow; repeated release timestamps live in one Release information disclosure.

Four brief workflow summaries lead directly into the Product Tour. It offers four role/experience tabs and screen selection over the ten existing actual UI images. Arrow keys, Home and End change the selected role tab and focus; selecting a role resets its screen selection. At phone widths, all four role tabs form a two-by-two grid and screen choices stack. Portal choices retain two columns on ordinary phones, collapsing to one only below (360px). Remaining BrokerIQ capability, Android, support, FAQ and footer sections stay present.

**The Platform Purpose Rule.** Use a dense operational workspace for records and administration while public discovery and authentication retain their own composition and purpose.

## Elevation & Depth

Workspace cards and auth forms are flat at rest. The desktop rail gains a restrained overlay shadow only while expanded; its transition is removed for reduced motion. Borders, spacing and supporting surfaces establish grouping. Dialogs retain their neutral modal shadow and overlay to establish a separate interaction layer. Shared source still defines original purple action-gradient tokens; the current scoped primary action presentation is solid indigo. Existing reduced-motion handling remains in place.

## Shapes

Use the recorded compact control, field and card corners. Workspace headings remain flat rather than decorative banners. Hero and dialogs use the larger sheet corner. Round avatars, switches and status badges keep their existing component geometry.

## Components

### Buttons
Primary actions use the indigo/white pair with a deeper indigo hover. Secondary actions use the themed surface, foreground and border. Existing loading, disabled, permission and link behaviour stays owned by the shared component.

### Inputs / Fields
Fields use a themed surface, line border, compact corners and brand focus treatment. Placeholder text uses the subtle role. Date, budget and area fields retain their specialised entry and validation behaviour.

### Chips / Tabs
Chips retain explicit selected state. Inventory sections stay in one scrollable row. Inside the explorer, the tab row is flat with a bottom rule and selected underline; shared tabs elsewhere can retain their supporting track.

### Cards / Data Grids
Cards are bounded or separated by light rules with restrained corners and no workspace resting shadow. Dashboard metrics share a contiguous grid; labels, values, definitions and destinations remain distinct. Real values continue to come from existing data.

### Navigation / Icons
The themed desktop rail is collapsed at rest and expands on hover/focus without moving main content. The drawer remains the narrow-screen navigation. Selected navigation retains lavender/indigo in light mode and pale indigo treatment in dark mode. Labels, icon treatment, notification state and permission gates continue to map to existing destinations.

### Inventory Explorer
Refinements are separated from status/search and folder results. Flat folder rows replace detached folder cards in this view. Preserve existing filter state, record counts, selection, bulk actions and navigation callbacks; the split composition is presentation, not new inventory logic.

### Product Tour / Portal Choices
The four compact portal entry points retain their existing destinations. The header workspace CTA is labelled Broker. The Product Tour is a real role-tab/screen-selector component over the existing UI image set, not a wall of screenshots. Existing full-size links, captions, aria-selected/aria-pressed state and keyboard role-tab behaviour remain discoverable. Release timestamps appear once in the separate disclosure rather than inside every portal card.

### Team / Leads Disclosures
At widths below (1024px), Team performance and secondary roster filters use explicit disclosures. Roster controls use an actual grid: on phone, search spans the full row, Role and More filters occupy two columns, and count/export controls sit on a separate row. Expanded secondary filters use two phone columns and three tablet columns. The roster remains a locally scrolling table with its existing columns and controls rather than widening the whole page. Leads record-date refinements use a disclosure that remains open when relevant filter values are present; existing date fields, route-state persistence and clear actions remain unchanged.

### Settings / CMS Records
Firm Settings uses a compact empty cover area of (64px), preserving the existing upload/change action and the larger actual-cover presentation. CMS table headings remain short and nonwrapping within local record-table overflow. Phone record cards render the primary custom identity once in a semantic heading, including its existing name/key presentation. That same identity column is omitted from the definition list; the key, other fields and actions remain available rather than being discarded to avoid duplication.

### Inbox / Owner / Dashboards
Inbox has a bounded workspace and four-channel navigation; conversation and thread areas retain their existing scroll and channel behaviours. Owner pages use an app bar, compact search and property-record groups with existing forms/actions. Dashboard metrics remain flat, with reporting controls grouped separately. These are module compositions, not a licence to change permissions or data handling.

### Public Hero / Conceptual Imagery
The hero uses `public-deep` and the new asset `/product/brokeriq-property-workspace-v2.webp`, sourced from `public/product/brokeriq-property-workspace-v2.webp`. Its alt text identifies a conceptual Gurugram architectural illustration, not an actual listed property. It must not become listing evidence, customer proof or fabricated inventory. Existing photographs and logo assets retain their identity.

### Loading / Dialogs
Web loading uses a CSS spinner and the existing request-progress track with progressbar semantics and reduced-motion handling. Shared dialogs retain their bounded surface, supporting header/footer, scrollable body and existing focus/close semantics.

## Do's and Don'ts

### Do:
- **Do** retain the original BrokerIQ purple, indigo, lavender and saffron colours.
- **Do** use actual self-hosted Montserrat weights 400, 500 and 600.
- **Do** improve compact layout, type hierarchy and icon clarity while preserving actions.
- **Do** label generated architecture as conceptual and separate it from actual listings.
- **Do** distinguish source coverage from rendered and interaction verification.

### Don't:
- **Don't** restore the superseded green or orange identity proposals.
- **Don't** copy factual content from an unrelated visual reference.
- **Don't** alter routes, permissions, drafts, data or API behaviour through presentation changes.
- **Don't** turn every operating group into a large floating card.

## Approved identity and reflow — 4 December 2026
The latest supplied purple house/chart/orange-swoosh reference supersedes the old house/sun mark; see ../../docs/brand/README.md. Desktop navigation expands from 72px to 248px and reserves the same width for header/content, with matching 180ms transitions and no reduced-motion transition. Initial data loading uses structured skeletons; background requests use a non-interactive top edge indicator. The product landing leads with real concealed Web/native interface proof and retains all portal/support/legal/download paths.

## Reference-led workspace hierarchy and Inbox — 4 December 2026

The supplied mobile composition and WhatsApp Web screenshot guide hierarchy, bounded panes and visible actions, not factual content or brand replacement. Workspace headers use a compact semantic icon, a restrained lavender-to-surface background and existing title/subtitle/actions. Compact form headings use a lavender supporting surface. Desktop Inbox uses a 340px conversation list (380px on expanded desktop) and a flexible message pane; each pane owns its scroll area. Below 768px, list and conversation use one pane with Back. Message auto-scroll changes only the message container and respects reading older history. WhatsApp connection details can expand without consuming the whole list. The same Assistant moves into the app bar while Inbox is open, keeping Send unobstructed. Four channels, private folders, drafts, provider semantics, read receipts, deletion confirmation and permissions retain their existing contracts.
