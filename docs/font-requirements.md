# Font Requirements and Design Constraints

## Scope

`@kognabo/font` exists to design, validate, package, and eventually publish the Kognabo type family for platform UI, games, and related web surfaces.

## Primary use cases

- game UI
- dialog and readable body text
- headings and section labels
- minigames and score/timer displays
- branding and platform identity

## Initial character coverage

The first usable target is Latin-based:

- Basic Latin
- Latin-1 Supplement
- common punctuation
- common currency symbols
- common mathematical and typographic symbols
- accented Latin characters needed for major Western European languages

Initial build reporting should treat that target as this exact required set:

- `U+0000-U+007F` Basic Latin
- `U+0080-U+00FF` Latin-1 Supplement
- `U+2013`, `U+2014`, `U+2018`, `U+2019`, `U+201C`, `U+201D`, `U+2022`, `U+2026`, `U+2032`, `U+2033`, `U+2122`
- `U+20A0`, `U+20A1`, `U+20A3`, `U+20A4`, `U+20A7`, `U+20AA`, `U+20AC`
- `U+00D7`, `U+00F7`, `U+2202`, `U+2206`, `U+220F`, `U+2211`, `U+221A`, `U+221E`, `U+2248`, `U+2260`, `U+2264`, `U+2265`

Keep `dist/unicode-coverage.json` aligned with packaged artifacts until a glyph-level coverage check replaces the filename-derived report.

## Readability requirements

- The font must remain readable at small UI sizes.
- Readability must be checked in rasterized output, not only enlarged vectors.
- Contrast extremes, compression artifacts, and blurred or scaled screenshots matter.
- Thin, regular, and bold text should all be checked against realistic game and platform surfaces.

## Ambiguous glyph policy

The design must strongly distinguish ambiguous characters, especially:

- `I`, `l`, `1`
- `O`, `0`
- `S`, `5`
- `B`, `8`
- `rn`, `m`

This is required for both human readability and OCR resilience.

## OCR requirement

OCR readability is a design requirement, not a bonus.

The repository should support repeatable OCR-oriented specimen testing so the family can be evaluated across:

- normal UI text
- headings
- technical/code-like strings
- low-resolution captures
- compressed images

## Family planning

The design must account for future expansion into:

- Bold
- Italic
- Bold Italic
- multilingual coverage
- tabular and proportional numerals
- ligatures and other OpenType features
- a possible monospaced companion family

Bold and Italic should be intentionally designed, not mechanically distorted. See `docs/style-expansion-plan.md` for the first style-expansion gates.

## Output and distribution targets

The repository should be able to produce and validate at least these formats as the build pipeline matures:

- WOFF2
- WOFF
- TTF

Other artifacts such as specimens, manifests, coverage reports, and web showcase assets should be reproducible from source.

## Constraints

- Keep licensing and provenance explicit.
- Follow `docs/glyph-provenance.md` for any external influence on glyph work.
- Do not copy third-party glyph outlines or commercial font data without clear authorization and documentation.
- Prefer deterministic build steps and reproducible outputs.
- Keep repo documentation, wiki guidance, and package metadata aligned as the project grows.
