/**
 * metrics.mjs
 *
 * Vertical metrics and the overshoot rules that keep lowercase letters sitting
 * on the same line as each other.
 *
 * ## Why this file exists
 *
 * In the first family, lowercase letters that must share a height did not.
 * Measured on `Kognabo-Regular.ttf`, against a declared x-height of 500:
 *
 *     e 451   c 464   s 479   o 495   a/u/v/w/x/z 500   r 523   n 560   m 572
 *
 * That is 121 units of scatter on a 500-unit x-height — 24%. Round letters sat
 * *below* the line instead of slightly above it, and `c` and `e` floated 36
 * units clear of the baseline, while `n` and `m` punched 12–14% above it. Text
 * set in it reads as though the letters were cut out of a newspaper and pasted
 * down by hand.
 *
 * ## The rule
 *
 * A flat-topped letter (`x`, `u`, `n`, `m`, `r`, `z`) touches the x-height
 * exactly. A round letter (`o`, `c`, `e`, `s`) must be drawn slightly *larger*,
 * because a curve that stops exactly on the line looks smaller than a flat that
 * stops on it — an optical correction every real typeface applies. Pointed
 * letters (`v`, `w`, `y`, `A`) need a little of the same treatment.
 *
 * Overshoot is a fraction of the x-height, so it stays proportional when a
 * direction changes its x-height. 1.5% is conventional for text faces; the
 * geometric direction needs more because a true circle is the shape that
 * suffers most from the illusion.
 */

export const UPM = 1000;

/** Per-glyph vertical alignment class. */
export const FLAT = 'flat';
export const ROUND = 'round';
export const POINTED = 'pointed';

/**
 * Which correction each letter takes at the x-height / cap-height line.
 * Anything not listed here is flat.
 */
export const ALIGNMENT = {
  // lowercase
  a: ROUND, b: ROUND, c: ROUND, d: ROUND, e: ROUND, g: ROUND, o: ROUND,
  p: ROUND, q: ROUND, s: ROUND, f: ROUND, t: ROUND,
  v: POINTED, w: POINTED, y: POINTED,
  // uppercase
  C: ROUND, G: ROUND, J: ROUND, O: ROUND, Q: ROUND, S: ROUND, U: ROUND,
  A: POINTED, V: POINTED, W: POINTED, Y: POINTED,
  // digits
  0: ROUND, 3: ROUND, 6: ROUND, 8: ROUND, 9: ROUND, 5: ROUND, 2: ROUND,
};

/**
 * Build the metric set for a direction.
 *
 * `xHeight` and `capHeight` are absolute units; `overshoot` is a fraction of
 * the x-height. Everything downstream reads heights from here rather than from
 * a module-level constant, so a direction can move its x-height without any
 * glyph drawing code changing.
 */
export function metrics({
  xHeight = 500,
  capHeight = 700,
  ascender = 750,
  descender = -210,
  overshoot = 0.015,
  figureHeight = null,
} = {}) {
  const over = Math.round(xHeight * overshoot);
  // A cap is taller, so the same illusion needs a slightly larger absolute
  // correction to read as equal. Scaling by the height ratio keeps it optical
  // rather than arbitrary.
  const capOver = Math.round(over * (capHeight / xHeight));
  return {
    UPM,
    xHeight,
    capHeight,
    ascender,
    descender,
    figureHeight: figureHeight ?? capHeight,
    overshoot: over,
    capOvershoot: capOver,
    // Pointed apexes need less correction than round ones.
    pointOvershoot: Math.round(over * 0.6),
    capPointOvershoot: Math.round(capOver * 0.6),

    /** Top edge for a lowercase glyph of the given alignment class. */
    xTop(kind) {
      if (kind === ROUND) return xHeight + over;
      if (kind === POINTED) return xHeight + Math.round(over * 0.6);
      return xHeight;
    },
    /** Bottom edge for a lowercase or uppercase glyph of the given class. */
    baseBottom(kind) {
      if (kind === ROUND) return -over;
      if (kind === POINTED) return -Math.round(over * 0.6);
      return 0;
    },
    /** Top edge for an uppercase glyph of the given alignment class. */
    capTop(kind) {
      if (kind === ROUND) return capHeight + capOver;
      if (kind === POINTED) return capHeight + Math.round(capOver * 0.6);
      return capHeight;
    },
  };
}

/**
 * A few letters are not one class top and bottom. `u` and `U` have flat tops —
 * two stems ending on the line — but a curved trough that must overshoot the
 * baseline like any other round. Treating them as wholly flat leaves the
 * trough looking shallow; treating them as wholly round lifts the stems above
 * the x-height.
 */
export const BOTTOM_OVERRIDE = { u: ROUND, U: ROUND };

/** Alignment class for a character, defaulting to flat. */
export function alignmentOf(ch) {
  return ALIGNMENT[ch] ?? FLAT;
}

/** Alignment classes for a character's top and bottom edges. */
export function edgesOf(ch) {
  const base = ALIGNMENT[ch] ?? FLAT;
  return { top: base, bottom: BOTTOM_OVERRIDE[ch] ?? base };
}

/**
 * Tolerance used by the conformance test in `metrics.test.mjs`.
 *
 * A drawn outline will not land on its target to the unit — beziers approximate
 * circles, and the sampled superellipse is a polyline — so the check allows a
 * few units of slack. It is nowhere near wide enough to admit the 60–72 unit
 * errors that made `n` and `m` render as `Π`.
 */
export const ALIGN_TOLERANCE = 8;
