---
name: Curio
description: Aspect v8.8 Planographic Litho — Elevation-0 whole-life archive, Zero-CLS Command Stage, and Planar-3D curation rooms anchored on Archival Ochre (#C88E3E, split OKLCH harmony) across Light Limestone, Dark Basalt, and Neon OLED.
colors:
  archival-ochre: "#C88E3E"
  ochre-deep: "#412700"
  ochre-soft: "#EFE7D6"
  ochre-basalt: "#E8B878"
  ochre-neon: "#FFBE69"
  slate-mcp: "#235161"
  slate-mcp-soft: "#DCE6EC"
  slate-mcp-neon: "#00CAFC"
  light-ground: "#FAF9F6"
  light-low: "#F1EDE5"
  light-base: "#E5E0D6"
  light-hairline: "#CFCAC0"
  light-ink: "#1C1C1C"
  light-ink-sec: "#5C5852"
  dark-ground: "#1C1B19"
  dark-low: "#272522"
  dark-base: "#33302C"
  dark-ink: "#F2EFE9"
  dark-ink-sec: "#ABA49A"
  neon-ground: "#000000"
  neon-low: "#090B0E"
  neon-hairline: "#24313A"
typography:
  display:
    fontFamily: "Bricolage Grotesque, Roboto Flex, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: "-0.028em"
  headline:
    fontFamily: "Bricolage Grotesque, Roboto Flex, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 760
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Bricolage Grotesque, Roboto Flex, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Roboto Flex, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.48
    letterSpacing: "0em"
  label:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: "0.01em"
rounded:
  sm: "8px"
  compact: "10px"
  md: "12px"
  lg: "16px"
  morph-active: "20px"
  rail: "22px"
  shell: "28px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "36px"
  room-bar: "56px"
  stage-tray: "88px"
components:
  button-primary:
    backgroundColor: "{colors.ochre-deep}"
    textColor: "{colors.light-ground}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.archival-ochre}"
    textColor: "{colors.light-ink}"
  button-tonal:
    backgroundColor: "{colors.light-base}"
    textColor: "{colors.light-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.compact}"
    padding: "7px 14px"
  connected-rail:
    backgroundColor: "{colors.light-base}"
    rounded: "{rounded.rail}"
    padding: "4px"
  connected-segment:
    backgroundColor: "{colors.light-base}"
    textColor: "{colors.light-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.compact}"
    padding: "7px 14px"
  connected-segment-active:
    backgroundColor: "{colors.ochre-deep}"
    textColor: "{colors.light-ground}"
    rounded: "{rounded.morph-active}"
    padding: "7px 16px"
  portal-pebble:
    backgroundColor: "{colors.light-low}"
    textColor: "{colors.light-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "6px 12px"
    height: "40px"
  input-omnibox:
    backgroundColor: "{colors.light-base}"
    textColor: "{colors.light-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "8px 14px"
    height: "44px"
  card-litho:
    backgroundColor: "{colors.light-low}"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.lg}"
    padding: "16px"
  chip-mcp-scope:
    backgroundColor: "{colors.slate-mcp-soft}"
    textColor: "{colors.slate-mcp}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "8px 14px"
  card-share-poster:
    backgroundColor: "{colors.light-low}"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.shell}"
    padding: "24px"
---

# Design System: Curio

## Overview

**Creative North Star: "The Planographic Litho Vault"**

Curio implements **Aspect v8.8 Planographic Litho**: an Elevation-0 editorial archive where cultural rooms, physical wardrobe cutouts, and sovereign records are screen-printed onto tactile mineral paper rather than stacked inside shadowed SaaS cards. Anchored on **Archival Ochre** (`#C88E3E`, `split` OKLCH harmony), the interface steps cleanly across Warm Limestone (`#FAF9F6`), Warm Basalt (`#1C1B19`), and true OLED Void (`#000000`) so photographs, 3D book spines, wine bottles, and cinema posters carry the entire visual weight while the chrome recedes.

Navigation and capture revolve around a single continuously mounted **Zero-CLS Command Stage** separating three non-colliding verbs: **`/`** for in-stage full-vault search and server-counted facets, **`N`** for progressive inline domain quick-add (`/wine `, `/book `, `/film `, `/place `, `/memo `), and **`⌘K`** for pure room and board teleportation. We explicitly reject glassmorphism (`backdrop-filter: blur(...)`), floating drop shadows, nested bordered cards, eyebrow kickers above headings, `< 12px` micro-copy, and SaaS monetization chrome.

