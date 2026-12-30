# AvioWeave Typeface

> **Working codename — not yet confirmed by Lewis.** This repo vendors and integrates
> `kognabo/font` (git.lewismoten.com, kognabo org) for the AvioWeave family; the
> AvioWeave name/scope for this repo hasn't been reviewed by Lewis yet. No name
> collision found on GitHub (`avioweave/typeface` was free) or with Lewis's unrelated
> Front Royal Street Atlas project.

This is **not** an AvioWeave-original typeface. It is AvioWeave's vendored copy of the
**Kognabo** type family — a mature, MIT-licensed, custom-drawn font family built by the
`kognabo/font` project, carried in so every AvioWeave UI, HUD, and in-world text surface
can use it without each repo re-solving font licensing, OCR legibility, and OpenType
feature work from scratch.

Part of the [AvioWeave](https://github.com/avioweave) family.

## This corrects an earlier, inaccurate port

A prior version of this repo described Kognabo as an unfinished project stuck on
"4 unresolved design concepts," ported from a stale, shallow look at the source. That
was wrong. As of `kognabo/font` commit `4497943` (400+ merged PRs), Kognabo ships a
real, engineered family with real OpenType features — the 4 concept fonts are historical
design exploration that the shipped family has already superseded, not an open decision.
This port replaces that README and adds the actual shipped binaries and manifests the
old port never carried over. See "What was left behind" below for what's intentionally
still not here.

## What's actually in this repo

### The shipped family (`fonts/`)

`Kognabo-Regular.ttf`, `Kognabo-Bold.ttf`, `Kognabo-Italic.ttf`, `Kognabo-BoldItalic.ttf`,
`Kognabo-Mono.ttf`, `Kognabo-Variable.ttf` — vendored directly from `kognabo/font`'s
`fonts/` directory at commit `4497943`. Verified in this port with `fontTools`:

| File | Glyphs | Outline | Notable tables |
|---|---|---|---|
| Kognabo-Regular.ttf | 313 | CFF | `GSUB`, `GPOS` |
| Kognabo-Bold.ttf | 313 | CFF | `GSUB`, `GPOS` |
| Kognabo-Italic.ttf | 313 | CFF | `GSUB`, `GPOS` |
| Kognabo-BoldItalic.ttf | 313 | CFF | `GSUB`, `GPOS` |
| Kognabo-Mono.ttf | 332 | CFF | `GSUB` (no `GPOS`/kerning — expected for a monospaced face) |
| Kognabo-Variable.ttf | 313 | TrueType (glyf) | `fvar`, `gvar`, `HVAR`, `STAT` — a real variable-font axis, not a renamed static instance |

Every binary stamps `fsType = 0` (unrestricted embedding, verified on `Kognabo-Regular.ttf`),
matching the MIT license.

**Important provenance note:** `kognabo/font`'s own `.gitignore` excludes `fonts/*.ttf`
and `dist/` — they're build outputs of `npm run build`, not committed to the upstream
Forgejo history. There is no upstream commit that pins these exact binary bytes; this
port vendors the built snapshot found in the source checkout as of reading commit
`4497943`, and documents that fact instead of implying a tighter provenance than exists.
Rebuild from source with the toolchain in `docs/build-dependencies.md` to regenerate.

### Historical concept fonts (`concepts/`) — kept, correctly framed

`KognaboConceptA-Humanist`, `ConceptB-Geometric`, `ConceptC-GameTech`,
`ConceptD-SemiSerif` (Regular only, 73 glyphs each, Basic Latin only) are the pre-production
design exploration that came before the shipped family above. `docs/concept-selection.md`
originally picked Concept D, but that document is itself marked **Superseded** in the
source repo — the scoring method didn't correlate with how the fonts actually render (all
four scored 52–62/75 while looking near-identical), and `docs/evaluation-scorecard.md`
carries the same superseded banner, pointing at kognabo issues #135/#138 for the intended
replacement process. None of that blocks anything today: the shipped family moved past
concept selection entirely to a single engineered family with real kerning, ligatures,
and numeral features. The earlier AvioWeave port treated this unresolved-scorecard history
as if it meant the *whole font* was unresolved — it doesn't. Concepts are kept here purely
as design history, not as a pending decision.

### OpenType features — verified in the binary, not just claimed

Per `docs/open-type-features.md`, `docs/open-type-feature-allocation.md`, and
`dist/open-type-features.json`, cross-checked in this port against `Kognabo-Regular.ttf`'s
actual `GSUB`/`GPOS` tables:

