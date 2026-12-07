---
name: "LexGuard Anthropic Editorial Design System"
version: "1.0.0"
inspired_by: "Anthropic / Claude Editorial Workbench (google-labs-code/design.md)"
tokens:
  colors:
    canvas: "#F5F4ED"
    sidebar: "#F0EEE6"
    surface: "#FAF9F5"
    surface_elevated: "#FFFFFF"
    surface_subtle: "#EFECE3"
    surface_hover: "#EAE6DA"
    ink_primary: "#141413"
    ink_secondary: "#3D3D3A"
    ink_muted: "#5E5C55"
    ink_subtle: "#87857D"
    border_hairline: "#E5E2D7"
    border_strong: "#D4D0C3"
    accent_terracotta: "#C25E3C"
    accent_terracotta_hover: "#AD4F30"
    accent_terracotta_bright: "#D97757"
    accent_soft: "#F6EAE3"
    accent_border: "#E6C5B4"
    semantic_high_text: "#B42318"
    semantic_high_bg: "#FBF1F0"
    semantic_high_border: "#ECC8C4"
    semantic_medium_text: "#9A5B13"
    semantic_medium_bg: "#FBF5EA"
    semantic_medium_border: "#E9D3AD"
    semantic_low_text: "#2E6A46"
    semantic_low_bg: "#F0F6F2"
    semantic_low_border: "#C4DCCB"
  typography:
    display_serif: "'Source Serif 4', 'Noto Serif SC', Georgia, serif"
    body_sans: "'DM Sans', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, sans-serif"
    data_mono: "'IBM Plex Mono', 'JetBrains Mono', ui-monospace, monospace"
    scale:
      page_title: "1.375rem / 1.3 (500-600 serif)"
      section_title: "1.0625rem / 1.35 (600 serif)"
      body: "0.875rem / 1.65 (400 sans)"
      legal_prose: "0.9375rem / 1.85 (400 serif)"
      metadata: "0.75rem / 1.5 (400-500 sans)"
  radius:
    panel: "12px"
    control: "8px"
    subtle: "6px"
  elevation:
    strategy: "single-level flat editorial paper with 1px warm hairline borders"
---

# DESIGN.md: LexGuard Anthropic Editorial Style

## 1. Visual Philosophy
LexGuard adopts an intellectual, unhurried editorial legal workbench aesthetic inspired by Anthropic's design language. Cold stark whites and cool blue-grays are replaced with warm parchment paper tones (`#F5F4ED`, `#FAF9F5`), deep warm charcoal inks (`#141413`, `#3D3D3A`), warm sand hairlines (`#E5E2D7`), and restrained terracotta accents (`#C25E3C`, `#D97757`).

## 2. Color Discipline (60-30-10)
- **60% Warm Paper Canvas**: `#F5F4ED` viewport background and `#F0EEE6` navigation rail create calm long-form reading comfort for dense legal contracts.
- **30% Editorial Sheets & Warm Inks**: `#FAF9F5` primary content panels with `1px solid #E5E2D7` hairlines, `#141413` headings, and `#5E5C55` metadata (WCAG AA compliant).
- **10% Focused Accents**: Terracotta (`#C25E3C`) highlights the primary action anchor, active reading cues, and law citation links. High-authority neutral actions use deep charcoal (`#141413`).
- **Semantic Legal Risk States**: Always paired with explicit text labels and icons (never color alone), rendered in muted editorial ink tones rather than neon primaries.

## 3. Typography & Reading Rhythm
- **Headings**: `Source Serif 4` paired with `Noto Serif SC` in medium/semibold weight (`500` to `600`) with tight letter-spacing (`-0.015em`) for literary authority.
- **UI & Controls**: `DM Sans` paired with `Noto Sans SC` for clean scannability across tables, filters, and forms.
- **Contract Prose**: `.legal-prose` uses serif typography with generous `1.85` line-height so contract articles read like printed legal manuscripts.
- **Tabular Data**: Every risk index, latency figure, probability percentage, offset range, and statute code enforces `IBM Plex Mono` with `tabular-nums`.

## 4. Layout & Component Rules
- **Single-Elevation Paper**: Rely on surface tone contrast (`#FAF9F5` over `#F5F4ED`) and `1px` warm borders (`#E5E2D7`) instead of heavy shadows or nested cards inside cards.
- **Zero-Pill Metadata**: Render static metadata (contract type, character count, timestamps, risk counts) as unboxed inline text separated by typographic middots (`·`).
- **Functional Controls Only**: Segmented sub-tabs use `#EFECE3` warm sand tracks with `#FAF9F5` active tabs; buttons use `rounded-lg` (`8px`) and single-line `whitespace-nowrap` labels.
- **No Anti-Patterns**: No cool `#1E3A8A` or `#F8FAFC` blue-gray remnants, no thick `border-l-4` callout bars, no decorative pulsing dots, and no coursework wording in UI copy.