**Key Characteristics:**
- Borderless Elevation-0 tonal layering (`--sys-ground` → `--sys-low-wash` → `--sys-base-wash` → `--p-900-wash`) with zero `box-shadow` and zero `backdrop-filter`.
- Three-polarity OKLCH engine (`Auto`, `Light Limestone`, `Dark Basalt`, `Neon OLED`) driven from a single seed pigment (`#C88E3E`) centralized on `/settings`.
- Convex 2D Fourier river-stone `MicroPebbleBadge` portals and cutout stages paired with Planar-3D Wine Cellar bottles and Stripe Press 3D bookshelves.
- `.asp-connected-group` tactile segmented rails whose active segment morphs spring-proportionally from `10px` to `20px` radius.
- Fixed `88px` `grid-area: 1 / 1` Zero-CLS Stage Tray on `/` (`CLS = 0.000`) and `56px` 1-row overlay stage on 3D rooms (`0px` WebGL resize jitter).

## Colors

Curio pairs a warm mineral paper spectrum derived from Archival Ochre with a single technical Slate/Cyan register reserved strictly for AI agent and MCP scope boundaries.

### Primary
- **Archival Ochre Seed** (`#C88E3E`): Seed pigment governing OKLCH tonal ramps, Fourier pebble accents, and editorial poster highlights.
- **Deep Ochre Litho Ink** (`#412700`): Primary active action fill (`--brand` / `--p-900`) on Light Limestone, paired with `#FAF9F6` foreground text for AAA contrast.
- **Warm Ochre Wash** (`#EFE7D6`): Soft tonal highlight (`--brand-soft` / `--p-100`) for active board indicators, text selection, and subtle status badges.
- **Basalt Ochre** (`#E8B878`) & **Neon Ochre** (`#FFBE69`): Luminous primary accents automatically resolved in `dark` and `neon` polarities.

### Secondary
- **MCP Scope Slate** (`#235161`): Dedicated technical accent (`--mcp-scope` / `--s-700`) marking active Modular MCP vault scopes and Agent Gateway access boundaries.
- **MCP Scope Wash** (`#DCE6EC`) & **Neon Scope Cyan** (`#00CAFC`): Soft Light-polarity background tint and high-contrast OLED Neon indicator for live agent permissions.

### Neutral
- **Warm Limestone Ground** (`#FAF9F6`), **Low Litho Stock** (`#F1EDE5`), & **Base Tonal Well** (`#E5E0D6`): Three stepped paper stocks forming ground, cards, and recessed omnibox/rail wells without card borders.
- **Litho Charcoal Ink** (`#1C1C1C`), **Weathered Umber Secondary Ink** (`#5C5852`), & **Stone Hairline** (`#CFCAC0`): High-contrast body ink, ≥4.5:1 metadata ink, and flush horizontal divider rules.
- **Warm Basalt Ground** (`#1C1B19`), **Basalt Low** (`#272522`), **Basalt Base** (`#33302C`), **Parchment Ink** (`#F2EFE9`), & **Basalt Ash** (`#ABA49A`): Evening reading palette preserving warm mineral undertones.
- **OLED Void** (`#000000`), **Neon Low** (`#090B0E`), & **Neon Boundary Hairline** (`#24313A`): True zero-emission black paired with `1px` structural hairlines where dark wells meet the void.

### Named Rules
**The Dual-Register Voice Rule.** Reserve Deep Ochre (`--brand`) strictly for human curation/navigation focus and MCP Slate/Cyan (`--mcp-scope`) strictly for AI agent scope boundaries; only Fourier room pebbles carry domain pigments (`Cellar` `#38503B`, `Library` `#B86B43`, `Cinema` `#2D4256`, `Music` `#C88E3E`, `Places` `#1D3E2F`, `M said` `#C55836`).

**The Neon-Only Perimeter Rule.** Cards, buttons, and omnibox wells remain borderless tonal washes in `light` and `dark` polarities; `1px solid var(--sys-hairline)` perimeters appear only in `neon` (`#000000`) and as flush horizontal section dividers.

