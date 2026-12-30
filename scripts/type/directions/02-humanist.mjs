/**
 * Direction 2 — Humanist.
 *
 * Calligraphic skeleton, open apertures, angled stress, true double-storey
 * `a` and `g`. The warm, readable alternative to the neo-grotesque.
 *
 * Construction: broad-nib logic. The stroke thickens perpendicular to a
 * ~12° stress axis, so horizontals are thinner than verticals — but this is
 * structural modulation, not decorative contrast. Apertures on `c e s` open
 * wide: the reader's eye can enter the counter.
 */
export default {
  id: '02-humanist',
  familyName: 'Kognabo Direction Humanist',
  name: 'Humanist',
  tagline: 'Calligraphic skeleton, open apertures, angled stress.',

  metrics: { xHeight: 490, capHeight: 700, ascender: 740, descender: -220, overshoot: 0.015 },
  weight: { stem: 82, hairline: 58 },
  widths: { round: 480, narrow: 440, wide: 580 },
  sidebearing: 56,
  roundBearing: 0.72,
  pointedBearing: 0.5,

  bowl: 'ellipse',
  superN: 4,
  stress: 12,
  aperture: 104,
  aStorey: 2,
  gStorey: 2,
  archDepth: 0.50,
  shoulderApex: 0.40,
  rArm: 0.58,
  aBowlHeight: 0.52,
  aHoodEnd: 0.70,
  eBarHeight: 0.04,
  terminal: 'angled',
  dotShape: 'round',
  dotScale: 1.0,
  slashedZero: false,
  footedOne: false,
  tailedL: false,
  tTail: true,
  slant: 0,
};
