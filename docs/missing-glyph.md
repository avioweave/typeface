# Missing-glyph review

## Purpose

Track the requirement for an intentional `.notdef` glyph before Kognabo font binaries are treated as release-ready.

## Requirement

- Do not accept a tool-generated fallback missing-glyph shape as the final answer.
- Ship a deliberate `.notdef` design that is easy to notice in UI captures, browser previews, OCR tests, and specimens.
- Keep the missing-glyph design consistent across packaged TTF/OTF/WOFF/WOFF2 outputs.

## Why this matters

- Unsupported-character bugs should fail loudly.
- OCR and screenshot reviews work better when missing glyphs are unmistakable.
- A custom `.notdef` glyph reduces the chance that a missing character is mistaken for a valid narrow symbol or empty box from some other fallback layer.

## Review checklist

- Render unsupported code points through packaged binaries, not only through source editors.
- Verify at least `U+0378`, `U+0379`, and `U+E000` so the test does not accidentally hit a supported glyph.
- Check the shape at small UI sizes, dark/light contrast extremes, and rasterized screenshots.
- Confirm the same missing-glyph shape appears in specimens, CSS previews, and app/browser rendering.
- Record the final design choice in the Forgejo wiki when actual binaries land.

## Current state

- The repo now exposes missing-glyph review guidance in generated manifests and the showcase.
- Actual `.notdef` glyph design work remains pending until the first real font binaries are committed.
