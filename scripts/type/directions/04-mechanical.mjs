/**
 * Direction 4 — Mechanical / square.
 *
 * Rectangular counters, flat curves, narrow proportions. Reads as
 * instrumentation or engineering UI. Counters are built from superellipses
 * with a high exponent, so curves are nearly flat but avoid hard corners.
 *
 * Widths are deliberately narrow — this is a condensed construction, not a
 * condensed scaling of a wider face.
 */
export default {
  id: '04-mechanical',
  familyName: 'Kognabo Direction Mechanical',
  name: 'Mechanical',
  tagline: 'Rectangular counters, flat curves, narrow and industrial.',

  metrics: { xHeight: 520, capHeight: 720, ascender: 740, descender: -200, overshoot: 0.010 },
  weight: { stem: 86, hairline: 82 },
  widths: { round: 440, narrow: 400, wide: 520 },
  sidebearing: 54,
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
  slant: 0,
};
