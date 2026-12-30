/**
 * skeleton.mjs
 *
 * The shared construction engine. Every direction in `scripts/type/directions/`
 * is a parameter set fed to this file; the parameters change *how a letter is
 * built*, not just how thick its strokes are.
 *
 * The distinction matters, because it is exactly what the previous `concepts/`
 * set got wrong. Those four files shared one set of drawing functions and
 * differed only in stroke width (55–85) and a corner radius, with a
 * `applyConceptTransform` that returned its input unchanged in every branch.
 * Rendered side by side they were one typeface four times.
 *
 * The parameters that actually fork construction here:
 *
 *   bowl        ellipse | circle | superellipse   — how a round is generated
 *   aStorey     1 | 2                             — `a` is a bowl+stem or has a hood
 *   gStorey     1 | 2                             — `g` has a tail or a lower loop
 *   aperture    degrees                           — how far `c e s` close down
 *   stress      degrees                           — the axis of a round stroke
 *   shoulderApex fraction                         — where the arch of `n` peaks
 *   terminal    flat | angled | rounded           — how a stroke ends
 *   contrast    hairline / stem                   — thick-to-thin modulation
 */

import opentype from 'opentype.js';
import {
  rect, stem, bar, quad, diagonal,
  ring, arch, arc, arcPoint, ellipse, ellipseCounter, superellipse,
  shearAbout, correctDirections, pathBounds, mirrorYAbout,
} from './geometry.mjs';
import { metrics as buildMetrics, alignmentOf, ROUND, POINTED, FLAT } from './metrics.mjs';

/**
 * Resolve a direction spec into a pen: metrics, weights and the derived
 * measurements every glyph function needs.
 */
export function pen(spec) {
  const m = buildMetrics(spec.metrics);
  const weight = { stem: spec.weight.stem, hairline: spec.weight.hairline };
  return {
    spec,
    m,
    weight,
    /** Width of a round lowercase glyph's black area. */
    roundW: Math.round(spec.widths.round),
    narrowW: Math.round(spec.widths.narrow),
    wideW: Math.round(spec.widths.wide),
    sb: spec.sidebearing,
  };
}

// ---------------------------------------------------------------------------
// Shared sub-constructions
// ---------------------------------------------------------------------------

/**
 * The arch of `n m h r`, and flipped, the trough of `u`.
 *
 * Emitted as ONE closed contour: up the left stem, across the shoulder, down
 * the right stem, then back up the inside of the right stem, along the
 * underside of the shoulder, and down the inside of the left stem. `n` has no
 * separate counter — the space under the arch is open at the baseline — so
 * building it from two rectangles plus a bridge, as the old generator did,
 * cannot produce the right silhouette. It produced `Π`.
 *
 * `x0..x1` is the black width, `yTop` the height the arch reaches (already
 * overshoot-corrected by the caller), `yBot` the baseline.
 */
function archedStem(path, p, { x0, x1, yTop, yBot, leftTop = null, flip = false }) {
  const { stem: sw, hairline: hair } = p.weight;
  const depth = (yTop - yBot) * p.spec.archDepth;
  const springY = yTop - depth;
  const apexX = x0 + (x1 - x0) * p.spec.shoulderApex;
  const K = 0.5522847498307936;

  const orx = x1 - apexX;
  const irx = x1 - sw - apexX;
  const iry = depth - hair;

  // Traced upright, then mirrored for `u` and `U`. Mirroring reverses the
  // winding, which `correctDirections` puts back at assembly — far safer than
  // reversing the command list by hand.
  const target = flip ? new path.constructor() : path;

  // The left stem is topped off at the springing line, *not* carried up to an
  // ascender inside this contour. `h` used to pass `leftTop: ascender` here, so
  // the outer trace ran (x0, ascender) -> (apexX, xHeight) as a straight line
  // and filled the whole triangle between the ascender and the shoulder — the
  // ink spot joining the hump to the side. The ascender is now a separate
  // clockwise stem that unions with the arch instead.
  target.moveTo(x0, yBot);
  target.lineTo(x0, yTop);
  target.lineTo(apexX, yTop);
  target.bezierCurveTo(apexX + orx * K, yTop, x1, springY + depth * K, x1, springY);
  target.lineTo(x1, yBot);
  target.lineTo(x1 - sw, yBot);
  target.lineTo(x1 - sw, springY);
  target.bezierCurveTo(x1 - sw, springY + iry * K, apexX + irx * K, yTop - hair, apexX, yTop - hair);
  const trap = (p.spec.inkTrap ?? 0) * hair;
  target.lineTo(x0 + sw, yTop - hair - trap);
  target.lineTo(x0 + sw, yBot);
  target.close();

  if (flip) {
    mirrorYAbout(target, (yTop + yBot) / 2);
    path.commands.push(...target.commands);
  }

  // Ascender (or any left stem taller than the arch) as its own contour.
  if (leftTop != null && leftTop !== yTop) {
    stem(path, x0 + sw / 2, Math.min(yBot, leftTop), Math.max(yBot, leftTop), sw);
  }
}

/** A round bowl, honouring the direction's bowl construction and stress. */
function bowl(path, p, cx, cy, rx, ry) {
  const { bowl: shape, superN, stress } = p.spec;
  // A circular bowl takes its radius from the vertical band, so the letter
  // still reaches the x-height and its width follows. Taking the smaller of the
  // two instead leaves every round letter short of the line — which is the
  // defect this whole rewrite exists to remove.
  const effRx = shape === 'circle' ? ry : rx;
  const effRy = shape === 'circle' ? ry : ry;
  ring(path, cx, cy, effRx, effRy, p.weight, {
    shape: shape === 'circle' ? 'ellipse' : shape,
    n: superN,
    stress,
  });
}

/**
 * The arc `shape`/`n` to hand to an open curve, mirroring what `bowl()` does
 * for closed rings: a circular bowl still draws as an ellipse (it only
 * forces equal radii, which the caller already arranges), but a superellipse
 * bowl carries its flat-sided construction into `c e s C G S` too, instead of
 * those glyphs quietly falling back to a round arc regardless of direction.
 */
function openShape(spec) {
  return spec.bowl === 'circle' ? 'ellipse' : spec.bowl;
}

/**
 * An open bowl described by where its opening is, rather than by raw angles.
 *
 * `gapCenter` is the direction the opening faces, in degrees counter-clockwise
 * from three o'clock; `gapSize` is how wide it is. So a `c` is "a bowl with a
 * 72-degree gap facing right", and the difference between a closed
 * neo-grotesque `c` and an open humanist one is one number.
 */
function openBowl(path, p, cx, cy, rx, ry, gapCenter, gapSize) {
  const from = gapCenter + gapSize / 2;
  const to = gapCenter - gapSize / 2 + 360;
  arc(path, cx, cy, rx, ry, p.weight, from, to, {
    stress: p.spec.stress, shape: openShape(p.spec), n: p.spec.superN,
  });
}

/** Vertical extent helpers for a lowercase glyph of a given alignment class. */
function xBand(p, kind) {
  const top = p.m.xTop(kind);
  const bot = p.m.baseBottom(kind);
  return { top, bot, cy: (top + bot) / 2, ry: (top - bot) / 2 };
}

function capBand(p, kind) {
  const top = p.m.capTop(kind);
  const bot = p.m.baseBottom(kind);
  return { top, bot, cy: (top + bot) / 2, ry: (top - bot) / 2 };
}

// ---------------------------------------------------------------------------
// Lowercase
// ---------------------------------------------------------------------------

const lower = {};

