# OpenType Feature Allocation

## Purpose

Reserve Kognabo feature tags deliberately before production font binaries start advertising them.

## Current allocation

### Helper-only scaffold already generated

These helpers ship today in CSS, the interactive showcase, and `dist/open-type-features.json`:

- `tnum`
- `pnum`
- `lnum`
- `onum`
- `zero`
- `frac`
- `ordn`
- `liga`

Treat them as evaluation helpers until generated binaries prove the feature exists.

### Reserved for coherent Kognabo identity work

- `ss01`: primary Kognabo branding alternates
- `ss02`: optional second stylistic direction if it earns a clear use case
- `salt`: single-glyph alternates that do not belong to a full stylistic set

### Reserved for future character variants

- `cv01`: ambiguous-character alternate if `I`, `l`, `1`, `O`, `0`, `S`, `5`, `B`, `8`, `rn`, or `m` needs an optional form
- `cv02` and later: assign only when one Unicode character or a tightly related group needs a stable optional form

### Intentionally unassigned

Leave `ss03` through `ss20` unused until a real set exists.

Do not burn a stylistic-set tag for:

- a one-off experiment
- a mixed bag of unrelated alternates
- functionality already better expressed as `salt` or `cvXX`

## Allocation rules

- Keep default glyphs optimized for readability, OCR resilience, and predictable UI rendering.
- Use `ssXX` only for a coherent named treatment with a documented purpose.
- Use `salt` for discoverable single-glyph alternates that do not imply a broader visual mode.
- Use `cvXX` only when users may reasonably want an alternate form of a specific character.
- Document every assigned tag, affected glyphs, and intended default state before advertising support.
- Do not mark a feature as supported in releases until generated binaries, specimens, and OCR checks verify it.

## Validation before activation

Before moving any reserved tag from planning to supported:

- verify the feature exists in generated binaries
- compare default and enabled output in the showcase
- test small sizes and contrast extremes
- run OCR checks on affected strings
- record the adopted glyph list in docs and the wiki
