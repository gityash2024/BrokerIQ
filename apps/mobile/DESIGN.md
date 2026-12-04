---
name: "BrokerIQ Mobile"
description: "Original BrokerIQ purple, indigo, lavender and saffron identity with compact Montserrat workspaces."
colors:
  primary: "#4F20FF"
  on-primary: "#FFFFFF"
  brand-text: "#4F20FF"
  brand-soft: "#EEE9FF"
  canvas: "#FAFAFF"
  surface: "#FFFFFF"
  surface-secondary: "#F1EEFC"
  line: "#E3DFF1"
  ink: "#0F172A"
  muted: "#475569"
  subtle: "#64748B"
  dark-canvas: "#0B0D17"
  dark-surface: "#131626"
  dark-surface-secondary: "#1C2033"
  dark-line: "#272C44"
  dark-ink: "#F1F5F9"
  dark-muted: "#A7B0C4"
  dark-subtle: "#94A3B8"
  dark-brand-text: "#818CF8"
  accent: "#F59E0B"
  dark-accent: "#FBBF24"
typography:
  headline:
    fontFamily: "Montserrat_500Medium"
    fontWeight: 500
    letterSpacing: "-0.4px"
  body:
    fontFamily: "Montserrat_400Regular"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.4285714285714286
  title:
    fontFamily: "Montserrat_500Medium"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1.4
  caption:
    fontFamily: "Montserrat_500Medium"
    fontSize: "12px"
    fontWeight: 500
  emphasis:
    fontFamily: "Montserrat_600SemiBold"
    fontWeight: 600
  metric:
    fontFamily: "Montserrat_500Medium"
    fontSize: "25px"
    fontWeight: 500
    lineHeight: 1.24
  display:
    fontFamily: "Montserrat_500Medium"
    fontSize: "27px"
    fontWeight: 500
    lineHeight: 1.2592592592592593
    letterSpacing: "-0.6px"
rounded:
  control: "9px"
  field: "10px"
  chip: "8px"
  card: "12px"
  sheet: "16px"
  row: "0px"
spacing:
  unit: "4px"
  compact: "8px"
  group: "12px"
  section: "16px"
  gutter: "12px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
    height: "44px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    height: "44px"
  navigation:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
  navigation-rail:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    width: "112px"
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
    padding: "12px"
  inventory-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.row}"
    padding: "12px"
  grouped-form:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
---

# Design System: BrokerIQ Mobile

## Overview

**Creative North Star: "BrokerIQ identity, clearer workspaces"**

Keep the original BrokerIQ purple, indigo, lavender and saffron palette. Redesign Mobile through actual Montserrat typography, compact native record rows, grouped forms, sheets, clearer icons and adaptive navigation. The latest brief preserves colour identity rather than introducing the superseded green or orange systems.

This file extracts current source from the theme, shared UI, screen header, tab bar and inventory components. The new Web hover rail, split inventory workbench and public Product Tour are Web compositions; native navigation and record rows retain their own adaptations. It does not certify phone, tablet, iOS or interaction acceptance. Frontmatter pixel strings represent corresponding React Native logical values for tooling; native font scaling remains active. HTML previews illustrate style and are not device captures.

**Key Characteristics:**
- Original purple actions, lavender support and saffron accent.
- Original light/dark native theme values.
- Locally bundled Montserrat regular, medium and semibold.
- Compact native rows, forms, sheets and reachable controls.
- Adaptive left rail and large-text phone navigation.

## Colors

The original native theme values are retained exactly. They intentionally differ from Web's adapter in several canvas, surface, line and brand values.

### Primary
- **BrokerIQ purple** (`primary`): flat primary fill in both native themes, with white on-primary labels and icons.
- **Native brand text** (`brand-text`): light-theme accent text and focused controls; dark mode uses the pale indigo dark-brand-text role.
- **Pale lavender** (`brand-soft`): light selected surfaces. Dark mode uses the existing translucent indigo supporting fill.

### Secondary
- **Saffron** (`accent`): original light-theme accent. The darker theme retains its existing lighter saffron variant.

### Neutral
- **Native pale canvas**, **white surface**, **lavender supporting surface** and **light line** preserve the original light theme.
- **Ink**, **muted** and **subtle** carry hierarchy.
- Original dark canvas, surfaces, line and text roles remain under the existing system/light/dark preference.
- The current native tab bar uses surface/foreground roles: white in light mode, themed dark surface in dark mode.
- Success, danger, warning, information, WhatsApp and initials-avatar variation retain their existing semantic/provider/identity roles. Existing photos remain unchanged.

