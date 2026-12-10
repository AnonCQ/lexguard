---
name: "LexGuard Apple HIG Design System"
version: "2.0.0"
inspired_by: "Apple Human Interface Guidelines & Apple Web (google-labs-code/design.md)"
tokens:
  colors:
    canvas: "#F5F5F7"
    sidebar: "#FBFBFD"
    surface: "#FFFFFF"
    surface_subtle: "#F5F5F7"
    surface_track: "#E8E8ED"
    ink_primary: "#1D1D1F"
    ink_secondary: "#424245"
    ink_muted: "#6E6E73"
    ink_subtle: "#86868B"
    border_hairline: "#E5E5EA"
    border_strong: "#D2D2D7"
    accent_blue: "#0071E3"
    accent_blue_hover: "#005BB5"
    accent_link: "#0066CC"
    accent_soft: "#EBF5FF"
    accent_border: "#B8DAFF"
    semantic_high_text: "#D70015"
    semantic_high_bg: "#FFF2F2"
    semantic_high_border: "#FFCCC7"
    semantic_high_bar: "#FF3B30"
    semantic_medium_text: "#AD5B00"
    semantic_medium_bg: "#FFF8EB"
    semantic_medium_border: "#FFE0B2"
    semantic_medium_bar: "#FF9500"
    semantic_low_text: "#1D7A36"
    semantic_low_bg: "#EEFBF0"
    semantic_low_border: "#BFEAC7"
    semantic_low_bar: "#34C759"
  typography:
    display_sans: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Plus Jakarta Sans', 'PingFang SC', 'Noto Sans SC', sans-serif"
    body_sans: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Plus Jakarta Sans', 'PingFang SC', 'Noto Sans SC', sans-serif"
    data_mono: "'SF Mono', 'IBM Plex Mono', ui-monospace, monospace"
    scale:
      page_title: "1.5rem / 1.2 (600 tight -0.024em)"
      section_title: "1.0625rem / 1.3 (600 tight -0.015em)"
      body: "0.875rem / 1.6 (400)"
      legal_prose: "0.9375rem / 1.8 (400)"
      metadata: "0.75rem / 1.45 (400-500)"
  radius:
    panel: "18px"
    inner: "12px"
    control: "10px"
    cta: "9999px"
  elevation:
    strategy: "single-level luminous white cards on #F5F5F7 studio canvas with 1px translucent hairline and translucent frosted header"
---

# DESIGN.md: LexGuard Apple HIG Style

## 1. Visual Philosophy
LexGuard adopts Apple's studio minimalism and macOS workbench precision: crisp luminous white cards (`#FFFFFF`) resting cleanly on a soft neutral studio gray canvas (`#F5F5F7`), translucent frosted glass navigation chrome (`backdrop-blur-xl`), tight SF Pro inspired typography (`#1D1D1F`), and disciplined Apple System Blue (`#0071E3`) reserved strictly for interactive controls and primary calls to action.

## 2. Color Discipline (60-30-10)
- **60% Studio Canvas**: `#F5F5F7` neutral background and `#FBFBFD` translucent navigation rail keep focus squarely on contract text and structured analysis.
- **30% Luminous Surfaces & Inks**: `#FFFFFF` cards separated by subtle `#E5E5EA` hairlines, `#1D1D1F` headlines, `#424245` body prose, and `#6E6E73` metadata (WCAG AA compliant).
- **10% Apple Action Blue**: `#0071E3` highlights primary CTA buttons, focus rings, sliders, and active sidebar indicators; `#0066CC` is used for inline statute links.
- **Semantic System States**: Apple Red (`#D70015`), Orange (`#AD5B00`), and Green (`#1D7A36`) always paired with explicit Chinese text labels and icons.

## 3. Typography & Spatial Rhythm
- **Headlines**: Tight negative tracking (`-0.024em`), semibold (`600`), crisp balance (`text-wrap: balance`), prioritizing native SF Pro / PingFang SC with `Plus Jakarta Sans` + `Noto Sans SC` web fallback.
- **Controls & Segmented Pickers**: macOS-style `#E8E8ED` segmented tracks with floating `#FFFFFF` active segments and soft elevation; primary CTAs use signature rounded-full buttons (`#0071E3`).
- **Tabular Data**: All scores, latencies, probabilities, and offsets use `SF Mono` / `IBM Plex Mono` with `tabular-nums`.
- **Zero Static Pills**: Static metadata (contract types, word counts, timestamps, status counts) renders as clean unboxed inline text separated by middots (`·`).