lower.o = (path, p) => {
  const b = xBand(p, ROUND);
  const w = p.roundW;
  bowl(path, p, w / 2, b.cy, w / 2, b.ry);
  return w;
};

lower.n = (path, p) => {
  const w = p.roundW + p.weight.stem * 0.15;
  archedStem(path, p, { x0: 0, x1: w, yTop: p.m.xHeight, yBot: 0 });
  return w;
};

lower.h = (path, p) => {
  const w = p.roundW + p.weight.stem * 0.15;
  archedStem(path, p, { x0: 0, x1: w, yTop: p.m.xHeight, yBot: 0, leftTop: p.m.ascender });
  return w;
};

lower.m = (path, p) => {
  const unit = p.roundW * 0.86;
  const w = unit * 2 - p.weight.stem;
  archedStem(path, p, { x0: 0, x1: unit, yTop: p.m.xHeight, yBot: 0 });
  archedStem(path, p, { x0: unit - p.weight.stem, x1: w, yTop: p.m.xHeight, yBot: 0 });
  return w;
};

lower.u = (path, p) => {
  const w = p.roundW + p.weight.stem * 0.15;
  // `u` is `n` turned about its horizontal mid-line: the trough sits at the
  // baseline and the full-height stem moves to the right.
  archedStem(path, p, {
    x0: 0, x1: w, yTop: p.m.xHeight, yBot: p.m.baseBottom(ROUND), flip: true,
  });
  // Right stem carries to the x-height on a `u`.
  stem(path, w - p.weight.stem / 2, 0, p.m.xHeight, p.weight.stem);
  return w;
};

lower.r = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  const depth = p.m.xHeight * p.spec.archDepth;
  const springY = p.m.xHeight - depth;
  const reach = p.roundW * p.spec.rArm;
  const trap = (p.spec.inkTrap ?? 0) * hair;
  stem(path, sw / 2, 0, p.m.xHeight, sw);
  const K = 0.5522847498307936;
  const apexX = sw;
  path.moveTo(apexX, springY);
  path.lineTo(apexX, p.m.xHeight);
  path.bezierCurveTo(
    apexX + (reach - apexX) * K, p.m.xHeight,
    reach, p.m.xHeight - depth * (1 - K),
    reach, springY + (p.spec.terminal === 'angled' ? depth * 0.15 : 0),
  );
  path.lineTo(reach - hair, springY + depth * 0.2);
  path.bezierCurveTo(
    reach - hair, p.m.xHeight - depth + (depth - hair) * K,
    apexX + (reach - apexX) * K, p.m.xHeight - hair,
    apexX, p.m.xHeight - hair - trap,
  );
  path.close();
  return reach + hair * 0.4;
};

lower.i = (path, p) => {
  const { stem: sw } = p.weight;
  stem(path, sw / 2, 0, p.m.xHeight, sw);
  dot(path, p, sw / 2);
  return sw;
};

lower.j = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  const desc = p.m.descender;
  const hook = p.roundW * 0.36;
  stem(path, sw / 2, desc + hook, p.m.xHeight, sw);
  // Tail curls left from the bottom of the stem.
  const K = 0.5522847498307936;
  path.moveTo(sw, desc + hook);
  path.bezierCurveTo(sw, desc + hook * (1 - K), sw - hook * K, desc, sw - hook, desc);
  path.lineTo(sw - hook, desc + hair);
  path.bezierCurveTo(sw - hook + (hook - hair) * K, desc + hair, sw - hair, desc + hook - (hook - hair) * K, sw - hair, desc + hook);
  path.close();
  dot(path, p, sw / 2);
  return sw;
};

function dot(path, p, cx) {
  const { stem: sw } = p.spec.weight;
  const r = sw * p.spec.dotScale * 0.5;
  const cy = p.m.xHeight + (p.m.ascender - p.m.xHeight) * 0.55;
  if (p.spec.dotShape === 'square') rect(path, cx - r, cy - r, r * 2, r * 2);
  else if (p.spec.dotShape === 'superellipse') superellipse(path, cx, cy, r, r, p.spec.superN);
  else ellipse(path, cx, cy, r, r);
}

lower.l = (path, p) => {
  const { stem: sw } = p.weight;
  if (p.spec.tailedL) {
    const hook = p.roundW * 0.4;
    stem(path, sw / 2, 0, p.m.ascender, sw);
    bar(path, sw, sw + hook, p.weight.hairline / 2, Math.max(p.weight.hairline, sw * 0.42));
    return sw + hook;
  }
  stem(path, sw / 2, 0, p.m.ascender, sw);
  return sw;
};

lower.b = (path, p) => {
  const b = xBand(p, ROUND);
  const { stem: sw } = p.weight;
  const w = p.roundW + sw * 0.1;
  stem(path, sw / 2, 0, p.m.ascender, sw);
  // The bowl is laid *over* the stem, not butted against it. Both are
  // clockwise, so the overlap unions instead of cancelling.
  bowl(path, p, (w + sw) / 2 - sw * 0.1, b.cy, (w - sw) / 2 + sw * 0.6, b.ry);
  return w;
};

lower.d = (path, p) => {
  const b = xBand(p, ROUND);
  const { stem: sw } = p.weight;
  const w = p.roundW + sw * 0.1;
  stem(path, w - sw / 2, 0, p.m.ascender, sw);
  bowl(path, p, (w - sw) / 2 + sw * 0.1, b.cy, (w - sw) / 2 + sw * 0.6, b.ry);
  return w;
};

lower.p = (path, p) => {
  const b = xBand(p, ROUND);
  const { stem: sw } = p.weight;
  const w = p.roundW + sw * 0.1;
  stem(path, sw / 2, p.m.descender, p.m.xHeight, sw);
  bowl(path, p, (w + sw) / 2 - sw * 0.1, b.cy, (w - sw) / 2 + sw * 0.6, b.ry);
  return w;
};

lower.q = (path, p) => {
  const b = xBand(p, ROUND);
  const { stem: sw } = p.weight;
  const w = p.roundW + sw * 0.1;
  stem(path, w - sw / 2, p.m.descender, p.m.xHeight, sw);
  bowl(path, p, (w - sw) / 2 + sw * 0.1, b.cy, (w - sw) / 2 + sw * 0.6, b.ry);
  return w;
};

/**
 * The `s` / `S` curve, built as two arcs joined by an explicit spine.
 *
 * The previous construction laid down two arcs and *hoped* they would overlap
 * into a spine. They did not: their radii summed to 0.55 of the x-band, so the
 * upper arc's tail (at 250 degrees, left of centre) and the lower arc's head
 * (at 78 degrees, right of centre) were nowhere near each other. The two halves
 * only grazed where their stroke bands happened to cross, which is why the
 * letter read as two disconnected pieces with a notch through the middle.
 *
 * Here the spine is drawn. Both arcs are extended to terminals that face each
 * other across the middle, the centreline endpoints are computed from the same
 * radii the arcs used, and a diagonal of stem width is laid between them —
 * overlapping into both arcs, so the union is continuous by construction and
 * not by luck.
 *
 * `lowerShift` slides the bottom bowl left, which is how a condensed direction
 * buys width back: the two bowls nest instead of stacking.
 */