## Typography

**Display Font:** `Bricolage Grotesque` (self-hosted variable WOFF2 with `opsz`, fallback `Roboto Flex, sans-serif`)
**Body Font:** `Roboto Flex` (self-hosted variable WOFF2 with optical `GRAD` axis, fallback `-apple-system, sans-serif`)
**Label/Mono Font:** `JetBrains Mono` (self-hosted WOFF2, fallback `ui-monospace, monospace`)

**Character:** Expressive humanist grotesque display headings with crisp optical sizing meet an optically grade-compensated sans-serif for effortless reading and a tabular monospace register for counts, vintages, coordinates, and keyboard hints.

### Hierarchy
- **Display** (`800`, `2.5rem`, line-height `1.1`, tracking `-0.028em`, `opsz 48`): Room hero titles, public board mastheads, and monograph share posters.
- **Headline** (`760`, `1.75rem`, line-height `1.15`, tracking `-0.025em`): Major section headings on `/settings`, room drawers, and board groupings.
- **Title** (`700`, `1.25rem`, line-height `1.2`, tracking `-0.02em`): Artifact card titles, inspector headers, and dialog titles (`text-wrap: balance`).
- **Body** (`400`, `0.875rem`, line-height `1.48`, `GRAD 0 / -18 / -32`): Curator notes, summaries, and form controls capped at `65–72ch` reading measure.
- **Label** (`500`, `0.75rem` / `12px` floor, line-height `1.35`, `tabular-nums`): Facet counts, keyboard shortcuts (`/`, `N`, `⌘K`), sync timestamps, and MCP audit rows.

### Named Rules
**The Twelve-Pixel Floor Rule.** Every visible label, count, badge, keyboard hint, and caption renders at `>= 12px` (`0.75rem` / `text-xs`); `9px–11px` micro-text is banned across all surfaces.

**The Optical Grade Compensation Rule.** `Roboto Flex` shifts `font-variation-settings: 'GRAD'` across `light` (`0`), `dark` (`-18`), and `neon` (`-32`) so light-on-dark glyphs never halate or thicken visually.

## Layout

Curio uses a fluid max-width container (`1440px` on archive grids and 3D rooms, `896px` on `/settings` operate flows) governed by a strict **Zero-CLS (`0.000`) spatial contract**:

- **Home Archive (`/`):** Below the `56px` persistent masthead/omnibox sits an `88px` fixed-height CSS Grid stage tray (`.curio-stage-tray`, `grid-area: 1 / 1`) holding two `40px` rows separated by an `8px` gap. `Browse` (Row 1 `ExperiencesDock` Fourier portals + Row 2 `ListTabsBar` boards and inline view switches), `Search` (`SearchFilterRail`), and `Add` (`QuickAddRail`) crossfade inside the exact same `88px` envelope without shifting the Masonry or Map viewport by a single pixel.
- **Dedicated Rooms (`/cellar`, `/library`, `/cinema`, `/music`, `/settings`):** `<CurioCommandStage room="..." />` collapses at rest to a single `56px` top bar (`0px` tray height, reclaiming `~96px` of vertical stage for 3D canvases). Pressing `/` or `N` slides the `88px` rail open as an anchored `position: absolute; top: 100%` overlay sheet (`0px` WebGL `ResizeObserver` shift).
- **Tablet & Desktop 3D Split (`1024px+`):** `/library` and `/cinema` engage side-by-side 3D stage + right-hand inspector layout at `lg:grid-cols-[1.45fr_360px]` (`xl:grid-cols-[1.55fr_420px]`), ensuring **iPad Pro M4 11" landscape (`1194px`)** displays both the live-filtered 3D shelf and inspector above the fold.
- **Mobile (`< 768px`):** Keeps above-the-fold chrome to a single sticky bar + omnibox. Desktop tab strips (`hidden md:flex`), keyboard hints, and bulk toolbars stay out of the viewport; tapping the active board button opens the borderless **Curio Directory Sheet** (`3×2` Fourier Pebble room portals + sibling launchers + rolled-up board index).

## Elevation & Depth

