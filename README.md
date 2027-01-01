# AvioWeave Typeface

<img src="icon.svg" width="72" height="72" alt="icon" align="right">


Ported as-is from `@kognabo/font`
(git.lewismoten.com, kognabo org). No name collision found on GitHub (`avioweave/typeface` was free)
or with Lewis's unrelated Front Royal Street Atlas project.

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
  pre-composed vulgar fractions, contextual ordinals (1a → 1ª), tabular/proportional/lining
  numeral variants. Verified by actually running `npm run build:fonts` and
  inspecting the real output with `fontTools`: `fonts/Kognabo-Regular.ttf` (identical to the one
  shipped in `docs/fonts/` for the live specimen) loads cleanly with `GPOS` (`kern`) and `GSUB`
  (`liga`, `frac`, `lnum`, `ordn`, `pnum`, `tnum`, `zero`) tables present, 313 glyphs, `fsType = 0`.
  **Not yet built, despite earlier claims otherwise: oldstyle numerals (`onum`)** — checked with
  `fontTools` across all six shipped weights/styles (Regular/Bold/Italic/BoldItalic/Mono/
  Variable), none has an `onum` feature or any oldstyle-figure glyphs. The live specimen used to
  show an "Oldstyle" row that silently rendered identical to "Lining" because of this; fixed in
  this audit to say so honestly instead.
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
typeface.

**Resolved by this audit:** the shipping `Kognabo-Regular.ttf` (the one actually built by
`npm run build:fonts` and shipped in `fonts/` and `docs/fonts/`) does not trace back to any of
the four named A–D concepts at all — `scripts/generate-regular.mjs` builds it from
`scripts/type/directions/08-superellipse.mjs`, one of the 14 later "direction" explorations
layered on top of the concept stage, not from Concept A/B/C/D. There is also no 386-glyph
`Kognabo-Regular.ttf` sitting in `test/fixtures/` — that directory holds only JSON/CSS snapshot
output (`font-manifest.json`, `font.css`, etc.), no font binary at all; the earlier claim that one
existed there (with 386 glyphs) was wrong, likely confused with the real 313-glyph shipping font
described above. The concept-vs-direction naming question from Kognabo's own backlog is still
open, but "which file is actually shipping and what is it built from" is now a verified fact, not
a guess.

### What was left behind in the port

`CHANGELOG.md` and `AGENTS.md` (Kognabo's own process notes, not applicable here). The Kognabo-
specific Forgejo CI workflow checks (`check:forgejo-auth`, `check:workflow-timeouts`,
`deploy-ssh-diagnostics.test.mjs`, `deploy-smoke-test.test.mjs`) were *claimed* removed by an
earlier revision of this note but actually still shipped, wired into `package.json` and into
`npm test`'s glob, and asserted against `.forgejo/workflows/{build,deploy}.yml` — files that
don't exist anywhere in this repo (there is no `.forgejo/` or `.github/workflows/` at all; GitHub
Pages deploys `docs/` automatically with no custom workflow). That caused 18 real test failures
on every fresh clone. This audit actually deleted those files and the dead `package.json` script
wiring — see AUDIT.md.

`@kognabo/lab-controls` (private-registry devDependency, used only by the web showcase/dev app)
is a live, unresolved blocker, not a past-tense "left behind": `git.lewismoten.com` (the private
registry it's pinned to) no longer exists, so a plain `npm install` used to fail outright. This
audit moved it to `optionalDependencies` so the rest of the package installs and tests cleanly,
but `npm run build:showcase` / `npm run dev` (the in-browser font lab, not the live specimen in
`docs/`) still cannot build until either that registry comes back or
[`avioweave/ui-controls`](https://github.com/avioweave/ui-controls) — which already has a real,
matching port of the same library (confirmed: its `app`/`layout` subpaths export the exact
symbols `dev/src/lab/` imports) — gets published to npm and the import gets swapped. See
AUDIT.md.

The `repo/` branding assets (Kognabo's own logo) were correctly left out, but
`dev/src/lab/ui-shell.tsx` still imported a logo from the now-nonexistent `repo/` path instead of
the repo's own `dev/public/repo-logo-masked.png`. Fixed in this audit.

### Independently re-run by this audit

The full pipeline was actually executed end to end, not just asserted: `npm install` (after the
`optionalDependencies` fix above), `npm run build:fonts` (generates `fonts/*.ttf`, all 14
`directions/*.ttf`), `npm run build:package`, `npm test` (531 tests, 0 failures after removing
the dead Forgejo-CI files — see AUDIT.md), and `npm run check:winding` /
`npm run check:coverage-ordering` all pass clean. `fonts/*.ttf` and `docs/fonts/*.ttf` were
byte-compared and are identical, so the live specimen at
`https://avioweave.github.io/typeface/` is genuinely serving the current build, not stale
binaries. `npm run validate` and `npm run verify:showcase-routing` both additionally require
`showcase-static/` (from `npm run build:showcase`), which is blocked on the
`@kognabo/lab-controls` registry/publish question below — see AUDIT.md for the honest state of
that gap instead of a blanket "pipeline verified" claim.

## Vision

Every AvioWeave UI surface currently uses system fonts or ad hoc choices. A single, well-tested,
permissively-licensed, OCR-readable family would serve all of them: cockpit HUD overlays (where
small-size legibility and ambiguous-digit disambiguation matter most), Ground School's reading
material, Trace's field annotations, and every repo's demo/showcase site typography.

Before this goes further:
1. Resolve the concept-selection question Kognabo itself left open — either replace the scorecard
   per #135/#138's direction, or make a simpler reading-size-only call (the scorecard's own
   finding was that all four look alike anyway).
2. ~~Confirm whether the 386-glyph `Kognabo-Regular.ttf` found in test fixtures is actually the
   expanded build of one of the four concepts~~ — resolved by this audit: there is no such file in
   test fixtures, and the real shipping font traces to the `08-superellipse` direction, not to any
   of the four named concepts. See "Honest status" above.
3. Decide Bold/Italic/variable-font priority — the pipeline scripts exist
   (`build:bold`, `build:italic`, `build:variable`, `build:mono`) and this audit confirmed they
   all run clean as part of `npm run build:fonts` (which chains bold → italic → bold-italic →
   mono → variable), producing real, validated `fonts/Kognabo-{Bold,Italic,BoldItalic,Mono,
   Variable}.ttf`. What's still undecided is priority/polish, not whether the scripts work.

## License

MIT. See `docs/licensing.md` and `docs/glyph-provenance.md` for the no-third-party-glyph-tracing
rule this family was built under.
