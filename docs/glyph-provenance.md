# Glyph Provenance Rule

## Rule

Kognabo glyphs must be drawn from the project design requirements and original internal references.

Do not trace, import, normalize, or clean-room redraw glyph outlines from commercial fonts or from third-party fonts with unclear licensing.

If outside material influences a glyph, record all of the following before the influenced asset ships:

- source project or document name
- author or owner
- canonical source URL or archive path
- license
- date accessed
- what was used or studied
- whether any outline data, spacing data, hinting, kerning, anchors, or feature code was copied, adapted, or only reviewed
- any redistribution, attribution, or patent constraints

## Current repo status

As of the first publication of this rule, the repository does not claim any imported third-party glyph outlines.

The intended default is:

- original outlines designed for Kognabo
- original spacing and feature decisions
- generated package metadata and specimens produced from repo scripts

## Review checklist

Before merging glyph work, confirm:

1. the shapes were drawn for Kognabo rather than traced from an existing font
2. ambiguous glyph requirements in `docs/font-requirements.md` still hold
3. any outside influence is logged in `THIRD_PARTY_NOTICES.md`
4. the same provenance note is mirrored in the Forgejo wiki when the policy changes

## When to make an exception

Only use third-party source material when the license is clearly compatible and the dependency is worth carrying.

When that happens, document the provenance before release and keep the affected glyph set, files, and rationale easy to audit.
