---
name: BrokerIQ Web
description: Compact property workspaces with forest navigation and teal actions.
colors:
  primary: "#0f766e"
  primary-hover: "#115e59"
  primary-soft: "#ecfdf9"
  navigation: "#0b2927"
  navigation-active: "#245b4f"
  navigation-text: "#eefbf7"
  navigation-muted: "#b4d0c8"
  canvas: "#eef5f4"
  surface: "#fbfefd"
  surface-secondary: "#e5efed"
  line: "#c9ddda"
  ink: "#102c2b"
  muted: "#496564"
  subtle: "#587371"
  dark-canvas: "#071d1c"
  dark-surface: "#0c2927"
  dark-surface-secondary: "#123b37"
  dark-line: "#24514c"
  dark-ink: "#effcf9"
  dark-muted: "#a6c6c0"
  accent: "#f59e0b"
typography:
  headline:
    fontFamily: "Inter, Noto Sans Devanagari, sans-serif"
    fontWeight: 650
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Inter, Noto Sans Devanagari, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
  body:
    fontFamily: "Inter, Noto Sans Devanagari, sans-serif"
    fontSize: "0.875rem"
  label:
    fontFamily: "Inter, Noto Sans Devanagari, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
  metric:
    fontFamily: "Inter, Noto Sans Devanagari, sans-serif"
    fontSize: "28px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.035em"
rounded:
  control: "8px"
  tab: "6px"
  chip: "7px"
  toolbar: "10px"
  card: "12px"
  dialog: "16px"
spacing:
  tight: "4px"
  compact: "8px"
  group: "12px"
  section: "16px"
  gutter: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
    padding: "8px 14px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "40px"
  navigation:
    backgroundColor: "{colors.navigation}"
    textColor: "{colors.navigation-text}"
    width: "232px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    rounded: "{rounded.chip}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
  dashboard-metric:
    backgroundColor: "{colors.surface}"
    padding: "16px"
---

# Design System: BrokerIQ Web

## Overview

**Creative North Star: "Compact operating workspace"**

Property work stays visible through dense, legible information, restrained teal actions and a forest navigation rail. The user confirmed a compact layout with more records and actions. The former purple, oversized card treatment is the confirmed anti-reference.

This file records implemented reusable styles in `src/app/globals.css`, `src/app/workspace-redesign.css` and shared UI components. It describes the system; it does not certify route, role or interaction acceptance. Marketplace imagery and semantic status colours retain their own content roles.

**Key Characteristics:**
- Compact operating surfaces with clear grouping.
- Dark forest navigation in both page themes.
- Inter typography with Devanagari fallback.
- Bordered surfaces, modest corners and tabular numbers.

## Colors

Teal actions sit on pale mint surfaces while forest navigation anchors the workspace.

### Primary
- **Working teal** (`primary`): workspace primary actions, links and selected controls.
- **Deep teal** (`primary-hover`): primary hover feedback.
- **Pale teal** (`primary-soft`): selected or supporting brand surfaces.

### Secondary
- **Saffron** (`accent`): existing accent actions and brand detail; not a replacement for status meaning.

### Neutral
- **Forest navigation** and its text, muted and active tokens form a local, dark navigation context independent of the page theme.
- **Mint canvas**, **near-white surface** and **secondary surface** separate page, content and controls without heavy depth.
- **Ink**, **muted**, **subtle** and **line** are functional text and divider roles.
- Dark page tokens replace the corresponding canvas, surface, text and line roles when the existing theme preference is dark.

**The Scope Rule.** Resolve navigation colours within its local token context; page surface and text tokens do not define navigation contrast.

## Typography

Display and body roles use Inter with Noto Sans Devanagari and platform sans-serif fallback. Weights separate hierarchy without a second decorative face. Numeric metrics and tables use tabular figures.

- Workspace and dashboard headings use the headline weight and tracking; route-specific responsive sizes remain in the components.
- Shared dialog titles use the title role.
- Shared fields and ordinary controls use the body size; table and metric labels use the label size.
- Dashboard values use the metric role and reduce to (25px) below the medium breakpoint.
- Desktop navigation uses (13px), regular selected hierarchy uses weight (650).

## Layout

The desktop navigation width is (232px) from the large breakpoint. Content is centred inside a maximum width of (1800px), with horizontal gutters of (12px), (24px) and (28px) as the viewport grows. The top bar has a minimum height of (64px). Below the large breakpoint, navigation moves into the existing drawer.

Page headings sit above a bottom divider with (16px) separation. Dashboard metrics form two columns on narrow screens and four from the medium breakpoint, with contiguous borders. Desktop table cells use (10px 12px) in the workspace rule, while inventory-specific compact overrides can use (8px 10px). Existing scroll regions retain their own overflow behaviour.

**The Input-Space Rule.** Desktop density may reduce padding; coarse-pointer buttons, chips and fields keep a minimum height of (44px). Coarse-pointer narrow fields use (16px) text to support readable entry.

## Elevation & Depth

Borders and tonal surfaces do most of the grouping. Workspace cards use a very small resting shadow; dialogs carry a larger shadow to establish modal depth. Public/auth surfaces retain their scoped styling rather than inheriting every workspace override.

- Workspace card: `0 1px 2px rgb(16 44 43 / 0.035)`.
- Workspace dialog: `0 24px 80px rgb(7 29 28 / 0.25)`.
- Auth form: `0 12px 32px -24px rgb(7 29 28 / 0.35)`.

## Shapes

Control, chip, toolbar, card and dialog corners use the frontmatter scale. Page headings are flat and square edged rather than enclosed in decorative banners. Inventory folders use toolbar corners and a compact icon tile. Fully round avatars and switches retain their distinct component shapes.

## Components

### Buttons
Workspace and dialog primary buttons are solid working teal with a deep teal hover. Secondary buttons use a surface and border. Both use control corners and no workspace shadow. The shared component supports sizes, loading, disabled and permission states; visual changes must preserve these existing behaviours. Public primary buttons can retain the shared teal-to-blue action gradient.

### Inputs / Fields
Shared fields use a surface fill, one-pixel line, control corners and brand border/ring focus. Placeholder text uses the subtle role. Date, budget and area controls retain their specialised implementations and validation.

### Chips / Tabs
Workspace chips use compact corners. Inventory tabs occupy one horizontally scrollable row inside a secondary-surface track, with a small selected surface and restrained shadow. Preserve the existing selected, pressed and navigation semantics.

### Cards / Containers
Cards use the surface and line roles. Dashboard metrics share one bounded grid instead of detached numbered tiles. Labels, values and definitions remain individually readable; real values and links continue to come from the existing data.

### Navigation
The forest rail uses muted text by default, a tinted active background and bright selected text. The same local palette applies to the narrow drawer. Search and focus states remain visible inside this dark context.

### Dialogs
Dialogs use a bounded surface, secondary-surface header/footer and scrollable body. Existing focus handling, close affordance, title and description semantics remain owned by the shared Radix component.

## Do's and Don'ts

### Do:
- **Do** keep business content and available actions visible within compact groups.
- **Do** use the existing theme and navigation token contexts.
- **Do** retain touch target size when reducing visual spacing.
- **Do** distinguish source styling coverage from rendered and interaction verification.

### Don't:
- **Don't** reintroduce the former purple oversized workspace treatment.
- **Don't** use presentation changes to alter permissions, routes or data contracts.
- **Don't** treat every component as a large floating card.
