/**
 * Direction 4 — Mechanical Light.
 *
 * Thinner stems while preserving the industrial character and rectangular
 * counters. Slightly wider proportions keep counters legible at lighter
 * weights. Sidebearings increase to maintain even color.
 */
export default {
  id: '04-mechanical-light',
  familyName: 'Kognabo Direction Mechanical Light',
  name: 'Mechanical Light',
  tagline: 'Light weight of the Mechanical direction — thinner stems, open counters.',

  metrics: { xHeight: 520, capHeight: 720, ascender: 740, descender: -200, overshoot: 0.010 },
  weight: { stem: 58, hairline: 54 },
  widths: { round: 450, narrow: 410, wide: 530 },
  sidebearing: 60,
  roundBearing: 0.78,
  pointedBearing: 0.62,

  bowl: 'superellipse',
  superN: 6,
  stress: 0,
  aperture: 65,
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
  dotScale: 0.9,
  slashedZero: true,
  footedOne: true,
  tailedL: true,
  barredI: true,
  tTail: false,
  inkTrap: 0.30,
  slant: 0,
};