function sCurve(path, p, w, top, bot) {
  const { stem: sw, hairline: hair } = p.weight;
  const ap = p.spec.aperture;
  const h = top - bot;
  const shift = (p.spec.sLowerShift ?? 0) * w;

  const upRy = h * 0.34;
  const loRy = h * 0.36;
  const rx = w / 2;
  const upCx = w / 2 + shift * 0.5;
  const loCx = w / 2 - shift * 0.5;
  const upCy = top - upRy;
  const loCy = bot + loRy;

  const shape = openShape(p.spec);
  const n = p.spec.superN;

  const upFrom = 22 + ap * 0.11;
  const loTo = -154 - ap * 0.11;
  const spineAngleUp = 226;
  const spineAngleLo = 46;

  const isSuperN = shape === 'superellipse' && n > 2;
  const upTo = spineAngleUp;
  const loFrom = spineAngleLo;

  arc(path, upCx, upCy, rx, upRy, p.weight, upFrom, upTo, { stress: p.spec.stress, shape, n });
  arc(path, loCx, loCy, rx, loRy, p.weight, loFrom, loTo, { stress: p.spec.stress, shape, n });

  const mid = (r, t) => r - t / 2;
  const rad = (deg) => (deg * Math.PI) / 180;
  if (isSuperN) {
    const over = 1.05;
    const spineW = sw * 1.0;
    const [ax, ay] = arcPoint(upCx, upCy, mid(rx, sw) * over, mid(upRy, hair) * over, upTo, { shape, n });
    const [bx, by] = arcPoint(loCx, loCy, mid(rx, sw) * over, mid(loRy, hair) * over, loFrom, { shape, n });
    const shear = p.spec.stress ? Math.tan(rad(p.spec.stress)) : 0;
    const cy = (top + bot) / 2;
    const sx = (x, y) => x + (y - cy) * shear;
    path._postCorrect = () => diagonal(path, sx(ax, ay), ay, sx(bx, by), by, spineW);
  } else {
    const over = 1.28;
    const spineW = sw * 1.08;
    const [ax, ay] = arcPoint(upCx, upCy, mid(rx, sw) * over, mid(upRy, hair) * over, upTo, { shape, n });
    const [bx, by] = arcPoint(loCx, loCy, mid(rx, sw) * over, mid(loRy, hair) * over, loFrom, { shape, n });
    const shear = p.spec.stress ? Math.tan(rad(p.spec.stress)) : 0;
    const cy = (top + bot) / 2;
    const sx = (x, y) => x + (y - cy) * shear;
    diagonal(path, sx(ax, ay), ay, sx(bx, by), by, spineW);
  }
  return w;
}

lower.c = (path, p) => {
  const b = xBand(p, ROUND);
  const w = p.roundW * 0.95;
  openBowl(path, p, w / 2, b.cy, w / 2, b.ry, 0, p.spec.aperture);
  return w;
};

lower.e = (path, p) => {
  const b = xBand(p, ROUND);
  const w = p.roundW * 0.95;
  const { hairline: hair } = p.weight;
  // A bowl whose opening faces down-and-right, closed across the middle by the
  // crossbar. The gap is narrower than `c`'s because the bar already carries
  // most of the letter's identity.
  const barY = b.cy + (b.top - b.cy) * p.spec.eBarHeight;
  openBowl(path, p, w / 2, b.cy, w / 2, b.ry, -22, p.spec.aperture * 0.62);
  bar(path, 0, w, barY, hair);
  return w;
};

lower.a = (path, p) => {
  const b = xBand(p, ROUND);
  const { stem: sw, hairline: hair } = p.weight;
  if (p.spec.aStorey === 1) {
    // Single-storey: a bowl hung on a right-hand stem. Geometric and rounded
    // directions use this; it is the shape that makes them feel constructed.
    const w = p.roundW + sw * 0.1;
    stem(path, w - sw / 2, 0, p.m.xHeight, sw);
    bowl(path, p, (w - sw) / 2 + sw * 0.1, b.cy, (w - sw) / 2 + sw * 0.6, b.ry);
    return w;
  }
  // Double-storey: a small lower bowl, a full-height stem, and a hood arching
  // over the top from the stem to a free terminal on the left.
  //
  // What makes this read as two storeys is the *gap* on the left between where
  // the hood ends and where the bowl begins. Close that gap and the two merge
  // into one big oval and the letter reads as a single-storey `ɑ` — which is
  // what the first attempt produced, and why `a` looked wrong in text.
  const w = p.roundW * 0.97;
  const hoodEnd = b.top * (p.spec.aHoodEnd ?? 0.70);
  const bowlTop = b.top * p.spec.aBowlHeight;
  stem(path, w - sw / 2, 0, b.top, sw);
  bowl(path, p, w / 2, (bowlTop + b.bot) / 2, w / 2, (bowlTop - b.bot) / 2);
  // Hood: the top half of an ellipse, from the left terminal over to the stem.
  arc(path, w / 2, hoodEnd, w / 2, b.top - hoodEnd, p.weight, 180, 0, { stress: p.spec.stress });
  void hair;
  return w;
};

lower.g = (path, p) => {
  const b = xBand(p, ROUND);
  const { stem: sw, hairline: hair } = p.weight;
  const w = p.roundW + sw * 0.1;
  if (p.spec.gStorey === 1) {
    // Single-storey: bowl, stem, and a tail that hooks left below the baseline.
    stem(path, w - sw / 2, p.m.descender + p.roundW * 0.3, p.m.xHeight, sw);
    bowl(path, p, (w - sw) / 2 + sw * 0.1, b.cy, (w - sw) / 2 + sw * 0.6, b.ry);
    const hook = p.roundW * 0.34;
    const K = 0.5522847498307936;
    const bx = w - sw;
    const by = p.m.descender + hook;
    path.moveTo(bx + sw, by);
    path.bezierCurveTo(bx + sw, by - hook * K, bx + sw - (hook + sw) * K, p.m.descender, bx + sw - hook - sw * 0.2, p.m.descender);
    path.lineTo(bx + sw - hook - sw * 0.2, p.m.descender + hair);
    path.bezierCurveTo(bx + sw - (hook) * K, p.m.descender + hair, bx + sw - hair, by - (hook - hair) * K, bx + sw - hair, by);
    path.close();
    return w;
  }
  // Double-storey: upper bowl at x-height, a link, and a closed lower loop.
  const upperTop = b.top;
  const upperBot = b.top * 0.42;
  const uCy = (upperTop + upperBot) / 2;
  bowl(path, p, w / 2, uCy, w / 2, (upperTop - upperBot) / 2);
  const loopTop = -p.m.xHeight * 0.08;
  const loopBot = p.m.descender;
  bowl(path, p, w / 2, (loopTop + loopBot) / 2, w / 2 * 0.92, (loopTop - loopBot) / 2);
  // Link joining the two bowls on the right.
  rect(path, w - sw, loopTop - hair, sw, upperBot - loopTop + hair * 2);
  return w;
};

lower.s = (path, p) => {
  const b = xBand(p, ROUND);
  const w = p.roundW * 0.86;
  return sCurve(path, p, w, b.top, b.bot);
};

lower.f = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  const w = p.narrowW * 0.72;
  const hookR = p.roundW * 0.3;
  stem(path, sw / 2 + hookR * 0.1, 0, p.m.ascender - hookR, sw);
  const K = 0.5522847498307936;
  const bx = sw + hookR * 0.1;
  const by = p.m.ascender - hookR;
  path.moveTo(bx - sw, by);
  path.bezierCurveTo(bx - sw, by + hookR * K, bx - sw + (hookR) * K, p.m.ascender, bx - sw + hookR, p.m.ascender);
  path.lineTo(bx - sw + hookR, p.m.ascender - hair);
  path.bezierCurveTo(bx - sw + (hookR - hair) * K, p.m.ascender - hair, bx - sw + hair, by + (hookR - hair) * K, bx - sw + hair, by);
  path.close();
  bar(path, -hookR * 0.35, w, p.m.xHeight - hair / 2, hair);
  return w;
};

