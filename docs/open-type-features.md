# OpenType Feature Helpers

## Purpose

This repo now ships stable CSS helper classes and a generated showcase section for feature evaluation before the first production Kognabo binaries land.

## Current state

- Generated `dist/font.css` includes helper classes for `kern`, `tnum`, `pnum`, `lnum`, `onum`, `zero`, `frac`, `ordn`, and `liga`.
- `kern` is implemented in the font binary: `scripts/python/add-kerning.py` compiles a class-based GPOS `kern` feature (via fontTools `feaLib`) onto the TTF right after `scripts/expand-latin-set.mjs` writes it, covering common Latin pairs (`AV`, `AW`, `AY`, `AT`, `To`, `Tr`, `LT`, `LV`, `Fa`, `Pa`, `ry`, punctuation after tall/diagonal letters, and quote pairs). Unlike the numeral/ligature helpers below, `kern` is on by default in browsers, so its CSS helper exists mainly to allow explicit comparisons.
- `lnum` is implemented in the font binary as an identity GSUB substitution. The default digits are already lining (uppercase-aligned), so the feature exists for explicit selection in CSS.
- `zero` is implemented in the font binary. It substitutes the default dotted zero with a diagonal-slash alternate for disambiguation from uppercase O in codes and technical text.
- `liga` is implemented in the font binary. Standard f-ligatures (`fi`, `fl`, `ff`, `ffi`, `ffl`) are registered as GSUB ligature substitutions and enabled by default in browsers. The ligature glyphs overlap component letters for tighter spacing and suppress the i-dot when it falls under f's hook.
- `frac` is implemented in the font binary. Digit-slash-digit sequences are substituted with pre-composed vulgar fraction glyphs when the feature is active. Supported fractions: ½, ⅓, ⅔, ¼, ¾, ⅕, ⅖, ⅗, ⅘, ⅙, ⅚, ⅛, ⅜, ⅝, ⅞. A dedicated fraction slash glyph (U+2044) is also provided.
- `ordn` is implemented in the font binary using a chaining contextual substitution. Lowercase a and o are substituted with their superscript ordinal forms (ordfeminine ª and ordmasculine º) only when preceded by a digit (e.g. 1a → 1ª, 2o → 2º). This prevents global replacement of every a/o in running text.
- `docs/open-type-feature-allocation.md` reserves future stylistic-set and character-variant tags so helper scaffolding does not drift into arbitrary naming later.
- Generated `dist/open-type-features.json` records the helper scaffold in a machine-readable manifest.
- The generated showcase includes an interactive specimen section that toggles those helpers against realistic UI strings.
- These helpers are a compatibility scaffold, not a claim that the current binaries already implement every feature.
- Before marking any feature complete, validate the actual font binaries, OCR behavior, and fallback behavior.

## Helper classes

- `.kognabo-font`
- `.kognabo-feature-kerning`
- `.kognabo-feature-tabular`
- `.kognabo-feature-proportional`
- `.kognabo-feature-lining`
- `.kognabo-feature-oldstyle`
- `.kognabo-feature-slashed-zero`
- `.kognabo-feature-fractions`
- `.kognabo-feature-ordinals`
- `.kognabo-feature-common-ligatures`
- `.kognabo-feature-no-ligatures`

The generated showcase now includes both ligatures-on and ligatures-off toggles so OCR checks and before/after comparisons do not rely on browser defaults.

## Generated manifest

- File: `dist/open-type-features.json`
- Package export: `@kognabo/font/open-type-features.json`
- Status values remain `helper-only` until generated binaries prove the feature exists.
- `advertised: false` means the repo ships CSS/showcase scaffolding but does not yet claim production font support.
- Ligature helper entries intentionally share the `liga` tag and use `helperMode` plus `comparisonGroup` to describe the enable/disable comparison pair.

## Usage examples

```html
<p class="kognabo-font kognabo-feature-kerning">AVATAR · Waterfall Tavern · "Year 2026"</p>
<p class="kognabo-font kognabo-feature-tabular">HP 8 · MP 13 · Gold 1050</p>
<p class="kognabo-font kognabo-feature-slashed-zero">O0 · B08 · Room 101</p>
<p class="kognabo-font kognabo-feature-lining">LEVEL 12 · HP 1050 · CODEX 2026</p>
<p class="kognabo-font kognabo-feature-oldstyle">Chapter 3 · Volume 12 · Year 2026</p>
<p class="kognabo-font kognabo-feature-fractions">Potion 1/2 · Progress 12/25</p>
<p class="kognabo-font kognabo-feature-ordinals">1st Quest · 2nd Wave · 3rd Gate</p>
<p class="kognabo-font kognabo-feature-common-ligatures">office flow affix raffle</p>
<p class="kognabo-font kognabo-feature-no-ligatures">office flow affix raffle</p>
```

## Validation checklist

- Confirm the binary exposes the expected OpenType feature.
- Compare enabled vs disabled output in the generated showcase.
- Re-check ambiguous glyphs at small sizes and contrast extremes.
- Run OCR checks before treating a ligature or alternate as shippable.
- Document which features are default, optional, or deferred.