**The Identity Rule.** Resolve current native theme roles without replacing the original BrokerIQ palette or inferring that Web values must be identical.

## Typography

The app loads actual TTF assets from `assets/fonts`: `Montserrat-Regular.ttf`, `Montserrat-Medium.ttf` and `Montserrat-SemiBold.ttf`. Theme names are `Montserrat_400Regular`, `Montserrat_500Medium` and `Montserrat_600SemiBold`.

- Workspace body text uses regular (400) at (14) with line height (20); long-form prose retains (17/26).
- Headings and navigation use medium (500); buttons and emphasis use semibold (600).
- Display, h1 and h2 use size/line-height pairs (27/34), (23/29) and (18/24); long-form prose retains 17/26 for readability.
- Titles use (15/21), small text (14/20), compact controls/captions use (12–13/17–19).
- Metrics use (25/31), while compact data labels retain their separate role.
- Preserve localisation, existing script fallback, native font scaling and accessibility labels.

## Layout

Use native app bars, record rows, grouped forms and sheets rather than a miniature desktop site. The shared broker app bar uses the current surface and bottom divider; title content can shrink while actions stay reachable. Inventory folders are flat rows with leading icon and bottom rule. Detailed records retain their existing content and actions.

Below (600) viewport width, navigation has at most five destinations. Additional authorized destinations remain in the labeled More sheet. Phone dock content is 56px, large text 64px, with 10.5px labels on an explicit 14px line height; native system insets are additional. At widths of at least (600), navigation becomes a 112px left rail. Permissions and routes remain unchanged.

Dashboard metrics use two columns inside narrow report panes and four columns only when the measured content pane divided by font scale reaches (650). Additional insights retain their horizontal scroller. Inventory sections use a labeled Views sheet on phones and a horizontal strip at widths of at least (900).

**The Touch-Space Rule.** Native entry and choice rows use a 48dp minimum. Compact buttons and paired fields use a 44dp visual minimum; buttons retain additional hit slop. Font scaling remains active and rows grow for wrapped labels. The Assistant moves into More or the header on editing screens. Chips retain their existing hit slop.

## Elevation & Depth

Flat rows, rules and supporting surfaces create hierarchy. Native navigation has zero shadow opacity and Android elevation. Shared cards retain a very light native shadow and zero elevation; flat rows suppress that shadow. Primary buttons use zero native elevation; secondary actions use the surface and border without a button shadow. Existing sheets and overlays define separate interaction layers.

## Shapes

Shared radius tokens remain (8), (10), (12) and (16). Buttons use local (9) corners, fields (10), cards (12), sheets (16). Folder rows and noncompact metric-grid cells are square edged; compact horizontal insight cells retain their local rounded border. Round avatars and badges remain distinct existing shapes.

## Components

### Buttons
Flat primary buttons use `primary`/`onPrimary`: purple fill and white text/icons in both themes. Icon colour follows the primary foreground. Existing loading, disabled, permissions and callbacks remain intact. Small button text is (13); other sizes use (14). Secondary actions use the current surface and line.

### Inputs / Grouped Forms
Workspace fields use 14px text. NativeFormContext supplies inset label/value rows with a 48dp minimum and full accessibility labels. Paired fields retain compact stacked labels and 44dp inputs; multiline entries retain 72dp minimum. Filters keep their opt-in compact treatment. Focus uses the current brand role; errors use danger. Choice rows open the existing native sheets. Date, budget, area, draft and validation behaviour is preserved.

### Chips / Inventory Sections
Chips and segmented controls retain explicit selected state. Inventory sections open a phone-native Views sheet and use a horizontal strip on expanded layouts rather than wrapping into tiles. Existing permission logic still determines whether a destination can open.

### Record Rows / Containers
Inventory uses an icon-first app-bar action row, compact filters and approximately 72px folder rows with 36–40px icon tiles. Views, folder options and capture variants open native sheets. Ledger records use optional compact thumbnail, price and facts rows with direct contact actions and availability; secondary actions remain in More. Other detailed records retain their media and existing action groups. Shared Card remains for bounded content; native records use their implemented row/group composition.

### Navigation / Icons
Bottom navigation and expanded rail use the current surface. Selected icons sit on the existing lavender/themed brand-soft capsule; labels use foreground/muted roles. Default navigation labels use medium (500) at (10.5), with up to two lines. Role, module and delegated-access logic continues to own visible destinations and unread state.

### Metrics
Grid cells are flat with bottom dividers. Labels, values and destination arrows retain their roles. Additional insights keep fixed-width horizontal cells.