lower.t = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  const w = p.narrowW * 0.68;
  const hook = p.spec.tTail ? p.roundW * 0.26 : 0;
  stem(path, sw / 2 + hook * 0.1, hook ? hook * 0.9 : 0, p.m.xHeight + (p.m.ascender - p.m.xHeight) * 0.62, sw);
  bar(path, -hook * 0.3, w * 0.92, p.m.xHeight - hair / 2, hair);
  if (hook) {
    const K = 0.5522847498307936;
    const bx = sw + hook * 0.1;
    path.moveTo(bx, hook * 0.9);
    path.bezierCurveTo(bx, hook * 0.9 - hook * K, bx + hook * K, 0, bx + hook, 0);
    path.lineTo(bx + hook, hair);
    path.bezierCurveTo(bx + hook - (hook - hair) * K, hair, bx + hair, hook * 0.9 - (hook - hair) * K, bx + hair, hook * 0.9);
    path.close();
  }
  return w;
};

lower.k = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  const w = p.roundW * 0.94;
  const junction = p.m.xHeight * 0.42;
  stem(path, sw / 2, 0, p.m.ascender, sw);
  diagonal(path, w, p.m.xHeight, sw * 0.6, junction, hair * 1.05);
  diagonal(path, sw * 0.5, junction + hair * 0.3, w, 0, hair * 1.05);
  return w;
};

lower.v = (path, p) => {
  const w = p.roundW * 0.96;
  const top = p.m.xTop(POINTED);
  const bot = p.m.baseBottom(POINTED);
  const { hairline: hair, stem: sw } = p.weight;
  diagonal(path, sw * 0.5, top, w / 2, bot, sw * 0.92);
  diagonal(path, w - sw * 0.5, top, w / 2, bot, hair * 1.0);
  return w;
};

lower.w = (path, p) => {
  const w = p.wideW * 0.98;
  const top = p.m.xTop(POINTED);
  const bot = p.m.baseBottom(POINTED);
  const { hairline: hair, stem: sw } = p.weight;
  const q = w / 4;
  diagonal(path, sw * 0.5, top, q * 0.95, bot, sw * 0.9);
  diagonal(path, q * 0.95, bot, w / 2, top * 0.94, hair);
  diagonal(path, w / 2, top * 0.94, w - q * 0.95, bot, sw * 0.9);
  diagonal(path, w - q * 0.95, bot, w - sw * 0.5, top, hair);
  return w;
};

lower.x = (path, p) => {
  const w = p.roundW * 0.9;
  const { hairline: hair, stem: sw } = p.weight;
  diagonal(path, 0, p.m.xHeight, w, 0, sw * 0.9);
  diagonal(path, 0, 0, w, p.m.xHeight, hair * 1.05);
  return w;
};

lower.y = (path, p) => {
  const w = p.roundW * 0.96;
  const top = p.m.xTop(POINTED);
  const { hairline: hair, stem: sw } = p.weight;
  const joinY = p.m.xHeight * 0.28;
  diagonal(path, sw * 0.5, top, w / 2, joinY, sw * 0.9);
  diagonal(path, w - sw * 0.5, top, w * 0.5 - (w * 0.5 - sw * 0.5) * ((top - p.m.descender) / (top - joinY) - 1) * 0.0, joinY, hair);
  // Descending tail continues the right diagonal below the join.
  diagonal(path, w / 2 + hair * 0.1, joinY, w * 0.5 - w * 0.22, p.m.descender, hair);
  return w;
};

lower.z = (path, p) => {
  const w = p.roundW * 0.88;
  const { hairline: hair, stem: sw } = p.weight;
  bar(path, 0, w, p.m.xHeight - hair / 2, hair);
  bar(path, 0, w, hair / 2, hair);
  diagonal(path, w - hair * 0.3, p.m.xHeight - hair, hair * 0.3, hair, sw * 0.92);
  return w;
};

// ---------------------------------------------------------------------------
// Uppercase
// ---------------------------------------------------------------------------

const upper = {};

upper.H = (path, p) => {
  const w = p.wideW * 0.86;
  const { stem: sw, hairline: hair } = p.weight;
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  stem(path, w - sw / 2, 0, p.m.capHeight, sw);
  bar(path, 0, w, p.m.capHeight * 0.5, hair);
  return w;
};

upper.I = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  if (p.spec.barredI) {
    const arm = Math.max(sw * 2, p.roundW * 0.22);
    const w = sw + arm * 2;
    stem(path, w / 2, 0, p.m.capHeight, sw);
    bar(path, w / 2 - arm, w / 2 + arm, hair / 2, hair);
    bar(path, w / 2 - arm, w / 2 + arm, p.m.capHeight - hair / 2, hair);
    return w;
  }
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  return sw;
};

upper.O = (path, p) => {
  const b = capBand(p, ROUND);
  const w = p.wideW * 0.92;
  bowl(path, p, w / 2, b.cy, w / 2, b.ry);
  return w;
};

upper.Q = (path, p) => {
  const b = capBand(p, ROUND);
  const w = p.wideW * 0.92;
  bowl(path, p, w / 2, b.cy, w / 2, b.ry);
  const { stem: sw } = p.weight;
  diagonal(path, w * 0.6, b.bot + b.ry * 0.5, w * 0.94, b.bot - p.m.capHeight * 0.12, sw * 0.85);
  return w;
};

upper.C = (path, p) => {
  const b = capBand(p, ROUND);
  const w = p.wideW * 0.9;
  openBowl(path, p, w / 2, b.cy, w / 2, b.ry, 0, p.spec.aperture);
  return w;
};

upper.G = (path, p) => {
  const b = capBand(p, ROUND);
  const w = p.wideW * 0.92;
  const { stem: sw, hairline: hair } = p.weight;
  // `G` is `C` with the lower terminal squared off by a spur and a crossbar.
  openBowl(path, p, w / 2, b.cy, w / 2, b.ry, -14, p.spec.aperture * 0.62);
  bar(path, w * 0.52, w, b.cy - hair * 0.1, hair);
  stem(path, w - sw / 2, b.cy - hair * 0.6, b.cy + p.m.capHeight * 0.06, sw);
  return w;
};

upper.S = (path, p) => {
  const b = capBand(p, ROUND);
  const w = p.wideW * 0.78;
  return sCurve(path, p, w, b.top, b.bot);
};

upper.E = (path, p) => {
  const w = p.narrowW * 0.94;
  const { stem: sw, hairline: hair } = p.weight;
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  bar(path, 0, w, p.m.capHeight - hair / 2, hair);
  bar(path, 0, w * 0.9, p.m.capHeight * 0.5, hair);
  bar(path, 0, w, hair / 2, hair);
  return w;
};

upper.F = (path, p) => {
  const w = p.narrowW * 0.94;
  const { stem: sw, hairline: hair } = p.weight;
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  bar(path, 0, w, p.m.capHeight - hair / 2, hair);
  bar(path, 0, w * 0.9, p.m.capHeight * 0.52, hair);
  return w;
};

upper.L = (path, p) => {
  const w = p.narrowW * 0.9;
  const { stem: sw, hairline: hair } = p.weight;
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  bar(path, 0, w, hair / 2, hair);
  return w;
};

upper.T = (path, p) => {
  const w = p.narrowW * 1.02;
  const { stem: sw, hairline: hair } = p.weight;
  stem(path, w / 2, 0, p.m.capHeight, sw);
  bar(path, 0, w, p.m.capHeight - hair / 2, hair);
  return w;
};

