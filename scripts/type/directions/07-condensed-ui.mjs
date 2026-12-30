/**
 * Direction 7 — Condensed UI.
 *
 * Narrow, large x-height, tuned for dense game UI where horizontal space is
 * scarce. Not a mechanically condensed regular — the skeleton is purpose-built
 * for narrow measure: counters are compressed, sidebearings tight, apertures
 * held open enough that legibility survives the squeeze.
 *
 * Construction: elliptical bowls (tall and narrow), monolinear stroke,
 * generous x-height relative to cap height, descenders short. Double-storey
 * `a` for density, single-storey `g` to keep descender depth shallow.
 */
export default {
  id: '07-condensed-ui',
  familyName: 'Kognabo Direction Condensed UI',
  name: 'CondensedUI',
  tagline: 'Narrow, large x-height, purpose-built for dense game UI.',

  metrics: { xHeight: 550, capHeight: 710, ascender: 720, descender: -180, overshoot: 0.012 },
  weight: { stem: 80, hairline: 76 },
  widths: { round: 340, narrow: 300, wide: 420 },
  sidebearing: 36,
  roundBearing: 0.75,
  pointedBearing: 0.52,

  bowl: 'ellipse',
  superN: 4,
  stress: 0,
  aperture: 92,
  aStorey: 2,
  gStorey: 1,
  archDepth: 0.44,
  shoulderApex: 0.46,
  rArm: 0.54,
  aBowlHeight: 0.55,
  aHoodEnd: 0.70,
  eBarHeight: 0.05,
  terminal: 'flat',
  dotShape: 'round',
  dotScale: 1.0,
  slashedZero: true,
  footedOne: true,
  tailedL: false,
  tTail: false,
  sLowerShift: -0.08,
  slant: 0,
};
