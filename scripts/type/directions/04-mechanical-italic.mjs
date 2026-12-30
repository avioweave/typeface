/**
 * Direction 4 — Mechanical Italic.
 *
 * An oblique rather than a true italic: the rectangular counter
 * construction and flat terminals are the identity of Mechanical, and
 * alternate italic letterforms (curly a, looped g) would break that.
 * A 10° slant is enough to signal emphasis without distorting the
 * superellipse bowls excessively.
 *
 * Slightly narrower proportions than the upright compensate for the
 * visual width that slant adds.
 */
export default {
  id: '04-mechanical-italic',
  familyName: 'Kognabo Direction Mechanical Italic',
  name: 'Mechanical Italic',
  tagline: 'Oblique variant of Mechanical — 10° slant, preserving industrial character.',

  metrics: { xHeight: 520, capHeight: 720, ascender: 740, descender: -200, overshoot: 0.010 },
  weight: { stem: 86, hairline: 82 },
  widths: { round: 430, narrow: 392, wide: 510 },
  sidebearing: 52,
  roundBearing: 0.78,
  pointedBearing: 0.62,

  bowl: 'superellipse',
  superN: 6,
  stress: 0,
  aperture: 62,
  aStorey: 1,
  gStorey: 1,
  archDepth: 0.36,
  shoulderApex: 0.48,
  rArm: 0.55,
  aBowlHeight: 0.52,
  aHoodEnd: 0.66,
  eBarHeight: 0.06,
  terminal: 'flat',
  dotShape: 'square',
  dotScale: 1.0,
  slashedZero: true,
  footedOne: true,
  tailedL: true,
  barredI: true,
  tTail: false,
  inkTrap: 0.42,
  slant: 10,
};