Curio is a strictly **flat Elevation-0 system**: `--shadow-rest`, `--shadow-lift`, `--shadow-float`, `--cutout-shadow`, and `--rack-bottle-shadow` are all `none`, and `backdrop-filter` is never used. Depth is communicated through stepped tonal surface washes (`#FAF9F6` ground → `#F1EDE5` card stock → `#E5E0D6` recessed control well → `#412700` active stamp), unclipped photographic cutouts resting over 2D convex Fourier river-stone pebbles, and dedicated Three.js stages (near-orthographic `16°` FOV Planar-3D wine bottles grounded on a `1px` horizon line, and curved-spine `-X` / `+Z` front-cover 3D hardcovers).

### Named Rules
**The Zero-Shadow Zero-Blur Rule.** Never apply `box-shadow`, `drop-shadow`, `text-shadow`, or `backdrop-blur-*` to cards, sticky headers, popovers, or dialogs; separate overlapping overlays (`QuickAddRail` lookup sheet, `<dialog>` modals) via solid `--sys-low-wash` tonal contrast and a subtle dim scrim (`rgba(15, 14, 12, 0.58)`).

## Shapes

Curio pairs a concentric rectangular radius hierarchy with mathematically smooth organic Fourier pebbles:

- **Concentric Surface Radii:** `28px` outer modal/poster shells (`rounded.shell`) → `22px` connected control tracks (`rounded.rail`) → `16px` cards and omnibox wells (`rounded.lg`) → `12px` standalone action buttons and inputs (`rounded.md`) → `8px` `<kbd>` keycaps and micro swatches (`rounded.sm`).
- **Spring-Proportional Connected Morph (`.asp-connected-group`):** Adjacent segments inside a `22px` track rest at `10px` radius (`rounded.compact`) and morph on selection (`160ms cubic-bezier(0.2, 0.9, 0.3, 1)`) into a `20px` stadium lozenge (`rounded.morph-active`).
- **Convex Fourier River-Stone Pebbles:** `MicroPebbleBadge` and cutout backdrops generate deterministic closed 3-harmonic Fourier curves (`generateFourierPebble`), solid pastel/mineral fills in `light`/`dark` and solid high-luminance (`L = 0.72–0.75`) fills in `neon` (never hollow neon outlines).

## Components

### Buttons & Connected Rails (`.asp-connected-group`)
Leading controls favor connected tonal rails over isolated pill clusters.
- **Shape:** Standalone buttons use `12px` radius; segmented rails sit inside a `22px` `--sys-base-wash` track where inactive buttons use `10px` radius and active buttons morph to `20px`.
- **Primary:** Deep Ochre (`#412700` Light / `#E8B878` Dark / `#FFBE69` Neon) with contrasting ground ink and `8px 16px` padding.
- **Hover / Focus:** `150ms` tonal shift and `2px solid var(--asp-focus-ring)` focus ring at `2px` offset; `:active` applies subtle `scale(0.985)` tactile compression.
- **Secondary / Tonal:** Borderless `--sys-base-wash` fill with primary ink, reserving `1px` hairlines for `neon` polarity only.

### Chips & MCP Scope Switches
Interactive filter chips and agent permission switches share tabular mono counts.
- **Style:** `SearchFilterRail` domain/stance chips sit inside `.asp-connected-group` tracks with inline server-computed `tabular-nums` counts at `12px`.
- **State:** MCP domain switches on `/settings` shift from `--sys-low-wash` (`Locked`) to `--mcp-scope-soft` with a solid `--mcp-scope` pill (`Scoped`), keeping `cellar`, `instagramSaves`, `closet`, and `purchaseHub` default-deny.

### Cards / Containers
Cards act as quiet archival mounts that defer to cover art, bottle silhouettes, and garment cutouts.
- **Corner Style:** `16px` borderless radius (`rounded.lg`).
- **Background:** `--sys-low-wash` (`#F1EDE5` Light / `#272522` Dark / `#090B0E` Neon).
- **Shadow Strategy:** Strictly `none` (see Elevation & Depth).
- **Border:** None in `light` and `dark`; `1px solid #24313A` in `neon`.
- **Internal Padding:** `14px–16px` compact editorial rhythm, omitting empty metadata rows rather than inventing placeholders.

