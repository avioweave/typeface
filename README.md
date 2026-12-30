# AvioWeave Typeface

> **Working codename — not yet confirmed by Lewis.** Ported as-is from `@kognabo/font`
> (git.lewismoten.com, kognabo org); the AvioWeave name/scope hasn't been reviewed by Lewis yet.
> No name collision found on GitHub (`avioweave/typeface` was free) or with Lewis's unrelated
> Front Royal Street Atlas project.

A custom type family, designed from scratch specifically to avoid third-party font licensing
risk and to carry OpenType features most UI fonts don't bother with, built for game UI, HUDs and
platform branding. MIT. Original outlines — not traced or derived from any commercial or
unclear-license font (`docs/glyph-provenance.md` has the explicit no-tracing rule and review
checklist).

Part of the [AvioWeave](https://github.com/avioweave) family.

## What makes it worth a look

- **OCR readability is a hard design requirement, not a nice-to-have.** The family is built to
  stay machine-readable when rasterized, compressed, or scaled down — tested with a repeatable
  OCR pipeline (`scripts/python/ocr-readability-test.py`), not just eyeballed.
- **Deliberate disambiguation** of `I`/`l`/`1`, `O`/`0`, `S`/`5`, `B`/`8`, `rn`/`m` — both for
  human readability at small UI sizes and for OCR resilience.
- **Real OpenType features, implemented in the binary (not just claimed):** kerning (GPOS, tuned
  pairs like AV/AW/AY/To/Tr/LT/LV), slashed zero, standard ligatures (fi/fl/ff/ffi/ffl),
  pre-composed vulgar fractions, contextual ordinals (1a → 1ª), with tabular/proportional/lining/
  oldstyle numeral variants staged. Verified in this port: `fontTools` loads
  `test/fixtures/showcase-snapshot/package-output/fonts/Kognabo-Regular.ttf` cleanly with
  `GPOS`/`GSUB` tables present and 386 glyphs.
- **`fsType = 0`** (unrestricted embedding) stamped on every build, matching the MIT license —
  checked by `scripts/validate-font-build.mjs`, not just asserted in docs.
- A real Python (fontTools) + Node build pipeline: 73 scripts covering build, proofing,
  OCR/raster/contrast/spacing tests, bold/italic/mono/variable-font generation, and a web
  showcase.

## Honest status — this is NOT a finished, ship-it font yet

Four design concepts exist (`concepts/KognaboConcept{A-Humanist,B-Geometric,C-GameTech,
D-SemiSerif}-Regular.ttf`, verified loadable, 73 glyphs each — Basic Latin only, pre-feature-
expansion). **The project's own evaluation scorecard (`docs/evaluation-scorecard.md`) declares
itself superseded**: all four concepts scored 52–62/75 on the original rubric, yet are
near-indistinguishable when actually rendered at reading size — meaning the scorecard wasn't
measuring the design, and Kognabo's own tracker (issues #135, #138) calls for a replacement
process that hadn't landed as of this port. So: no concept has been chosen as "the" AvioWeave
typeface. The more complete 386-glyph `Kognabo-Regular.ttf` with real kerning/ligatures found in
the test fixtures is further along than any of the four named concepts, but it's sitting in a
test-snapshot directory, not flagged anywhere as the resolved winner — don't assume it's the
answer without checking which concept it actually traces back to.

### What was left behind in the port

`@kognabo/lab-controls` (private-registry devDependency, used only by the web showcase/dev app —
see `avioweave/ui-controls` for AvioWeave's own port of that library, which could replace it if
the showcase gets rebuilt here), the Kognabo-specific Forgejo CI workflow checks
(`check:forgejo-auth`, `check:workflow-timeouts`), `CHANGELOG.md` and `AGENTS.md` (Kognabo's own
process notes, not applicable here), and the `repo/` branding assets (Kognabo's own logo).

### Not independently re-run in this port

The full `npm run build` / `npm run verify` pipeline (requires Python + fontTools + several other
tools) was not re-executed end-to-end here. What *was* verified: both concept TTFs and the
showcase-snapshot `Kognabo-Regular.ttf` load cleanly under `fontTools.ttLib.TTFont` with the
expected tables and glyph counts. Run the real pipeline before trusting build output further.

## Vision

Every AvioWeave UI surface currently uses system fonts or ad hoc choices. A single, well-tested,
permissively-licensed, OCR-readable family would serve all of them: cockpit HUD overlays (where
small-size legibility and ambiguous-digit disambiguation matter most), Ground School's reading
material, Trace's field annotations, and every repo's demo/showcase site typography.

Before this goes further:
1. Resolve the concept-selection question Kognabo itself left open — either replace the scorecard
   per #135/#138's direction, or make a simpler reading-size-only call (the scorecard's own
   finding was that all four look alike anyway).
2. Confirm whether the 386-glyph `Kognabo-Regular.ttf` found in test fixtures is actually the
   expanded build of one of the four concepts, and if so, finish wiring that concept's identity
   through consistently.
3. Decide Bold/Italic/variable-font priority — the pipeline scripts exist
   (`build:bold`, `build:italic`, `build:variable`, `build:mono`) but weren't verified in this port.

## License

MIT. See `docs/licensing.md` and `docs/glyph-provenance.md` for the no-third-party-glyph-tracing
rule this family was built under.
