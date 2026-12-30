/**
 * Direction 4 — Mechanical Bold.
 *
 * Heavier stems with wider proportions so counters stay open at small sizes.
 * The bolder weight needs more room — narrow Mechanical proportions would
 * fill in, so round and wide widths expand. Ink traps deepen to survive
 * heavier joins.
 */
export default {
  id: '04-mechanical-bold',
  familyName: 'Kognabo Direction Mechanical Bold',
  name: 'Mechanical Bold',
  tagline: 'Bold weight of the Mechanical direction — heavier stems, adjusted counters.',

  metrics: { xHeight: 520, capHeight: 720, ascender: 740, descender: -200, overshoot: 0.010 },
  weight: { stem: 118, hairline: 110 },
  widths: { round: 480, narrow: 440, wide: 560 },
  sidebearing: 50,
  roundBearing: 0.78,
  pointedBearing: 0.62,

  bowl: 'superellipse',
  superN: 6,
  stress: 0,
  aperture: 58,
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
  dotScale: 1.1,
  slashedZero: true,
  footedOne: true,
  tailedL: true,
  barredI: true,
  tTail: false,
  inkTrap: 0.55,
  slant: 0,
};