- **Implemented in the binary (confirmed GSUB/GPOS tags: `kern`, `tnum`, `pnum`, `lnum`,
  `zero`, `frac`, `ordn`, `liga`):**
  - `kern` (GPOS) — class-based kerning for AV/AW/AY/AT/To/Tr/LT/LV/Fa/Pa/ry/re and
    quote/punctuation pairs. On by default.
  - `liga` — standard f-ligatures (fi, fl, ff, ffi, ffl), on by default, with an explicit
    disable path for OCR/before-after comparisons.
  - `zero` — diagonal-slash slashed zero, disambiguating `0` from `O`.
  - `frac` — pre-composed vulgar fractions (½ ⅓ ⅔ ¼ ¾ ⅕ ⅖ ⅗ ⅘ ⅙ ⅚ ⅛ ⅜ ⅝ ⅞) plus a
    dedicated fraction-slash glyph (U+2044).
  - `ordn` — contextual ordinal substitution (`1a` → `1ª`, `2o` → `2º`), gated on a
    preceding digit so it doesn't rewrite every `a`/`o` in running text.
  - `tnum` / `pnum` / `lnum` — tabular, proportional, and lining numeral variants.
- **Not yet implemented, CSS/showcase scaffolding only:** `onum` (old-style figures) —
  `dist/open-type-features.json` marks it `"status": "helper-only"`,
  `"advertised": false`. Don't claim old-style numerals exist in the binary; they don't yet.
- **Reserved, not yet assigned to anything (`docs/open-type-feature-allocation.md`):**
  `ss01`/`ss02` (Kognabo branding alternates), `salt` (single-glyph alternates), `cv01`+
  (ambiguous-character alternates for I/l/1, O/0, S/5, B/8, rn/m). These tags are
  deliberately unassigned until a real design exists — don't invent stylistic sets that
  aren't there.

### Unicode coverage (`dist/unicode-coverage.json`)

284 required code points fully covered (`missingRequiredCodePoints: []`), verified by
glyph inspection on the 6 shipped `.ttf` files (the 12 `.woff2` subset artifacts are
reported via filename-derived fallback, not direct glyph inspection):

- Basic Latin (`U+0000–U+007F`, 128 code points)
- Latin-1 Supplement (`U+0080–U+00FF`, 128 code points)
- 11 common typographic symbols (dashes, quotes, bullet, ellipsis, primes, trademark)
- 7 common currency symbols
- 12 common mathematical symbols
- Plus vulgar-fraction glyphs (⅓ ⅔ ⅕–⅝ etc.) and the fraction slash, beyond the formally
  required set, backing the `frac` feature above.

### Vertical metrics — one known, unresolved mismatch (`dist/vertical-metrics.json`)

The manifest's own status is `"mismatched"`. `Kognabo-Mono.ttf` differs from the other
five styles on `usWinAscent` (880 vs. 890), `sxHeight` (500 vs. 510), and `sCapHeight`
(700 vs. 710). This is a real, currently-open inconsistency in the upstream project —
carried over honestly, not smoothed over. If AvioWeave mixes Mono with the other styles
in one UI, expect a small baseline/line-height difference until upstream fixes it.

### Font atlases for game rendering (`docs/font-atlases.md`)

Directly relevant to every AvioWeave 3D/UI repo that renders text in WebGL or Three.js.
`npm run build:atlas` generates SDF (signed distance field) texture atlases — BMFont-JSON
compatible, usable with `three-bmfont-text`, `troika-three-text`, or
`three-msdf-text-utils` — so text stays sharp at any zoom/camera distance without
per-frame rasterization. Defaults: single-channel SDF (no MSDF — needs a native
`msdfgen` binary not guaranteed in all build environments), 2048×2048 texture, Basic
Latin + Latin-1 charset, fingerprint-based caching so unchanged fonts skip regeneration.
Atlas builds are **not** tracked in this port (they're regenerable build output, same as
upstream); the generator script (`scripts/generate-atlas.mjs` /
`scripts/python/generate-atlas.py`) came over with the rest of `scripts/`.

### OCR-readability tooling (`scripts/ocr-readability.mjs`, `scripts/python/ocr-readability-test.py`)

A repeatable OCR pipeline (Tesseract-backed) for exactly the kind of legibility
verification AvioWeave dashboards and cockpit/HUD signage need: renders specimen text,
OCRs it back, and scores per-label accuracy (with `punctuation` and `L/l` excluded from
the pass/fail threshold by default — both are legitimately hard for OCR regardless of
font quality). `npm run test:ocr` runs it per packaged style at a 0.45 threshold;
`runOcrTests()` defaults to 0.8 when called directly. Needs `tesseract-ocr` installed
(`apt-get install -y tesseract-ocr`) plus the Python OCR requirements in
`docs/build-dependencies.md`. This approach — not just the Kognabo-specific output — is
the reusable pattern worth carrying to any AvioWeave repo needing sign/dashboard legibility
scoring, even for fonts other than Kognabo.

### Licensing and naming — carried over, not reinterpreted