upper.B = (path, p) => {
  const w = p.narrowW * 1.0;
  const { stem: sw } = p.weight;
  const split = p.m.capHeight * 0.53;
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  const upTop = p.m.capHeight;
  const upBot = split;
  bowl(path, p, (w + sw) / 2 - sw * 0.35, (upTop + upBot) / 2, (w - sw) / 2 + sw * 0.2, (upTop - upBot) / 2 + p.m.capOvershoot * 0.3);
  const loTop = split;
  const loBot = p.m.baseBottom(ROUND);
  bowl(path, p, (w + sw) / 2 - sw * 0.2, (loTop + loBot) / 2, (w - sw) / 2 + sw * 0.35, (loTop - loBot) / 2);
  return w;
};

upper.P = (path, p) => {
  const w = p.narrowW * 0.98;
  const { stem: sw } = p.weight;
  const split = p.m.capHeight * 0.46;
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  bowl(path, p, (w + sw) / 2 - sw * 0.25, (p.m.capHeight + split) / 2, (w - sw) / 2 + sw * 0.3, (p.m.capHeight - split) / 2 + p.m.capOvershoot * 0.4);
  return w;
};

upper.R = (path, p) => {
  const w = p.narrowW * 1.0;
  const { stem: sw, hairline: hair } = p.weight;
  const split = p.m.capHeight * 0.48;
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  bowl(path, p, (w + sw) / 2 - sw * 0.3, (p.m.capHeight + split) / 2, (w - sw) / 2 + sw * 0.25, (p.m.capHeight - split) / 2 + p.m.capOvershoot * 0.4);
  diagonal(path, w * 0.52, split, w, 0, hair * 1.1);
  return w;
};

upper.D = (path, p) => {
  const w = p.wideW * 0.88;
  const { stem: sw } = p.weight;
  const b = capBand(p, ROUND);
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  bowl(path, p, (w + sw) / 2 - sw * 0.4, b.cy, (w - sw) / 2 + sw * 0.4, b.ry);
  return w;
};

upper.U = (path, p) => {
  const w = p.wideW * 0.86;
  archedStem(path, p, {
    x0: 0, x1: w, yTop: p.m.capHeight, yBot: p.m.baseBottom(ROUND), flip: true,
  });
  stem(path, w - p.weight.stem / 2, 0, p.m.capHeight, p.weight.stem);
  stem(path, p.weight.stem / 2, 0, p.m.capHeight, p.weight.stem);
  return w;
};

upper.J = (path, p) => {
  const w = p.narrowW * 0.78;
  const { stem: sw, hairline: hair } = p.weight;
  const hook = p.m.capHeight * 0.26;
  stem(path, w - sw / 2, hook, p.m.capHeight, sw);
  const K = 0.5522847498307936;
  const bx = w - sw;
  path.moveTo(bx + sw, hook);
  path.bezierCurveTo(bx + sw, hook - (hook + p.m.capOvershoot) * K, bx + sw - (w - sw * 0.5) * K, -p.m.capOvershoot, sw * 0.2, -p.m.capOvershoot);
  path.lineTo(sw * 0.2, -p.m.capOvershoot + hair);
  path.bezierCurveTo(bx + sw - (w - sw) * K, -p.m.capOvershoot + hair, bx + sw - hair, hook - hook * K, bx + sw - hair, hook);
  path.close();
  return w;
};

upper.A = (path, p) => {
  const w = p.wideW * 0.9;
  const { stem: sw, hairline: hair } = p.weight;
  const top = p.m.capTop(POINTED);
  diagonal(path, w / 2, top, sw * 0.4, 0, hair * 1.05);
  diagonal(path, w / 2, top, w - sw * 0.4, 0, sw * 0.95);
  bar(path, w * 0.19, w * 0.81, p.m.capHeight * 0.26, hair);
  return w;
};

upper.V = (path, p) => {
  const w = p.wideW * 0.9;
  const { stem: sw, hairline: hair } = p.weight;
  const bot = p.m.baseBottom(POINTED);
  diagonal(path, sw * 0.45, p.m.capHeight, w / 2, bot, sw * 0.95);
  diagonal(path, w - sw * 0.45, p.m.capHeight, w / 2, bot, hair * 1.05);
  return w;
};

upper.W = (path, p) => {
  const w = p.wideW * 1.3;
  const { stem: sw, hairline: hair } = p.weight;
  const bot = p.m.baseBottom(POINTED);
  const q = w / 4;
  diagonal(path, sw * 0.45, p.m.capHeight, q * 0.92, bot, sw * 0.92);
  diagonal(path, q * 0.92, bot, w / 2, p.m.capHeight * 0.94, hair);
  diagonal(path, w / 2, p.m.capHeight * 0.94, w - q * 0.92, bot, sw * 0.92);
  diagonal(path, w - q * 0.92, bot, w - sw * 0.45, p.m.capHeight, hair);
  return w;
};

upper.X = (path, p) => {
  const w = p.wideW * 0.84;
  const { stem: sw, hairline: hair } = p.weight;
  diagonal(path, 0, p.m.capHeight, w, 0, sw * 0.92);
  diagonal(path, 0, 0, w, p.m.capHeight, hair * 1.05);
  return w;
};

upper.Y = (path, p) => {
  const w = p.wideW * 0.86;
  const { stem: sw, hairline: hair } = p.weight;
  const joinY = p.m.capHeight * 0.44;
  diagonal(path, 0, p.m.capHeight, w / 2, joinY, sw * 0.92);
  diagonal(path, w, p.m.capHeight, w / 2, joinY, hair * 1.05);
  stem(path, w / 2, 0, joinY + hair * 0.4, sw);
  return w;
};

upper.K = (path, p) => {
  const w = p.narrowW * 1.08;
  const { stem: sw, hairline: hair } = p.weight;
  const junction = p.m.capHeight * 0.46;
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  diagonal(path, w, p.m.capHeight, sw * 0.6, junction, hair * 1.05);
  diagonal(path, sw * 0.5, junction + hair * 0.25, w, 0, sw * 0.9);
  return w;
};

upper.M = (path, p) => {
  const w = p.wideW * 1.16;
  const { stem: sw, hairline: hair } = p.weight;
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  stem(path, w - sw / 2, 0, p.m.capHeight, sw);
  diagonal(path, sw * 0.5, p.m.capHeight, w / 2, p.m.capHeight * 0.12, hair * 1.1);
  diagonal(path, w - sw * 0.5, p.m.capHeight, w / 2, p.m.capHeight * 0.12, hair * 1.1);
  return w;
};

upper.N = (path, p) => {
  const w = p.wideW * 0.92;
  const { stem: sw } = p.weight;
  stem(path, sw / 2, 0, p.m.capHeight, sw);
  stem(path, w - sw / 2, 0, p.m.capHeight, sw);
  diagonal(path, sw * 0.5, p.m.capHeight, w - sw * 0.5, 0, sw * 0.92);
  return w;
};

upper.Z = (path, p) => {
  const w = p.narrowW * 1.04;
  const { stem: sw, hairline: hair } = p.weight;
  bar(path, 0, w, p.m.capHeight - hair / 2, hair);
  bar(path, 0, w, hair / 2, hair);
  diagonal(path, w - hair * 0.3, p.m.capHeight - hair, hair * 0.3, hair, sw * 0.92);
  return w;
};

// ---------------------------------------------------------------------------
// Digits
// ---------------------------------------------------------------------------

const digits = {};

digits['0'] = (path, p) => {
  const b = capBand(p, ROUND);
  const w = p.narrowW * 1.02;
  const h = p.m.figureHeight;
  const cy = h / 2;
  bowl(path, p, w / 2, cy, w / 2, cy + p.m.capOvershoot);
  if (p.spec.slashedZero) {
    const { hairline: hair } = p.weight;
    diagonal(path, w * 0.26, h * 0.30, w * 0.74, h * 0.70, hair * 0.7);
  }
  void b;
  return w;
};

