/**
 * Direction 5 — High-contrast display.
 *
 * Thick/thin modulation for headings and branding. Will fail at 12px and
 * should — the point is to see where the ceiling is. The hairline is less
 * than half the stem, giving a contrast ratio around 3:1.
 *
 * Construction: vertical stress (not the calligraphic axis of Humanist),
 * closed apertures like Neo-grotesque but with strong thick/thin transitions
 * on bowls and arches. Double-storey `a` and `g` to show contrast at joins.
 */
export default {
  id: '05-high-contrast',
  familyName: 'Kognabo Direction High Contrast',
  name: 'HighContrast',
  tagline: 'Thick/thin display weight, vertical stress, branding register.',

  metrics: { xHeight: 480, capHeight: 710, ascender: 740, descender: -210, overshoot: 0.015 },
  weight: { stem: 118, hairline: 30 },
  widths: { round: 490, narrow: 450, wide: 580 },
  sidebearing: 48,
  roundBearing: 0.70,
  pointedBearing: 0.48,

  bowl: 'ellipse',
  superN: 4,
  stress: 0,
  aperture: 70,
  aStorey: 2,
  gStorey: 1,
  archDepth: 0.48,
  shoulderApex: 0.42,
  rArm: 0.60,
  aBowlHeight: 0.54,
  aHoodEnd: 0.70,
  eBarHeight: 0.04,
  terminal: 'flat',
  dotShape: 'round',
  dotScale: 0.90,
  slashedZero: false,
  footedOne: false,
  tailedL: false,
  tTail: true,
  inkTrap: 0.5,
  slant: 0,
};
