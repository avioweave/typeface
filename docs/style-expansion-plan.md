# Style Expansion Plan

## Purpose

Define the first non-Regular style targets for Kognabo so Bold, Italic, and Bold Italic land as deliberate designs instead of auto-generated distortions.

## Scope

The first expansion set covers:

- Kognabo Bold
- Kognabo Italic
- Kognabo Bold Italic

This plan does not yet add new binaries. It defines the design and validation gates those binaries must satisfy before they are treated as shippable.

## Shared family constraints

Every new style must:

- preserve the Kognabo SemiSerif structure chosen in `docs/concept-selection.md`
- keep `I`, `l`, `1`, `O`, and `0` clearly distinct
- preserve OCR resilience at small UI sizes
- keep vertical metrics intentional across the family
- avoid synthetic emboldening or software-slanted output as production assets
- remain readable in UI labels, dialog, headings, and number-heavy screens

## Bold

### Design intent

Bold should feel sturdier and more assertive, not merely darker.

### Required changes

- thicken stems, joins, and flare terminals proportionally
- enlarge counters enough to avoid fill-in at small sizes
- rebalance punctuation so commas, periods, and quotes do not blob together
- widen narrow joins that would collapse under compression
- re-check spacing so words do not darken into an even bar

### Failure signs

- `8`, `B`, and `S` lose internal separation
- lowercase `a`, `e`, and `s` close up at UI sizes
- bold numerals overpower surrounding symbols or punctuation

## Italic

### Design intent

Italic should read as a true companion style for emphasis, dialog aside text, lore, and UI state changes.

### Required changes

- redraw forms for an italic rhythm instead of applying a simple slant
- adjust serif and terminal direction so joins still look intentional
- preserve clear differentiation between `I`, `l`, `1`, `O`, and `0`
- keep punctuation, parentheses, and quote marks balanced in angled text
- review problem pairs such as `rn`, `ri`, `cl`, and `vv`

### Failure signs

- upright structures look merely skewed
- lowercase forms become ambiguous in compressed screenshots
- angled punctuation destabilizes line color or readability

## Bold Italic

### Design intent

Bold Italic should combine the weight and movement of the previous two styles without compounding their weaknesses.

### Required changes

- redraw the style as its own master or source, not as a generated combination
- preserve counters and joins that survive both heavier weight and italic movement
- keep emphasis clear without sacrificing UI legibility at small sizes

### Failure signs

- counters collapse faster than either Bold or Italic alone
- emphasis looks noisy in dense UI strings
- ambiguous glyph pairs regress compared with Regular

## Metrics and naming gates

Before shipping any new style:

- confirm naming metadata stays aligned with `docs/naming.md`
- confirm internal font version strings match package metadata
- confirm vertical metrics remain intentionally aligned across the family
- confirm CSS and package manifests describe each style correctly
- confirm web subsets and showcase assets regenerate cleanly

## Validation matrix

Each new style should be checked with at least these review passes:

1. **Raster review:** 10px, 12px, 14px, 18px UI text on light and dark surfaces
2. **Contrast review:** low-contrast, high-contrast, and compressed screenshot conditions
3. **Ambiguity review:** `Il1`, `O0`, `S5`, `B8`, `rn/m`, `cl/d`, `vv/w`
4. **Numeric review:** timers, coordinates, prices, tables, and damage values
5. **OCR review:** run the OCR readability flow against style-specific specimen output
6. **Specimen review:** headings, body copy, dialog, stat lines, and button labels

## Suggested specimen strings

Use these when new style binaries are ready:

- `ILLUSION L1 · O0B8 · SAVE SLOT 05`
- `Quest Log: Return to the Iron Vale before 10:30.`
- `HP 108 · MP 64 · Gold 2,450 · Crit +12%`
- `The silver lantern burned low in the rain.`
- `Room B08 · Code IL-17 · Valve 5S`

## Done criteria for issue work

A style-expansion pull request is not complete until it includes:

- source updates for the new style binaries
- regenerated package and showcase outputs
- validation evidence for readability and OCR behavior
- updated docs if metrics, naming, or feature support changed