- **License:** MIT (`LICENSE`, `docs/licensing.md`). Copyright holder is `kognabo`
  (`Copyright (c) 2026 kognabo` — unchanged from upstream; this port does not
  reassign copyright).
- **The fonts are still named "Kognabo," not "AvioWeave."** `docs/naming.md`'s
  `namingPolicy` stamps `familyName: 'Kognabo'`, `manufacturer`/`designer: 'Kognabo
  Contributors'`, and a `vendorUrl`/`designerUrl` pointing at
  `git.lewismoten.com/kognabo/font` into every binary's `name` table — verified in this
  port (`fontTools` reads `Kognabo` / `Kognabo Mono` back out of the `name` table on the
  vendored binaries). **AvioWeave does not rename or rebrand this family as its own
  original work.** This repo is an integration/vendoring fork: same font, same MIT terms,
  same copyright holder, credited as such — not a claim that "AvioWeave" owns the Kognabo
  typeface brand.
- **`fsType = 0`** (unrestricted embedding) on every binary, matching MIT. Verified via
  `fontTools` on `Kognabo-Regular.ttf` in this port.
- **Glyph provenance (`docs/glyph-provenance.md`):** no third-party glyph tracing rule,
  unchanged. `THIRD_PARTY_NOTICES.md` states the repo "ships no known copied or adapted
  third-party font source implementations" — carried over as-is; no additional licensing
  obligation is triggered by this port.

## What was left behind in this port

- `@kognabo/lab-controls` (private-registry devDependency for the web showcase/dev app —
  see `avioweave/ui-controls` for AvioWeave's own port of that library).
- Kognabo-specific Forgejo CI checks (`check:forgejo-auth`, `check:workflow-timeouts`),
  `CHANGELOG.md`, `AGENTS.md` (Kognabo's own process notes, not applicable here), and the
  `repo/` branding assets (Kognabo's own logo).
- `directions/` (10 experimental type-direction exploration binaries — neo-grotesque,
  humanist, geometric, several mechanical variants, high-contrast, rounded, condensed-ui,
  superellipse) and `validation/mechanical/` — pre-family-selection design exploration
  that the shipped family has already superseded. The generator scripts for these
  (`scripts/generate-directions.mjs`, `scripts/type/directions/*.mjs`) did come over with
  the rest of `scripts/`, so this history is regenerable here if Lewis wants to inspect it.
- `showcase-static/` build output and the Vite dev app's generated favicon/OG-image assets
  — regenerable, not canonical.

## Not independently re-run in this port

The full `npm run build` / `npm run verify` pipeline (needs Python + `fontTools` +
`brotli` + Tesseract + several other tools) was **not** re-executed end-to-end here. What
*was* verified directly, with `fontTools`, against the vendored binaries: glyph counts,
table presence (`GSUB`/`GPOS`/`fvar`/`gvar`/`HVAR`/`STAT`), `fsType`, and `name`-table
family/manufacturer strings, all reported above. Run the real pipeline (see
`docs/build-dependencies.md`) before trusting build reproducibility further, and before
shipping any new style — `docs/style-expansion-plan.md`'s validation matrix (raster,
contrast, ambiguity, numeric, OCR, specimen review) was defined for Bold/Italic/Bold
Italic before those binaries existed; nothing in this port confirms it was run against
the binaries that now exist, only that the binaries load and expose the expected glyph
counts and tables.

## Vision

Every AvioWeave UI surface currently uses system fonts or ad hoc choices. Kognabo gives
all of them one well-tested, permissively-licensed, OCR-readable family: cockpit HUD
overlays (where small-size legibility and ambiguous-digit disambiguation matter most),
Ground School's reading material, Trace's field annotations, in-world 3D text via the
SDF atlas pipeline, and every repo's demo/showcase site typography.

Open items worth tracking here, not blockers:

1. Resolve the `Kognabo-Mono.ttf` vertical-metrics mismatch (`dist/vertical-metrics.json`)
   before mixing Mono with the other styles in one UI.
2. Decide whether AvioWeave needs MSDF atlases (sharper corners, needs a native
   `msdfgen` build) over the current single-channel SDF default.
3. Run the OCR/raster/contrast validation matrix end-to-end against the actual shipped
   binaries (not just confirm they load) before treating any style as production-ready
   in an AvioWeave surface.
4. Pick a concrete AvioWeave-side source commit/version pin once `kognabo/font` starts
   tagging releases, since the upstream binaries themselves aren't git-tracked.

## License

MIT. See `docs/licensing.md` and `docs/glyph-provenance.md`. Copyright remains with
Kognabo Contributors (see `LICENSE`) — this repo vendors and integrates that work under
its own MIT terms, it does not reassign authorship or brand it as AvioWeave-original.
