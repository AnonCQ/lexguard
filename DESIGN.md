---
name: "LexGuard Anthropic Editorial Design System"
version: "3.0.0"
inspired_by: "Anthropic Editorial & Warm Legal Stationery"
tokens:
  colors:
    canvas: "#F5F4ED"
    sidebar: "#F0EEE6"
    surface: "#FAF9F5"
    surface_card_white: "#FFFFFF"
    surface_subtle: "#EFECE3"
    surface_track: "#EAE6DA"
    ink_primary: "#141413"
    ink_secondary: "#3D3D3A"
    ink_muted: "#5E5C55"
    ink_subtle: "#87857D"
    border_hairline: "#E5E2D7"
    border_strong: "#D4D0C3"
    accent_terracotta: "#C25E3C"
    accent_terracotta_hover: "#AD4F30"
    accent_soft: "#F6EAE3"
    accent_border: "#E6C5B4"
    semantic_high_text: "#B42318"
    semantic_high_bg: "#FBF1F0"
    semantic_high_border: "#ECC8C4"
    semantic_high_bar: "#C0392B"
    semantic_medium_text: "#9A5B13"
    semantic_medium_bg: "#FDF6EA"
    semantic_medium_border: "#EBD3A7"
    semantic_medium_bar: "#C67D24"
    semantic_low_text: "#2E6A46"
    semantic_low_bg: "#EFF7F1"
    semantic_low_border: "#C6E2CE"
    semantic_low_bar: "#3B7A54"
  typography:
    editorial_serif: "'Source Serif 4', 'Noto Serif SC', 'Songti SC', Georgia, serif"
    body_sans: "'DM Sans', 'PingFang SC', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, sans-serif"
    data_mono: "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace"
    scale:
      hero_title: "2rem / 1.2 (500 tight -0.015em)"
      page_title: "1.25rem / 1.3 (600 tight -0.015em)"
      section_title: "1rem / 1.35 (600)"
      body: "0.875rem / 1.6 (400)"
      legal_prose: "0.875rem / 1.85 (400)"
      metadata: "0.75rem / 1.45 (400-500)"
  radius:
    panel: "12px"
    control: "8px"
    segment: "6px"
  elevation:
    strategy: "flat warm-paper editorial cards (#FAF9F5 / #FFFFFF) on #F5F4ED parchment canvas separated by crisp 1px #E5E2D7 hairlines without heavy drop shadows"
---

# DESIGN.md: LexGuard Anthropic Editorial Warm-Paper Style

## 1. Visual Philosophy
LexGuard uses a calm, high-trust editorial paper aesthetic tailored for sustained reading of Chinese legal contracts: a warm parchment canvas (`#F5F4ED`), elevated cream surfaces (`#FAF9F5`) and clean white reading panes (`#FFFFFF`), deep charcoal ink (`#141413`), and terracotta (`#C25E3C`) reserved strictly for primary actions, active states, and clickable statute citations.

## 2. Color Discipline (60-30-10)
- **60% Warm Paper Canvas**: `#F5F4ED` global canvas and `#F0EEE6` subpage sidebar reduce glare during long contract reading sessions.
- **30% Editorial Surfaces & Inks**: `#FAF9F5` card containers and `#FFFFFF` prose/table panels separated by 1px `#E5E2D7` borders; `#141413` primary headings, `#3D3D3A` legal body text, and `#5E5C55` muted metadata (WCAG AA compliant).
- **10% Terracotta Accent**: `#C25E3C` (hover `#AD4F30`) marks primary CTAs, active tabs, and inline legal references; soft tint `#F6EAE3` with `#E6C5B4` border highlights selected presets.
- **Semantic Risk States**: High (`#B42318`), Medium (`#9A5B13`), and Low (`#2E6A46`) risk indicators always pair color with explicit Chinese severity text.

## 3. Typography & Interaction Rules
- **Editorial Headings**: `.font-editorial` uses `Source Serif 4` + `Noto Serif SC` with `-0.015em` tracking and `text-wrap: balance`.
- **Legal Prose**: `.legal-prose` uses `DM Sans` + `PingFang SC` / `Noto Sans SC` at `1.85` line-height for effortless clause scanning.
- **Tabular Data**: All risk scores, counts, and timestamps use `IBM Plex Mono` with `tabular-nums`.
- **Zero Static Pills**: Non-interactive metadata renders as plain inline text separated by middots (`·`), reserving borders and fills strictly for interactive controls.
- **Single-Entry & Safe Destructive Patterns**: Every page exposes a single clear contract upload entry, and all destructive operations use the unified editorial `ConfirmDialog` component instead of native browser alerts.