digits['1'] = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  const w = p.narrowW * 0.7;
  const h = p.m.figureHeight;
  stem(path, w * 0.55, 0, h, sw);
  diagonal(path, w * 0.55 - sw * 0.5, h, w * 0.08, h * 0.78, hair);
  if (p.spec.footedOne) bar(path, 0, w, hair / 2, hair);
  return w;
};

digits['2'] = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  const w = p.narrowW * 0.98;
  const h = p.m.figureHeight;
  arc(path, w / 2, h * 0.72, w / 2, h * 0.28 + p.m.capOvershoot, p.weight, 200, -25, { stress: p.spec.stress });
  diagonal(path, w * 0.94, h * 0.55, hair * 0.5, hair, sw * 0.9);
  bar(path, 0, w, hair / 2, hair);
  return w;
};

digits['3'] = (path, p) => {
  const { hairline: hair } = p.weight;
  const w = p.narrowW * 0.94;
  const h = p.m.figureHeight;
  const upRy = h * 0.27 + p.m.capOvershoot * 0.5;
  const loRy = h * 0.29 + p.m.capOvershoot * 0.5;
  arc(path, w / 2, h - upRy, w / 2, upRy, p.weight, 175, -80, { stress: p.spec.stress });
  arc(path, w / 2, loRy, w / 2, loRy, p.weight, 95, -175, { stress: p.spec.stress });
  bar(path, w * 0.3, w * 0.72, h * 0.5, hair * 0.92);
  return w;
};

digits['4'] = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  const w = p.narrowW * 1.02;
  const h = p.m.figureHeight;
  stem(path, w * 0.72, 0, h, sw);
  diagonal(path, w * 0.72 - sw * 0.4, h, 0, h * 0.28, hair);
  bar(path, 0, w, h * 0.28 - hair * 0.5 + hair / 2, hair);
  return w;
};

digits['5'] = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  const w = p.narrowW * 0.94;
  const h = p.m.figureHeight;
  bar(path, 0, w * 0.94, h - hair / 2, hair);
  stem(path, sw / 2, h * 0.52, h, sw);
  arc(path, w / 2, h * 0.29, w / 2, h * 0.29 + p.m.capOvershoot, p.weight, 120, -190, { stress: p.spec.stress });
  return w;
};

digits['6'] = (path, p) => {
  const w = p.narrowW * 0.96;
  const h = p.m.figureHeight;
  const loRy = h * 0.32 + p.m.capOvershoot;
  bowl(path, p, w / 2, loRy - p.m.capOvershoot, w / 2, loRy);
  arc(path, w / 2, h - loRy * 0.95, w / 2, h - loRy * 1.9, p.weight, 180, 60, { stress: p.spec.stress });
  return w;
};

digits['7'] = (path, p) => {
  const { stem: sw, hairline: hair } = p.weight;
  const w = p.narrowW * 0.94;
  const h = p.m.figureHeight;
  bar(path, 0, w, h - hair / 2, hair);
  diagonal(path, w * 0.9, h - hair, w * 0.26, 0, sw * 0.9);
  return w;
};

digits['8'] = (path, p) => {
  const w = p.narrowW * 0.96;
  const h = p.m.figureHeight;
  const upRy = h * 0.26 + p.m.capOvershoot * 0.6;
  const loRy = h * 0.29 + p.m.capOvershoot;
  bowl(path, p, w / 2, h - upRy, w / 2 * 0.9, upRy);
  bowl(path, p, w / 2, loRy - p.m.capOvershoot, w / 2, loRy);
  return w;
};

digits['9'] = (path, p) => {
  const w = p.narrowW * 0.96;
  const h = p.m.figureHeight;
  const upRy = h * 0.32 + p.m.capOvershoot;
  bowl(path, p, w / 2, h - upRy, w / 2, upRy);
  arc(path, w / 2, upRy * 0.95, w / 2, h - upRy * 1.9, p.weight, 0, -120, { stress: p.spec.stress });
  return w;
};

// ---------------------------------------------------------------------------
// Punctuation
// ---------------------------------------------------------------------------

const punct = {};

const dotR = (p) => p.weight.stem * 0.5 * p.spec.dotScale;

function punctDot(path, p, cx, cy) {
  const r = dotR(p);
  if (p.spec.dotShape === 'square') rect(path, cx - r, cy - r, r * 2, r * 2);
  else if (p.spec.dotShape === 'superellipse') superellipse(path, cx, cy, r, r, p.spec.superN);
  else ellipse(path, cx, cy, r, r);
}

punct['.'] = (path, p) => { const r = dotR(p); punctDot(path, p, r, r); return r * 2; };
punct[','] = (path, p) => {
  const r = dotR(p);
  punctDot(path, p, r, r);
  quad(path, [r * 0.2, 0], [r * 1.1, 0], [r * 0.5, -r * 2.1], [r * 0.1, -r * 2.1]);
  return r * 2;
};
punct[':'] = (path, p) => {
  const r = dotR(p);
  punctDot(path, p, r, r);
  punctDot(path, p, r, p.m.xHeight - r);
  return r * 2;
};
punct[';'] = (path, p) => {
  const r = dotR(p);
  punct[','](path, p);
  punctDot(path, p, r, p.m.xHeight - r);
  return r * 2;
};
punct['!'] = (path, p) => {
  const { stem: sw } = p.weight;
  const r = dotR(p);
  punctDot(path, p, r, r);
  quad(path, [r - sw * 0.42, p.m.capHeight], [r + sw * 0.42, p.m.capHeight], [r + sw * 0.26, r * 2.4], [r - sw * 0.26, r * 2.4]);
  return r * 2;
};
punct['?'] = (path, p) => {
  const { stem: sw } = p.weight;
  const w = p.narrowW * 0.72;
  const r = dotR(p);
  punctDot(path, p, w / 2, r);
  const topRy = p.m.capHeight * 0.26;
  const cy = p.m.capHeight - topRy;
  // Bowl: up the left side, over the top, down the right, and back in under
  // it. Stopping at 4 degrees — the right extreme — left an arch, not a bowl.
  const end = -62;
  arc(path, w / 2, cy, w / 2, topRy, p.weight, 200, end, { stress: p.spec.stress });
  // Neck: the bowl's terminal swings down and left onto the stem. Its top edge
  // is the arc's own end face — inner and outer radius at `end`, sheared by the
  // same stress — so the two meet flush at any weight instead of leaving a spur.
  const shear = Math.tan((p.spec.stress * Math.PI) / 180);
  const face = (rx, ry) => {
    const [x, y] = arcPoint(w / 2, cy, rx, ry, end);
    return [x + (y - cy) * shear, y];
  };
  const outer = face(w / 2, topRy);
  const inner = face(w / 2 - p.weight.stem, topRy - p.weight.hairline);
  const neckY = p.m.capHeight * 0.4;
  const half = sw * 0.42;
  quad(path, inner, outer, [w / 2 + half, neckY], [w / 2 - half, neckY]);
  stem(path, w / 2, r * 2.6, neckY, sw * 0.84);
  return w;
};
punct["'"] = (path, p) => {
  const { stem: sw } = p.weight;
  const top = p.m.capHeight;
  quad(path, [sw * 0.08, top], [sw * 0.92, top], [sw * 0.72, top - sw * 1.5], [sw * 0.28, top - sw * 1.5]);
  return sw;
};
punct['"'] = (path, p) => {
  const { stem: sw } = p.weight;
  const top = p.m.capHeight;
  quad(path, [sw * 0.08, top], [sw * 0.92, top], [sw * 0.72, top - sw * 1.5], [sw * 0.28, top - sw * 1.5]);
  quad(path, [sw * 1.28, top], [sw * 2.12, top], [sw * 1.92, top - sw * 1.5], [sw * 1.48, top - sw * 1.5]);
  return sw * 2.2;
};
punct['-'] = (path, p) => {
  const w = p.narrowW * 0.5;
  bar(path, 0, w, p.m.xHeight * 0.46, p.weight.hairline);
  return w;
};
punct['/'] = (path, p) => {
  const w = p.narrowW * 0.6;
  diagonal(path, 0, -p.m.xHeight * 0.12, w, p.m.capHeight, p.weight.hairline * 1.05);
  return w;
};
punct['('] = (path, p) => {
  const w = p.narrowW * 0.42;
  const top = p.m.capHeight * 1.04;
  const bot = -p.m.capHeight * 0.22;
  arc(path, w, (top + bot) / 2, w * 0.95, (top - bot) / 2, p.weight, 130, 230, { steps: 40 });
  return w;
};
punct[')'] = (path, p) => {
  const w = p.narrowW * 0.42;
  const top = p.m.capHeight * 1.04;
  const bot = -p.m.capHeight * 0.22;
  arc(path, 0, (top + bot) / 2, w * 0.95, (top - bot) / 2, p.weight, 50, -50, { steps: 40 });
  return w;
};

