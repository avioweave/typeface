/**
 * Direction 6 — Rounded.
 *
 * Genuinely rounded stroke terminals as a construction, not a filter over
 * another direction. The terminals are integrated into the letter shapes:
 * the end of `c`'s arc, the base of `l`, the tips of `s` all carry rounds.
 *
 * Construction: monolinear like Neo-grotesque, but apertures are slightly
 * more open (the round terminals invite the eye in). Bowls are standard
 * ellipses. The personality comes from the terminal treatment, not the
 * skeleton, which keeps it honest as a distinct direction.
 */
export default {
  id: '06-rounded',
  familyName: 'Kognabo Direction Rounded',
  name: 'Rounded',
  tagline: 'Round stroke terminals as construction, friendly and legible.',

  metrics: { xHeight: 510, capHeight: 710, ascender: 740, descender: -210, overshoot: 0.015 },
  weight: { stem: 82, hairline: 78 },
  widths: { round: 475, narrow: 435, wide: 565 },
  sidebearing: 54,
  roundBearing: 0.72,
  pointedBearing: 0.50,

  bowl: 'ellipse',
  superN: 4,
  stress: 0,
  aperture: 96,
  aStorey: 1,
  gStorey: 1,
  archDepth: 0.54,
  shoulderApex: 0.50,
  rArm: 0.60,
  aBowlHeight: 0.58,
  aHoodEnd: 0.70,
  eBarHeight: 0.06,
  terminal: 'rounded',
  dotShape: 'round',
  dotScale: 1.10,
  slashedZero: false,
  footedOne: false,
  tailedL: true,
  tTail: true,
  slant: 0,
};
