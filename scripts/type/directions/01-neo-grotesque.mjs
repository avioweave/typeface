/**
 * Direction 1 — Neo-grotesque.
 *
 * The safe baseline. Closed apertures, horizontal terminals, near-monolinear
 * strokes, tight even rhythm. Vertical stress. Double-storey `a`, single-storey
 * `g` — the pairing that reads as neutral rather than as having a voice.
 *
 * This is the direction to beat: if none of the other seven read better than
 * this at 12px, the answer is this one.
 */
export default {
  id: '01-neo-grotesque',
  familyName: 'Kognabo Direction Neo Grotesque',
  name: 'Neo-grotesque',
  tagline: 'Closed apertures, horizontal terminals, neutral rhythm.',

  metrics: { xHeight: 520, capHeight: 710, ascender: 730, descender: -210, overshoot: 0.015 },
  weight: { stem: 84, hairline: 78 },
  widths: { round: 470, narrow: 430, wide: 560 },
  sidebearing: 52,
  roundBearing: 0.72,
  pointedBearing: 0.5,

  bowl: 'ellipse',
  superN: 4,
  stress: 0,
  aperture: 76,
  aStorey: 2,
  gStorey: 1,
  archDepth: 0.46,
  shoulderApex: 0.44,
  rArm: 0.62,
  aBowlHeight: 0.50,
  aHoodEnd: 0.70,
  eBarHeight: 0.06,
  terminal: 'flat',
  dotShape: 'round',
  dotScale: 1.05,
  slashedZero: false,
  footedOne: false,
  tailedL: false,
  tTail: true,
  inkTrap: 0.4,
  slant: 0,
};
