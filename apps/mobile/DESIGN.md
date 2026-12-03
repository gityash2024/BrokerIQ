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
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.5294117647058822
  title:
    fontFamily: "Montserrat_500Medium"
    fontSize: "17px"
    fontWeight: 500
    lineHeight: 1.411764705882353
  caption:
    fontFamily: "Montserrat_500Medium"
    fontSize: "13px"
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
    fontSize: "29px"
    fontWeight: 500
    lineHeight: 1.2413793103448276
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
  gutter: "16px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
    height: "48px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
    height: "48px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    height: "48px"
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
    padding: "16px 0"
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

- Body paragraphs use regular (400) at (17) with line height (26).
- Headings and navigation use medium (500); buttons and emphasis use semibold (600).
- Display, h1 and h2 use size/line-height pairs (27/34), (23/29) and (19/25); long-form prose retains 17/26 for readability.
- Titles use (15/21), small text (14/20), compact controls/captions use (12–13/17–19).
- Metrics use (25/31), while compact data labels retain their separate role.
- Preserve localisation, existing script fallback, native font scaling and accessibility labels.

## Layout

Use native app bars, record rows, grouped forms and sheets rather than a miniature desktop site. The shared broker app bar uses the current surface and bottom divider; title content can shrink while actions stay reachable. Inventory folders are flat rows with leading icon and bottom rule. Detailed records retain their existing content and actions.

Below (600) viewport width, navigation is a bottom row. When phone fontScale exceeds (1.15), permitted labels use a two-row layout with (30%) basis, keeping all destinations. The assistant moves above the taller dock. At widths of at least (600), both role layouts put navigation on the left. The current rail is (112) wide with a trailing divider. Ordinary phone tabs use a 56px content region plus the native safe-area inset; rail and large-text tabs use 64–68px. Safe-area padding remains native.

Dashboard metrics use a (50%) basis in compact effective width and (25%) when `width / max(1, fontScale)` reaches (600). Additional insights retain their horizontal scroller. Inventory sections occupy one horizontal ScrollView.

**The Touch-Space Rule.** All interactive controls retain at least 48dp touch space. Visual labels are compact while icon buttons, inputs and notification controls remain 48dp. The assistant is secondary to primary actions. Chips retain their visual height and existing hit slop.

## Elevation & Depth

Flat rows, rules and supporting surfaces create hierarchy. Native navigation has zero shadow opacity and Android elevation. Shared cards retain a very light native shadow and zero elevation; flat rows suppress that shadow. Primary buttons retain their small native shadow/elevation. Existing sheets and overlays define separate interaction layers.

## Shapes

Shared radius tokens remain (8), (10), (12) and (16). Buttons use local (9) corners, fields (10), cards (12), sheets (16). Folder rows and noncompact metric-grid cells are square edged; compact horizontal insight cells retain their local rounded border. Round avatars and badges remain distinct existing shapes.

## Components

### Buttons
Flat primary buttons use `primary`/`onPrimary`: purple fill and white text/icons in both themes. Icon colour follows the primary foreground. Existing loading, disabled, permissions and callbacks remain intact. Small button text is (15); other sizes use (16). Secondary actions use the current surface and line.

### Inputs / Grouped Forms
Fields use the themed surface, one-unit line, field corners and (17) text. Focus uses the current brand role; errors use danger. Choice rows have minimum height (52) and open native sheets. Existing date, budget, area, draft and validation behaviour is preserved.

### Chips / Inventory Sections
Chips and segmented controls retain explicit selected state. Inventory sections scroll horizontally rather than wrapping into a tile grid. Existing permission logic still determines whether a destination can open.

### Record Rows / Containers
Inventory uses an icon-first app-bar action row, compact filters and approximately 72px folder rows with 36–40px icon tiles. Views, folder options and capture variants open native sheets. Detailed records retain their media and existing action groups. Shared Card remains for bounded content; native records use their implemented row/group composition.

### Navigation / Icons
Bottom navigation and expanded rail use the current surface. Selected icons sit on the existing lavender/themed brand-soft capsule; labels use foreground/muted roles. Default navigation labels use medium (500) at (10.5), with up to two lines. Role, module and delegated-access logic continues to own visible destinations and unread state.

### Metrics
Grid cells are flat with bottom dividers. Labels, values and destination arrows retain their roles. Additional insights keep fixed-width horizontal cells.

### Loading / Sheets
The native ActivityIndicator and small request-progress track use the current primary colour, progressbar semantics and reduced-motion handling. Sheets retain their native close behaviour, grouped choices and safe-area handling.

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


## Ambient canvas

The native app may use the low-opacity `assets/backgrounds/brokeriq-dust-v1.webp` texture on exposed canvas only. Surfaces, fields, record rows and navigation remain solid for legibility. Motion is a slow 18-second drift and is disabled for reduced-motion settings or inactive app state.