### Inputs / Command Stage Omnibox (`.asp-omnibox`)
A single persistent `<input>` powers browsing, searching, and adding without losing focus or flickering mobile keyboards.
- **Style:** `44px` height, `16px` radius, borderless `--sys-base-wash` well housing a mode icon (`Search` or `Plus`), text input, voice dictation trigger, and desktop verb hints (`/`, `N`, `⌘K`).
- **Focus:** Shifts background to `--sys-low-wash` with a crisp `2px` `--brand` focus ring (`outline-offset: 2px`) and `--brand` caret.
- **Choreography:** `/` activates `SearchFilterRail`; `N` or `/wine ` `/book ` `/film ` `/place ` `/memo ` activates `QuickAddRail` with an anchored `position: absolute; top: 100%` candidate lookup overlay (`120ms` exit / `180ms` arrival / `24ms` Row-2 enter stagger; `110ms` opacity-only under `prefers-reduced-motion: reduce`).

### Navigation & Fourier Pebble Portals
Room navigation unifies 1-tap portals with clean back-navigation.
- **Experiences Dock:** Horizontal strip of `40px`-high tonal portals pairing a `26px` `MicroPebbleBadge` Fourier stone (`Cellar`, `Library`, `Cinema`, `Music`, `Places`, `M said`) with live rolled-up counts, followed by sibling app launchers (`Closet ↗`, `My Stuff ↗`, `Chef ↗`, `DJ ↗`).
- **Active & Mobile States:** Clicking `Books`, `Films`, `Cellar`, or `Music` routes directly to `/library`, `/cinema`, `/cellar`, or `/music`; on `< 768px`, `ListTabsBar` hides cleanly in favor of the borderless Curio Directory Sheet.

### CoS-Safe Editorial Litho Share Sheet (`.asp-share-sheet`)
Intentional sharing pairs privacy-redacted static links with downloadable monograph cards.
- **Tab 1 (Redacted Link):** Preserves the strict 2-tier split—1-tap Safari-safe `ClipboardItem` promise minting to `Home` (`https://data.carlosgmt.com/s/`) versus `Queue in CoS →` SHA-256 preview gating for external links.
- **Tab 2 (Editorial Image Card):** Renders deterministic `4:5 | 1:1 | 9:16` Litho Monograph PNG posters framed with Archival Ochre typography, Fourier pebbles, and allowlisted metadata (never prices, rack locations, GPS, or personal notes).

## Do's and Don'ts

### Do:
- **Do** route all global polarity (`Auto | Light | Dark | Neon`), seed pigment, and OKLCH harmony controls exclusively through `/settings` backed by `<CurioAspectContextBridge>`.
- **Do** keep the Command Stage `<input>` single-instance and fixed inside the `88px` `grid-area: 1 / 1` tray on `/` (`56px` bar + `position: absolute` overlay rail on rooms) so mode transitions achieve `CLS = 0.000`.
- **Do** enforce the `>= 12px` (`text-xs`) font-size floor across every badge, count, `<kbd>` hint, and metadata caption.
- **Do** surface deterministic primary room/sibling CTAs (`Open in Cellar`, `Open in Library`, `Open in Cinema`, `View on Map`, `Open in Closet ↗`, `Open in My Stuff ↗`, `Cook in Chef ↗`) via `resolveExperienceDeepLink`.
- **Do** omit missing metadata sections honestly rather than fabricating placeholder vintages, ratings, prices, or search-URL sources.

### Don't:
- **Don't** apply `box-shadow`, `shadow-*`, `backdrop-blur-*`, gradient text, >1px side-bars, or hollow outlined Neon pebbles anywhere in the UI.
- **Don't** place uppercase eyebrow kickers above section or hero headings; let the `Bricolage Grotesque` heading establish hierarchy directly.
- **Don't** render duplicate flat room boards (`books`, `films`, `cellar`, `music`, `music-digest`) on `/` or stack a second top header above `<CurioCommandStage />` inside rooms.
- **Don't** expose `PRO TIER`, credit counters, affiliate drawers, `"Buy Entire Board"`, or inline `Theme:` items inside `CommandPalette`.
- **Don't** allow `child_quote` (`M said`) or encrypted private memos (`is_encrypted = 1`) into vector embeddings, MCP responses, Agent Gateway tools, or share projections.
