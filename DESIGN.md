---
name: Curio
description: Aspect v8.6 Litho Elevation-0 — tactile whole-life archive and Planar-3D curation vault anchored on Archival Ochre (#C88E3E, split harmony) across Light Litho, Dark Basalt, and Neon OLED.
colors:
  archival-ochre: "#C88E3E"
  ochre-deep: "#412700"
  ochre-basalt: "#E8B878"
  ochre-neon: "#FFBE69"
  slate-mcp: "#235161"
  slate-mcp-neon: "#00CAFC"
  light-ground: "#FAF9F6"
  light-low: "#F1EDE5"
  light-base: "#E5E0D6"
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
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: "0.02em"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  pill: "9999px"
---

# Curio Design System (Aspect v8.6 Litho)

## Overview

Curio implements **Aspect v8.6 Elevation-0 Litho** paired with **#C88E3E Archival Ochre** (`split` OKLCH harmony). All chrome is screen-printed flat onto Warm Limestone (`#FAF9F6`), Warm Basalt (`#1C1B19`), or OLED Void (`#000000`) with zero `box-shadow`, zero `backdrop-filter: blur(...)`, and organic 2D Fourier pebble stages behind physical cutouts and Planar-3D artifacts.

## Color Registers & Polarities

- **Default Seed & Harmony:** `#C88E3E` Archival Ochre (`split` ±152° secondary teal `#235161` and tertiary indigo `#444769`), customizable inside `/settings` via `<AspectSettingsPanel />`.
- **Three Polarities:** `Auto` (follows system `prefers-color-scheme`), `Light` (`#FAF9F6` Warm Limestone), `Dark` (`#1C1B19` Warm Basalt + mineral `L = 0.44–0.47` pebbles), and `Neon` (`#000000` OLED Black + solid luminous `L = 0.72–0.75` pebbles with `#24313A` hairlines).
- **MCP Scope Register:** Secondary slate/cyan (`--s-700` / `--mcp-scope`) marks active MCP vault scopes and agent boundaries.

## Typography

- **Display & Headings (`display`, `headline`, `title`):** `Bricolage Grotesque` (`600–800`), tabular lining numerals, tight tracking (`-0.025em`), `text-wrap: balance`.
- **Interface & Prose (`body`):** `Roboto Flex` with optical grade compensation (`GRAD 0 / -18 / -32` per polarity).
- **Tabular Telemetry (`label`):** `JetBrains Mono` at `>= 12px` (`text-xs` minimum floor across all controls and badges).

## Elevation-0 & Planar-3D Wine Cellar

- **Zero Drop Shadows & Zero Blur:** `--shadow-rest`, `--shadow-lift`, `--shadow-float`, `--cutout-shadow`, and `--rack-bottle-shadow` are `none`; sticky toolbars and hover drawers sit cleanly on solid tonal stocks with `1px` `--sys-hairline` borders.
- **Fourier Pebble Cutout Stages:** Cutouts sit unclipped over strictly convex Fourier river-stone pebbles (`generateFourierPebble` + `compilePastelPebble` / `compileDuotonePebble`).
- **Planar-3D Wine Cellar:** Bottles stand upright in a near-orthographic telephoto Three.js stage (`16°` FOV, zero 3D racks or shadow maps) directly over synchronized 2D organic maturity pebbles (`At Peak` `#38503B` / `#2BFF88`, `Will Improve` `#C88E3E` / `#FFB703`, `Drink Fresh` `#2D4256` / `#00E5FF`) grounded by a `1px` horizon line.

## Do's and Don'ts

- **Do** keep all polarity, seed, and harmony controls exclusively inside `/settings`.
- **Do** keep minimum badge/meta font sizes at `>= 12px` (`text-xs`).
- **Don't** add `backdrop-blur-*`, `shadow-*`, eyebrow kickers above section titles, or hollow outlined Neon pebbles.
