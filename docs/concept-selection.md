# Concept Selection

> **Superseded.** This document selected Concept D based on path-command counts and
> scorecard metrics that do not reflect how the fonts actually look when rendered.
> See [#138](https://git.lewismoten.com/kognabo/font/issues/138) for the replacement
> process, which requires genuinely distinct type directions evaluated from proof sheets.
> This file is kept as a record of how the original decision was made.

## Decision (superseded)

**Selected: Concept D – SemiSerif** as the primary font direction for Kognabo.

## Scorecard results

| Rank | Concept | Score | Viable |
|------|---------|-------|--------|
| 1 | D – SemiSerif | 62 / 75 | Yes |
| 2 | C – GameTech | 56.5 / 75 | Yes |
| 3 | A – Humanist | 53.5 / 75 | Yes |
| 4 | B – Geometric | 52 / 75 | Yes |

All four concepts passed the viability threshold. Full scorecards in `evaluations/`.

## Why Concept D

**Glyph differentiation.** The semi-serif flares add structural anchoring that distinguishes ambiguous pairs (I/l/1, O/0) more effectively than pure sans-serif designs. ~~Concept D's I glyph carries 25 path commands versus 15 for the others, giving it meaningfully different visual weight from l.~~ *Correction: path-command count is a property of how the outline is coded, not how the glyph looks. Two outlines with different command counts can render identically.*

**Readability across contexts.** Moderate stroke contrast (sw=80, thin=60) balances screen rendering with print reproduction. ~~The subtle serifs aid reading flow in long text (quest descriptions, lore, dialog) without looking old-fashioned or overly formal.~~ *Correction: this claim was not validated against rendered specimens. Whether the serifs measurably aid reading flow at text sizes was never tested.*

**OCR resilience.** Entry/exit strokes provide additional pixel anchoring at small sizes and under compression, improving machine readability. The stroke contrast is moderate enough to avoid disappearing thin strokes.

**Brand identity.** The semi-serif approach is uncommon in game fonts, giving Kognabo a distinctive voice that avoids both the generic feel of geometric sans-serifs and the conventional look of full serif faces. The subtle flares signal "crafted with intention."

**Expansion potential.** ~~The Regular already suggests natural bold (thicken stems and serifs proportionally) and italic (slant with adjusted serifs) paths. The design vocabulary — stem, flare, contrast — scales predictably across weights.~~ *Correction: the Bold that resulted has colliding glyphs and the Italic is a mechanical slant, contradicting the claim that the skeleton naturally suggested these variants.*

## What to carry forward from other concepts

- **From Concept C (GameTech):** Consider applying rounded corners selectively to specific glyphs or as a stylistic set, rather than globally. The rounded feel tested well for brand identity.
- **From Concept B (Geometric):** The wider I with horizontal bars is worth preserving as an alternate form or stylistic set.
- **From Concept A (Humanist):** The stroke contrast range (55–85) was effective for long-form reading; D's contrast (60–80) is narrower but the serifs compensate.

## Refinement priorities

1. Strengthen I/l/1 differentiation further within the semi-serif style
2. Add a dotted zero or slashed zero as default or alternate for 0/O clarity
3. Refine serif proportions at small sizes (10–14px)
4. Test rasterized output at common game UI sizes
5. Validate spacing and kerning for dialog-length text