// Basic UI symbols. Keep these in the direction skeleton so the mechanical
// proof font and every derived style share the same mapped character set.
const symbols = {};

symbols['#'] = (path, p) => {
  const w = p.narrowW * 0.95;
  const { stem: sw } = p.weight;
  const h = p.m.figureHeight;
  diagonal(path, w * 0.28, -20, w * 0.42, h + 20, sw * 0.55);
  diagonal(path, w * 0.64, -20, w * 0.78, h + 20, sw * 0.55);
  bar(path, 0, w, h * 0.35, sw * 0.55);
  bar(path, 0, w, h * 0.65, sw * 0.55);
  return w;
};
symbols['$'] = (path, p) => {
  const w = p.wideW * 0.9;
  const h = p.m.figureHeight;
  const sw = p.weight.stem;
  sCurve(path, p, w, h, 0);
  stem(path, w / 2 - sw * 0.28, -30, h + 60, sw * 0.56);
  return w;
};
symbols['%'] = (path, p) => {
  const w = p.wideW * 0.8;
  const h = p.m.figureHeight;
  const r = p.weight.stem * 0.7;
  ring(path, w * 0.2, h * 0.78, r, r, p.weight);
  ring(path, w * 0.8, h * 0.22, r, r, p.weight);
  diagonal(path, w * 0.85, h + 20, w * 0.15, -20, p.weight.stem * 0.55);
  return w;
};
symbols['&'] = (path, p) => {
  const w = p.wideW * 0.9;
  const h = p.m.figureHeight;
  const r = p.weight.stem * 1.55;
  ring(path, w * 0.38, h * 0.72, r, r, p.weight);
  arc(path, w * 0.42, h * 0.35, w * 0.34, h * 0.3, p.weight, 205, -35, { stress: p.spec.stress });
  diagonal(path, w * 0.35, h * 0.42, w * 0.92, 0, p.weight.stem * 0.7);
  return w;
};
symbols['*'] = (path, p) => {
  const w = p.narrowW * 0.65;
  const cx = w / 2;
  const cy = p.m.xHeight * 0.72;
  const outer = w * 0.38;
  const inner = outer * 0.32;
  for (let i = 0; i < 12; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 6;
    const r = i % 2 === 0 ? outer : inner;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.close();
  return w;
};
symbols['+'] = (path, p) => {
  const w = p.narrowW * 0.8;
  const arm = w * 0.34;
  const cy = p.m.figureHeight * 0.5;
  bar(path, w / 2 - arm, w / 2 + arm, cy, p.weight.hairline);
  stem(path, w / 2, cy - arm, cy + arm, p.weight.hairline);
  return w;
};
symbols['<'] = (path, p) => {
  const w = p.narrowW * 0.8;
  const cy = p.m.figureHeight * 0.5;
  diagonal(path, w * 0.8, p.m.figureHeight * 0.78, w * 0.2, cy, p.weight.hairline);
  diagonal(path, w * 0.2, cy, w * 0.8, p.m.figureHeight * 0.22, p.weight.hairline);
  return w;
};
symbols['='] = (path, p) => {
  const w = p.narrowW * 0.85;
  bar(path, 0, w, p.m.figureHeight * 0.38, p.weight.hairline);
  bar(path, 0, w, p.m.figureHeight * 0.62, p.weight.hairline);
  return w;
};
symbols['>'] = (path, p) => {
  const w = p.narrowW * 0.8;
  const cy = p.m.figureHeight * 0.5;
  diagonal(path, w * 0.2, p.m.figureHeight * 0.78, w * 0.8, cy, p.weight.hairline);
  diagonal(path, w * 0.8, cy, w * 0.2, p.m.figureHeight * 0.22, p.weight.hairline);
  return w;
};
symbols['@'] = (path, p) => {
  const w = p.wideW * 0.95;
  const h = p.m.figureHeight;
  ring(path, w / 2, h * 0.5, w * 0.42, h * 0.38, p.weight);
  ring(path, w * 0.52, h * 0.5, w * 0.18, h * 0.2, p.weight);
  stem(path, w * 0.62, h * 0.3, h * 0.7, p.weight.stem * 0.7);
  return w;
};
symbols['['] = (path, p) => {
  const w = p.narrowW * 0.5;
  stem(path, p.weight.stem / 2, -20, p.m.figureHeight + 40, p.weight.stem);
  bar(path, 0, w, p.m.figureHeight, p.weight.hairline);
  bar(path, 0, w, 0, p.weight.hairline);
  return w;
};
// Drawn from `/`'s own numbers rather than a second set of them, so the pair
// keeps one advance and one slope at every weight (#310).
symbols['\\'] = (path, p) => {
  const w = p.narrowW * 0.6;
  diagonal(path, 0, p.m.capHeight, w, -p.m.xHeight * 0.12, p.weight.hairline * 1.05);
  return w;
};
symbols[']'] = (path, p) => {
  const w = p.narrowW * 0.5;
  stem(path, w - p.weight.stem / 2, -20, p.m.figureHeight + 40, p.weight.stem);
  bar(path, 0, w, p.m.figureHeight, p.weight.hairline);
  bar(path, 0, w, 0, p.weight.hairline);
  return w;
};
// The chevron of `<`/`>` turned onto its side and lifted to the cap line.
symbols['^'] = (path, p) => {
  const w = p.narrowW * 0.8;
  const top = p.m.capHeight;
  const bot = p.m.capHeight * 0.58;
  diagonal(path, 0, bot, w / 2, top, p.weight.hairline);
  diagonal(path, w / 2, top, w, bot, p.weight.hairline);
  return w;
};
symbols['_'] = (path, p) => {
  const w = p.narrowW * 0.85;
  bar(path, 0, w, -p.weight.hairline / 2, p.weight.hairline);
  return w;
};
// A single stroke leaning the opposite way to `'`, which is what keeps the two
// apart: they share the cap line and nothing else.
symbols['`'] = (path, p) => {
  const { stem: sw } = p.weight;
  const w = sw * 1.2;
  const top = p.m.capHeight;
  diagonal(path, 0, top, w, top - sw * 1.9, p.weight.hairline);
  return w;
};
symbols['{'] = (path, p) => {
  const w = p.narrowW * 0.55;
  arc(path, w * 0.75, p.m.figureHeight * 0.75, w * 0.6, p.m.figureHeight * 0.25, p.weight, 90, 270, { stress: p.spec.stress });
  arc(path, w * 0.75, p.m.figureHeight * 0.25, w * 0.6, p.m.figureHeight * 0.25, p.weight, 90, 270, { stress: p.spec.stress });
  return w;
};
symbols['|'] = (path, p) => {
  const w = p.narrowW * 0.35;
  stem(path, p.weight.hairline / 2, -20, p.m.figureHeight + 40, p.weight.hairline);
  return w;
};
symbols['}'] = (path, p) => {
  const w = p.narrowW * 0.55;
  arc(path, w * 0.25, p.m.figureHeight * 0.75, w * 0.6, p.m.figureHeight * 0.25, p.weight, 90, -90, { stress: p.spec.stress });
  arc(path, w * 0.25, p.m.figureHeight * 0.25, w * 0.6, p.m.figureHeight * 0.25, p.weight, 90, -90, { stress: p.spec.stress });
  return w;
};
/**
 * A sine centreline offset vertically, rather than two `arc()` lobes.
 *
 * `arc()` takes its thickness off the radii — `rx - weight.stem` — so a lobe
 * only a quarter of the glyph wide inverts at the heavy weights: at
 * 04-mechanical-bold the lobe radius is 94 units against a 118-unit stem. A
 * vertical offset is the same constant-thickness rule `bar()` already uses for
 * `-` and `=`, and it holds at every weight in the set.
 */
symbols['~'] = (path, p) => {
  const w = p.narrowW * 0.85;
  const t = p.weight.hairline;
  const cy = p.m.xHeight * 0.62;
  const amp = Math.max(p.m.xHeight * 0.12, t * 0.55);
  const STEPS = 48;
  const at = (i) => [(i / STEPS) * w, cy + Math.sin((i / STEPS) * 2 * Math.PI) * amp];
  const [x0, y0] = at(0);
  path.moveTo(x0, y0 + t / 2);
  for (let i = 1; i <= STEPS; i += 1) { const [x, y] = at(i); path.lineTo(x, y + t / 2); }
  for (let i = STEPS; i >= 0; i -= 1) { const [x, y] = at(i); path.lineTo(x, y - t / 2); }
  path.close();
  return w;
};

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

// The letterform set every consumer needs, and the symbol set that only the
// direction fonts were missing. They are kept apart because
// `expand-latin-set.mjs` already draws all sixteen symbols for the proportional
// family and skips any codepoint the base has already mapped - so a symbol in
// the base is a substitution there, not an addition (#343).
const CORE_GLYPHS = { ...upper, ...lower, ...digits, ...punct };
const GLYPHS = { ...CORE_GLYPHS, ...symbols };

/**
 * Sidebearings.
 *
 * Round shapes need less clearance than flat ones because their extreme touches
 * the neighbour at only one point, so they get a reduced bearing. This is the
 * minimum needed to stop `r`+`a` and `a`+`m` colliding, which the current Bold
 * does at text size.
 */
function sidebearingFor(ch, p) {
  const base = p.sb;
  const kind = alignmentOf(ch);
  if (kind === ROUND) return Math.round(base * p.spec.roundBearing);
  if (kind === POINTED) return Math.round(base * p.spec.pointedBearing);
  if ('ILEFHTBDPRKN'.includes(ch)) return Math.round(base * 1.0);
  if ('.,:;!?\'"'.includes(ch)) return Math.round(base * 0.85);
  return base;
}

/**
 * Build one direction into an opentype.js Font.
 *
 * `symbols: false` builds the letterforms only. Callers that hand the result to
 * `expand-latin-set.mjs` must pass it: that layer draws its own `#$%&*+<=>@[]_{|}`
 * and refuses to touch a codepoint the base already mapped, so leaving the
 * skeleton's symbols in the base silently replaces sixteen finished glyphs (#343).
 */
export function buildFont(spec, { symbols: includeSymbols = true } = {}) {
  const p = pen(spec);
  const glyphs = [
    new opentype.Glyph({ name: '.notdef', unicode: 0, advanceWidth: p.roundW * 0.6, path: new opentype.Path() }),
    new opentype.Glyph({ name: 'space', unicode: 32, advanceWidth: Math.round(p.roundW * 0.55), path: new opentype.Path() }),
  ];

  for (const [ch, fn] of Object.entries(includeSymbols ? GLYPHS : CORE_GLYPHS)) {
    const path = new opentype.Path();
    const black = fn(path, p);
    const lsb = sidebearingFor(ch, p);
    const rsb = sidebearingFor(ch, p);
    correctDirections(path);
    if (path._postCorrect) { path._postCorrect(); delete path._postCorrect; }
    if (spec.slant) shearAbout(path, 0, 0, spec.slant);
    // Place the glyph on its sidebearing using the ink it actually drew, not
    // the nominal width it reported. `t` and `f` project left of their origin;
    // trusting the reported width let them overlap the preceding letter.
    const bounds = pathBounds(path);
    const inkMin = bounds ? bounds[0] : 0;
    const inkMax = bounds ? bounds[2] : black;
    const shift = lsb - inkMin;
    for (const cmd of path.commands) {
      if (cmd.x !== undefined) cmd.x += shift;
      if (cmd.x1 !== undefined) cmd.x1 += shift;
      if (cmd.x2 !== undefined) cmd.x2 += shift;
    }
    glyphs.push(new opentype.Glyph({
      name: glyphName(ch),
      unicode: ch.codePointAt(0),
      advanceWidth: Math.round(inkMax - inkMin + lsb + rsb),
      path,
    }));
  }

  return new opentype.Font({
    familyName: spec.familyName,
    styleName: 'Regular',
    unitsPerEm: p.m.UPM,
    ascender: p.m.ascender,
    descender: p.m.descender,
    glyphs,
  });
}

const NAMES = {
  '.': 'uni002E', ',': 'uni002C', ':': 'uni003A', ';': 'uni003B',
  '!': 'uni0021', '?': 'uni003F', "'": 'uni0027', '"': 'uni0022',
  '-': 'uni002D', '/': 'slash', '(': 'parenleft', ')': 'parenright',
  '\\': 'backslash', '^': 'asciicircum', '`': 'grave', '~': 'asciitilde',
  '#': 'numbersign', '$': 'dollar', '%': 'percent', '&': 'ampersand',
  '*': 'asterisk', '+': 'plus', '<': 'less', '=': 'equal', '>': 'greater',
  '@': 'at', '[': 'bracketleft', ']': 'bracketright', '_': 'underscore',
  '{': 'braceleft', '|': 'bar', '}': 'braceright',
};

function glyphName(ch) {
  if (NAMES[ch]) return NAMES[ch];
  if (/[0-9]/.test(ch)) return ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][Number(ch)];
  if (/[a-zA-Z]/.test(ch)) return ch;
  // A PostScript glyph name is [A-Za-z_][A-Za-z0-9._]*; `(`, `)`, `[`, `]`, `{`,
  // `}`, `<`, `>`, `/` and `%` are forbidden outright. Falling through used to
  // emit the character itself, which shipped sixteen glyphs named `$`, `[`, `{`
  // and so on in all seven fonts (#343).
  throw new Error(`no glyph name for ${JSON.stringify(ch)}; add it to NAMES`);
}

export { GLYPHS, CORE_GLYPHS, symbols as SYMBOL_GLYPHS, glyphName, sidebearingFor };
export { FLAT, ROUND, POINTED };
