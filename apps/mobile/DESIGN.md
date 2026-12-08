---
name: BrokerIQ Native
colors:
  primary: "#6D28D9"
  primary-deep: "#4C22C7"
  canvas: "#F6F3FF"
  surface: "#FFFFFF"
  line: "#E4DDF7"
  ink: "#171535"
  muted: "#57516E"
  navigation: "#211B50"
  navigation-deep: "#191538"
  on-navigation: "#F8F6FF"
typography:
  body:
    fontFamily: "Inter, Noto Sans Devanagari, sans-serif"
    fontWeight: 400
  title:
    fontFamily: "Inter, Noto Sans Devanagari, sans-serif"
    fontWeight: 700
  emphasis:
    fontFamily: "Inter, Noto Sans Devanagari, sans-serif"
    fontWeight: 600
rounded:
  control: "14px"
  field: "14px"
  card: "22px"
  sheet: "28px"
spacing:
  unit: "4px"
  compact: "8px"
  group: "12px"
  section: "20px"
  gutter: "24px"
---

# BrokerIQ Native design direction

## Authority and implementation status

The user's7December same-screen references replace the rejected prior visual system. Whole product, all roles, existing/new modules. This is the target contract; each implemented screen needs actual rendered/action verification before its status becomes accepted. See ../../docs/launch-completion/20261207/REDESIGN.md and its two primary references. Original89 reference screenshots remain interaction evidence. The product logo and factual/business contracts are preserved.

## North star

A clear property workspace with deep-indigo navigation, lavender working surfaces, strong readable Inter hierarchy, semantic colored icons and deliberate depth. The property/access task remains readable first; decoration cannot obscure permissions or actions.

## Composition

Web: expanded272px indigo sidebar with explicit collapse, clear selected destination and nested navigation, top search/language/theme/notifications/account controls. Main work area uses fluid columns, defined content groups and24px gutters. A property header combines permitted real media and record context; access review and related actions occupy distinct areas rather than a vertical stack of generic buttons.

Native: compact, clear app bar with circular controls; property summary/media and action rows; focused scrollable access sheets. Compact navigation uses the authorized3–5 destinations, larger widths use rail/panes. No controls beneath system/keyboard insets. System Back and existing modal/draft safeguards remain functional.

## Type, icons and surfaces

Actual Inter400/500/600/700; existing script fallbacks and language/RTL behavior. Legacy font identifiers may resolve to the new actual face during migration. Headings are visibly stronger than body text. Body14–16 Web px/native sp, grown with user font settings; long reading copy may use17px. Tables retain tabular numbers.

Lucide icons use a consistent stroke family. Semantic icon tiles distinguish people, permission, duration, media, owner and opportunities. Icons always accompany readable actions and accessible labels. Primary actions use the reference purple treatment; secondary actions remain clearly outlined; revoke/delete use red and appropriate confirmation behavior.

White/lavender elevated cards with complete soft outlines and restrained offset shadows;18–24px card radii,12–16px controls. Dark mode has independently resolved surface/ink/tint roles and verified contrast. Do not retain a flat old shell beneath new colors. Loading/empty/error/offline/permission states inherit the same composition.

## Media truth and privacy

Use actual, permission-aware property imagery. A missing photo gets a neutral honest state, never an invented building photo. Half media remains Admin-approved only; changing visual composition cannot reveal original URLs, contacts, house/unit, source notes or navigation. Admin visibility remains authorized.

## Motion and access

One restrained selection/sheet transition vocabulary, reduced-motion support, keyboard/focus, native48dp targets and safe areas. Status includes text/icon. No perpetual animation behind data.

## Verification and release

Token/source migration alone is not screen acceptance. Every module needs its actual relevant screens/actions, role/locale/state/responsive/device coverage and regression evidence. Present final Web/native previews and results to the user, get explicit approval for that revision, then deploy pinned release and verify live behavior before the next module. Prior rejected screenshots carry no approval.
