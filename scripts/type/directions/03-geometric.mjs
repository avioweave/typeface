/**
 * Direction 3 — Geometric.
 *
 * Circle-and-line construction done properly, with the optical corrections
 * that make it readable rather than the naive version in `concepts/`.
 *
 * `o` is a true circle; bowls, counters, and arches all derive from circles.
 * Strokes are monolinear. The x-height is high to keep the geometric
 * proportions readable at small sizes. Overshoot is increased because a
 * perfect circle looks shorter than a flat of the same height.
 */
export default {
  id: '03-geometric',
  familyName: 'Kognabo Direction Geometric',
  name: 'Geometric',
  tagline: 'Circle-and-line construction, monolinear, optically corrected.',

  metrics: { xHeight: 530, capHeight: 720, ascender: 740, descender: -200, overshoot: 0.020 },
  weight: { stem: 78, hairline: 78 },
  widths: { round: 500, narrow: 460, wide: 580 },
  sidebearing: 50,
  roundBearing: 0.68,
  pointedBearing: 0.45,

  bowl: 'circle',
  superN: 4,
  stress: 0,
  aperture: 68,
  aStorey: 1,
  gStorey: 1,
  archDepth: 0.52,
  shoulderApex: 0.50,
  rArm: 0.56,
  aBowlHeight: 0.62,
  aHoodEnd: 0.70,
  eBarHeight: 0.08,
  terminal: 'flat',
  dotShape: 'round',
  dotScale: 1.15,
  slashedZero: true,
  footedOne: false,
  tailedL: true,
  tTail: true,
  slant: 0,
};
