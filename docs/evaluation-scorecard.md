# Font Evaluation Scorecard

> **Superseded.** The scores produced by this system were not validated against rendered
> output. All four concepts scored between 52 and 62 out of 75, yet rendered at reading
> size the designs are near-indistinguishable apart from a slashed zero on one. A 10-point
> spread across visually identical files indicates the metric is not measuring the design.
> See [#138](https://git.lewismoten.com/kognabo/font/issues/138) for the replacement
> process. Per [#135](https://git.lewismoten.com/kognabo/font/issues/135), any future
> scorecard must score only properties a reviewer can confirm by looking at a proof sheet.

Repeatable scoring system for comparing design concepts and selecting the primary direction.

## Scale

Each dimension is scored 1–5:

| Score | Meaning |
|-------|---------|
| 1 | Poor — fails the requirement or actively harms the experience |
| 2 | Weak — noticeable problems under normal conditions |
| 3 | Adequate — meets the minimum bar without standing out |
| 4 | Strong — performs well with minor room for improvement |
| 5 | Excellent — clearly superior, no significant issues |

Half-point scores (e.g. 3.5) are allowed when the evaluator is genuinely torn.

## Dimensions

### Core identity (weight: 2×)

| # | Dimension | What to evaluate |
|---|-----------|-----------------|
| 1 | Visual identity | Does the design feel distinct and recognizable as Kognabo? Could it work as a brand typeface? |
| 2 | Versatility | Does the design hold up across game UI, dialog text, headings, scores, and branding? |

### Readability (weight: 2×)

| # | Dimension | What to evaluate |
|---|-----------|-----------------|
| 3 | General readability | Clear letterforms, comfortable spacing, easy paragraph reading |
| 4 | Small-size readability | Legibility at 10–14px in a game UI or mobile context |
| 5 | OCR accuracy | Machine-readable when rasterized, compressed, or scaled (test with specimen + OCR pipeline) |

### Glyph quality (weight: 1×)

| # | Dimension | What to evaluate |
|---|-----------|-----------------|
| 6 | Ambiguous glyph clarity | Strong differentiation of I/l/1, O/0, S/5, B/8, rn/m |
| 7 | Numeral clarity | Distinct, readable digits; tabular alignment potential |
| 8 | Punctuation clarity | Quotation marks, periods, commas, colons, semicolons distinguishable at small sizes |

### Expansion potential (weight: 1×)

| # | Dimension | What to evaluate |
|---|-----------|-----------------|
| 9 | Bold/Italic potential | Does the Regular suggest natural Bold and Italic variants without mechanical distortion? |
| 10 | Long-form suitability | Comfortable for sustained reading (paragraphs, quest text, lore) |

## Scoring template

Copy this table for each concept. Replace `?` with scores.

```
Concept: [name]
Evaluator: [name]
Date: [YYYY-MM-DD]

| #  | Dimension               | Weight | Score | Weighted |
|----|-------------------------|--------|-------|----------|
| 1  | Visual identity         | 2×     | ?     |          |
| 2  | Versatility             | 2×     | ?     |          |
| 3  | General readability     | 2×     | ?     |          |
| 4  | Small-size readability  | 2×     | ?     |          |
| 5  | OCR accuracy            | 2×     | ?     |          |
| 6  | Ambiguous glyph clarity | 1×     | ?     |          |
| 7  | Numeral clarity         | 1×     | ?     |          |
| 8  | Punctuation clarity     | 1×     | ?     |          |
| 9  | Bold/Italic potential   | 1×     | ?     |          |
| 10 | Long-form suitability   | 1×     | ?     |          |
|    | **Total**               |        |       | ? / 75   |

Notes:
```

Weighted score = weight × score. Maximum total: (5 × 2 × 5) + (5 × 1 × 5) = 75.

## How to use

1. Generate specimens for each concept using `npm run build:showcase` or the specimen generation from issue #3.
2. Score each concept independently before comparing totals.
3. Record notes for any score below 3 — these are the areas that need attention if the concept is selected.
4. Run OCR tests (issue #4) for dimension 5 when the pipeline is available; estimate from visual inspection until then.
5. A concept must score at least 3 on every 2× dimension to be considered viable.
6. The highest total wins unless a reviewer flags a specific disqualifying weakness.

## Comparison summary

After scoring all concepts, fill in this summary:

```
| Concept | Total | Viable? | Strongest dimension | Weakest dimension |
|---------|-------|---------|--------------------|--------------------|
|         |       |         |                    |                    |
```