### Loading / Sheets
Local activity indicators retain native ActivityIndicator, progressbar semantics and reduced-motion handling. Global request activity uses a noninteractive two-pixel top line so it never covers the app-bar actions. Sheets retain their native close behaviour, grouped choices and safe-area handling.

## Do's and Don'ts

### Do:
- **Do** retain exact original native theme colours and the primary/onPrimary pair.
- **Do** load actual Montserrat assets and preserve script fallback and font scaling.
- **Do** improve native rows, forms, icons, sheets and adaptive navigation.
- **Do** preserve routes, actions, permissions, drafts and data behaviour.
- **Do** verify phone, expanded width, dark theme and scaled text separately.

### Don't:
- **Don't** restore the superseded green or orange palettes.
- **Don't** shrink touch areas merely to show more records.
- **Don't** change existing business flows through presentation work.
- **Don't** treat HTML previews or source coverage as device acceptance.


### Ambient canvas

The native app may use the low-opacity `assets/backgrounds/brokeriq-dust-v1.webp` texture on exposed canvas only. Surfaces, fields, record rows and navigation remain solid for legibility. Motion is a slow 18-second drift and is disabled for reduced-motion settings or inactive app state.


### Native screen composition

Inventory and All Inventory start with search, current shelf/quick filters and record content. Add and Capture are app-bar icon actions; folder/view/summary controls remain available in the filter sheet. Records use contextual More sheets. Today starts with an actionable work queue; reports use a labeled row on phones and a separate pane on expanded screens. Metrics derive columns from the actual pane width. Property detail reserves intrinsic widths for Share/Edit; Move and archive remain in More. Permissions use expandable module rows and a keyboard-aware fixed submission bar. Inbox uses list/thread panes at expanded widths and the original routed thread on phones.

### Editor Context / Native Menu
Possession date keeps manual entry and a 48dp calendar button beside it; custom folder selection and folder options share one context section. Product features uses 48dp icon/label/chevron rows, small group labels and two columns at effective widths of at least 800. The property detail footer uses system bottom insets and protects Share/Edit widths; Move and Archive remain in More.

### Small Phone Detail Actions
The property footer preserves system bottom insets and uses intrinsic label widths on normal phones. Below effective width320 its Share/Edit controls retain accessible labels and show icons. Assignee and lead-match panels stack below effective width360; the footer uses an opaque themed surface. Existing dates keep their inline accessible clear control rather than adding a full-width action row.

## Approved identity and loading — 4 December 2026
The latest supplied purple house/chart/orange-swoosh reference supersedes the old house/sun mark. Canonical display variants retain the supplied emblem geometry; ImageGen supplies the matching launch background. See ../../docs/brand/README.md. App bars use the close mark crop; adaptive launchers retain safe padding. Loading uses theme-aware rows/forms/metrics/media skeletons, with compact action indicators. Initial and background loading remain distinct. Keep readable solid record surfaces over subtle branded dust and respect reduced motion.

## Compact workspace density — 04 December follow-up

Use14px/20px body text for operating screens; longer reading copy keeps the17px prose variant. Single-line inputs, choices, date controls and normal buttons use44dp minimum height, with intrinsic growth for system text scaling. Cards use12dp padding and8dp field gaps. The app bar is52dp minimum. Related Transaction/Category fields share a row only when effective width after font scaling is at least360dp; smaller/large-text layouts stack them. Safe areas, sticky actions, selected values, access checks, drafts and callbacks are preserved.

## Native form structure follow-up

Workspace screens provide NativeFormContext. Single-column entry controls use compact inset rows with a full accessible label, supporting hints inside the label column and growing height for large text. Choice rows open the existing bottom sheets; paired fields keep lightweight underline treatment. Requirement and team identity controls sit in white grouped surfaces. Forms bound their content width on tablets. Form screens expose the same permission-checked Assistant through More instead of floating over fields or sticky actions. Existing API/save/draft/permission behavior remains authoritative.

## Reference-led workspace finish — 4 December 2026

The supplied three-phone reference guides hierarchy rather than pixel reproduction. Core property, requirement and invitation editors have compact purple task introductions; lavender section headings pair existing titles with Lucide icons. Shared section titles and permission rows carry the same semantic icon treatment. Native app bars stay lean. The background uses restrained purple curves above the existing low-contrast texture, pauses motion in the background and respects reduced motion. Main editor content and save actions center at a 760dp maximum on expanded layouts. Large text remains enabled. Folder options use an explicitly labeled 44dp icon beside the full-width choice, avoiding narrow, vertically broken labels. No submit, permission, draft or navigation contract belongs to these visual components.
