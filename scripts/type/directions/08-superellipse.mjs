/**
 * Direction 8 — Superellipse / soft-square.
 *
 * Between geometric and mechanical. The defining construction is the
 * superellipse (Lamé curve) with n ≈ 4, which produces the soft-square
 * shape common in game interfaces and HUD type. Not a rounded rectangle
 * (corners would still be arcs) but a single continuous curve that flattens
 * on the sides and rounds at the corners.
 *
 * Construction: superellipse bowls (n = 4), monolinear, no stress. Wider
 * than Mechanical (which is narrow), with proportions that sit comfortably
 * in a game UI at 14–24px.
 */
export default {
  id: '08-superellipse',
  familyName: 'Kognabo Direction Superellipse',
  name: 'Superellipse',
  tagline: 'Continuous-curve bowls rounder than mechanical, flatter than geometric.',

  metrics: { xHeight: 510, capHeight: 710, ascender: 730, descender: -210, overshoot: 0.014 },
  weight: { stem: 82, hairline: 80 },
  widths: { round: 492, narrow: 452, wide: 582 },
  sidebearing: 54,
  roundBearing: 0.72,
  pointedBearing: 0.48,

  bowl: 'superellipse',
  superN: 4,
  stress: 0,
  aperture: 78,
  aStorey: 1,
  gStorey: 1,
  archDepth: 0.44,
  shoulderApex: 0.48,
  rArm: 0.58,
  aBowlHeight: 0.60,
  aHoodEnd: 0.70,
  eBarHeight: 0.06,
  terminal: 'flat',
  dotShape: 'superellipse',
  dotScale: 1.05,
  slashedZero: true,
  footedOne: true,
  tailedL: true,
  barredI: true,
  tTail: true,
  slant: 0,
};
