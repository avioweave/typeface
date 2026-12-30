/**
 * geometry.mjs
 *
 * Winding-safe path primitives for the type directions in `scripts/type/`.
 *
 * ## Winding convention (the whole point of this module)
 *
 * TrueType fills with the non-zero winding rule. Every *outer* contour in this
 * module is drawn *clockwise* in a y-up coordinate system, and every *counter*
 * (the hole in an `o`, `a`, `e`) is drawn *counter-clockwise*.
 *
 * That single rule is what lets a glyph be assembled from overlapping pieces —
 * a bowl laid over a stem unions into one solid shape instead of cancelling.
 * The previous generator mixed directions (`rect` was counter-clockwise while
 * `ellipse` was clockwise), so wherever a bowl met a stem the two windings
 * summed to zero and punched a hole. That is why `a`, `b`, `d`, `p` and `q`
 * rendered with their bowls detached.
 *
 * Do not add a primitive here without stating its direction, and do not mix.
 */

/** Bezier circle constant: distance to the control point, as a fraction of r. */
const KAPPA = 0.5522847498307936;

/** A minimal path-like object for drawing into before shearing. */
function scratchPath() {
  const commands = [];
  return {
    commands,
    moveTo(x, y) { commands.push({ type: 'M', x, y }); },
    lineTo(x, y) { commands.push({ type: 'L', x, y }); },
    bezierCurveTo(x1, y1, x2, y2, x, y) { commands.push({ type: 'C', x1, y1, x2, y2, x, y }); },
    quadraticCurveTo(x1, y1, x, y) { commands.push({ type: 'Q', x1, y1, x, y }); },
    close() { commands.push({ type: 'Z' }); },
  };
}

// ---------------------------------------------------------------------------
// Rectilinear (clockwise)
// ---------------------------------------------------------------------------

/**
 * Axis-aligned rectangle, clockwise, from its lower-left corner.
 * Bottom-left -> top-left -> top-right -> bottom-right.
 */
export function rect(path, x, y, w, h) {
  path.moveTo(x, y);
  path.lineTo(x, y + h);
  path.lineTo(x + w, y + h);
  path.lineTo(x + w, y);
  path.close();
}

/** Vertical stem of width `w` centred on `xCenter`, spanning y0..y1. */
export function stem(path, xCenter, y0, y1, w) {
  rect(path, xCenter - w / 2, y0, w, y1 - y0);
}

/** Horizontal bar of thickness `t` centred on `yCenter`, spanning x0..x1. */
export function bar(path, x0, x1, yCenter, t) {
  rect(path, x0, yCenter - t / 2, x1 - x0, t);
}

/**
 * Quadrilateral through four points, in the order given.
 * The caller is responsible for supplying them clockwise.
 */
export function quad(path, p0, p1, p2, p3) {
  path.moveTo(p0[0], p0[1]);
  path.lineTo(p1[0], p1[1]);
  path.lineTo(p2[0], p2[1]);
  path.lineTo(p3[0], p3[1]);
  path.close();
}

/**
 * Oblique stroke of width `w` (measured horizontally) running between two
 * centreline points. Used for the diagonals of `A K M N V W X Y Z v w x y z`.
 */
export function diagonal(path, x0, y0, x1, y1, w) {
  const half = w / 2;
  // Ordered so the result is clockwise for both leaning directions.
  const up = y1 >= y0;
  const a = [x0 - half, y0];
  const b = [x1 - half, y1];
  const c = [x1 + half, y1];
  const d = [x0 + half, y0];
  if (up) quad(path, a, b, c, d);
  else quad(path, d, c, b, a);
}

// ---------------------------------------------------------------------------
// Curves (clockwise outer, counter-clockwise counter)
// ---------------------------------------------------------------------------

/** Full ellipse, clockwise: top -> right -> bottom -> left. */
export function ellipse(path, cx, cy, rx, ry) {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  path.moveTo(cx, cy + ry);
  path.bezierCurveTo(cx + kx, cy + ry, cx + rx, cy + ky, cx + rx, cy);
  path.bezierCurveTo(cx + rx, cy - ky, cx + kx, cy - ry, cx, cy - ry);
  path.bezierCurveTo(cx - kx, cy - ry, cx - rx, cy - ky, cx - rx, cy);
  path.bezierCurveTo(cx - rx, cy + ky, cx - kx, cy + ry, cx, cy + ry);
  path.close();
}

/** Full ellipse, counter-clockwise. Use only for counters. */
export function ellipseCounter(path, cx, cy, rx, ry) {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  path.moveTo(cx, cy + ry);
  path.bezierCurveTo(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy);
  path.bezierCurveTo(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry);
  path.bezierCurveTo(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy);
  path.bezierCurveTo(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry);
  path.close();
}

/**
 * Superellipse |x/rx|^n + |y/ry|^n = 1, sampled and emitted as a polyline.
 *
 * `n = 2` is an ellipse; `n = 4` is the soft square used by the superellipse
 * and mechanical directions; large `n` approaches a rectangle. Sampling is
 * uniform in the parametric angle, which is dense enough at 96 steps that the
 * facets are invisible at any size a screen will show.
 */
export function superellipse(path, cx, cy, rx, ry, n, { counter = false, steps = 96 } = {}) {
  const pts = [];
  for (let i = 0; i < steps; i += 1) {
    // Start at the top and run clockwise, matching `ellipse`.
    const t = (Math.PI / 2) - (2 * Math.PI * i) / steps;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const x = cx + Math.sign(ct) * Math.abs(ct) ** (2 / n) * rx;
    const y = cy + Math.sign(st) * Math.abs(st) ** (2 / n) * ry;
    pts.push([x, y]);
  }
  if (counter) pts.reverse();
  path.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) path.lineTo(pts[i][0], pts[i][1]);
  path.close();
}

/**
 * A closed ring: outer shape minus a concentric inner shape.
 *
 * `shape` selects the construction, which is one of the things that separates
 * the directions from each other:
 *   'ellipse'      — classical oval bowl
 *   'circle'       — forced-circular bowl (geometric)
 *   'superellipse' — soft square, controlled by `n`
 *
 * `weight.stem` is the thickness at the sides, `weight.hairline` at the top and
 * bottom, so a ring carries the direction's stroke contrast. `stress` tilts the
 * whole ring to give a calligraphic axis.
 */
export function ring(path, cx, cy, rx, ry, weight, { shape = 'ellipse', n = 4, stress = 0 } = {}) {
  const side = weight.stem;
  const flat = weight.hairline;
  const inner = { rx: rx - side, ry: ry - flat };

  if (stress !== 0) {
    // Draw upright into a scratch path, then shear about the ring centre.
    const scratch = scratchPath();
    ringUpright(scratch, cx, cy, rx, ry, inner, shape, n);
    shearAbout(scratch, cx, cy, stress);
    path.commands.push(...scratch.commands);
    return;
  }
  ringUpright(path, cx, cy, rx, ry, inner, shape, n);
}

function ringUpright(path, cx, cy, rx, ry, inner, shape, n) {
  if (shape === 'superellipse') {
    superellipse(path, cx, cy, rx, ry, n);
    superellipse(path, cx, cy, inner.rx, inner.ry, n, { counter: true });
    return;
  }
  ellipse(path, cx, cy, rx, ry);
  ellipseCounter(path, cx, cy, inner.rx, inner.ry);
}

/**
 * A half-ring spanning the top of an ellipse — the arch of `n m h`, and
 * flipped, the trough of `u`. Emitted clockwise as a single closed contour so
 * it unions with the stems it overlaps.
 *
 * The arch is the single most important primitive here. The previous generator
 * built it as a nearly flat bezier that bulged 20 units above a pair of
 * full-height square stems, which is why `n` and `m` rendered as `Π`.
 */
export function arch(path, cx, cy, rx, ry, weight, { flip = false, shape = 'ellipse', n = 4 } = {}) {
  const side = weight.stem;
  const flat = weight.hairline;
  const sy = flip ? -1 : 1;
  const K = KAPPA;

  const outer = (px, py) => [cx + px, cy + sy * py];
  const kx = rx * K;
  const ky = ry * K;
  const ikx = (rx - side) * K;
  const iky = (ry - flat) * K;

  if (shape === 'superellipse') {
    // Sample the top half of the outer superellipse, then the inner one back.
    const pts = [];
    const steps = 64;
    for (let i = 0; i <= steps; i += 1) {
      const t = Math.PI - (Math.PI * i) / steps; // pi -> 0, i.e. left to right
      const ct = Math.cos(t);
      const st = Math.sin(t);
      pts.push([
        cx + Math.sign(ct) * Math.abs(ct) ** (2 / n) * rx,
        cy + sy * Math.abs(st) ** (2 / n) * ry,
      ]);
    }
    for (let i = steps; i >= 0; i -= 1) {
      const t = Math.PI - (Math.PI * i) / steps;
      const ct = Math.cos(t);
      const st = Math.sin(t);
      pts.push([
        cx + Math.sign(ct) * Math.abs(ct) ** (2 / n) * (rx - side),
        cy + sy * Math.abs(st) ** (2 / n) * (ry - flat),
      ]);
    }
    const ordered = flip ? pts.slice().reverse() : pts;
    path.moveTo(ordered[0][0], ordered[0][1]);
    for (let i = 1; i < ordered.length; i += 1) path.lineTo(ordered[i][0], ordered[i][1]);
    path.close();
    return;
  }

  // Left spring point, over the top, down to the right spring point,
  // then back along the inside.
  const [lx, ly] = outer(-rx, 0);
  const [tx, ty] = outer(0, ry);
  const [rx2, ry2] = outer(rx, 0);

  if (!flip) {
    path.moveTo(lx, ly);
    path.bezierCurveTo(cx - rx, cy + ky, cx - kx, ty, tx, ty);
    path.bezierCurveTo(cx + kx, ty, cx + rx, cy + ky, rx2, ry2);
    path.lineTo(cx + rx - side, cy);
    path.bezierCurveTo(cx + rx - side, cy + iky, cx + ikx, cy + ry - flat, cx, cy + ry - flat);
    path.bezierCurveTo(cx - ikx, cy + ry - flat, cx - rx + side, cy + iky, cx - rx + side, cy);
    path.close();
  } else {
    path.moveTo(rx2, ry2);
    path.bezierCurveTo(cx + rx, cy - ky, cx + kx, ty, tx, ty);
    path.bezierCurveTo(cx - kx, ty, cx - rx, cy - ky, lx, ly);
    path.lineTo(cx - rx + side, cy);
    path.bezierCurveTo(cx - rx + side, cy - iky, cx - ikx, cy - ry + flat, cx, cy - ry + flat);
    path.bezierCurveTo(cx + ikx, cy - ry + flat, cx + rx - side, cy - iky, cx + rx - side, cy);
    path.close();
  }
}

/**
 * A point on an ellipse or superellipse at a given angle (degrees, measured
 * counter-clockwise from three o'clock).
 *
 * At the cardinal angles (0/90/180/270) the two families agree exactly — one
 * of `cos`/`sin` is 0 or ±1, and raising ±1 to any power leaves it ±1 — so
 * switching an arc's `shape` never moves its top, bottom, left or right
 * extreme. Only the curvature between those points changes, which is what
 * lets `arc()` grow a flatter, more rectangular bow without perturbing the
 * height and width checks every direction is held to.
 */
export function arcPoint(cx, cy, rx, ry, angleDeg, { shape = 'ellipse', n = 4 } = {}) {
  const t = (angleDeg * Math.PI) / 180;
  if (shape === 'superellipse') {
    const ct = Math.cos(t);
    const st = Math.sin(t);
    return [
      cx + Math.sign(ct) * Math.abs(ct) ** (2 / n) * rx,
      cy + Math.sign(st) * Math.abs(st) ** (2 / n) * ry,
    ];
  }
  return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry];
}

/**
 * An open ring with a wedge removed — the skeleton of `c e s G C S`.
 *
 * `from`/`to` are degrees measured counter-clockwise from three o'clock, and
 * name the span that is *drawn*. Aperture is therefore a first-class parameter:
 * a neo-grotesque `c` closes down to a narrow gap while a humanist `c` opens
 * wide, and that difference is a number here rather than a redrawn outline.
 *
 * `shape`/`n` let a direction's bowl construction (see `ring()`) reach open
 * curves too — a superellipse `c` or `s` reads as flat-sided and rectangular
 * instead of round, matching the closed bowls of the same direction instead
 * of falling back to a plain ellipse regardless of what the rest of the
 * letterset is doing.
 */
export function arc(path, cx, cy, rx, ry, weight, from, to, {
  steps = 72, stress = 0, shape = 'ellipse', n = 4,
} = {}) {
  const a0 = (from * Math.PI) / 180;
  const a1 = (to * Math.PI) / 180;
  const irx = rx - weight.stem;
  const iry = ry - weight.hairline;
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = a0 + ((a1 - a0) * i) / steps;
    pts.push(arcPoint(cx, cy, rx, ry, (t * 180) / Math.PI, { shape, n }));
  }
  for (let i = steps; i >= 0; i -= 1) {
    const t = a0 + ((a1 - a0) * i) / steps;
    pts.push(arcPoint(cx, cy, irx, iry, (t * 180) / Math.PI, { shape, n }));
  }
  // Sampling from a smaller angle to a larger one traces counter-clockwise, so
  // reverse to keep every outer contour in this module clockwise.
  const ordered = a1 > a0 ? pts.slice().reverse() : pts;
  const emit = [];
  for (const p of ordered) emit.push(p);
  if (stress !== 0) {
    const s = Math.tan((stress * Math.PI) / 180);
    for (const p of emit) p[0] += (p[1] - cy) * s;
  }
  path.moveTo(emit[0][0], emit[0][1]);
  for (let i = 1; i < emit.length; i += 1) path.lineTo(emit[i][0], emit[i][1]);
  path.close();
}

// ---------------------------------------------------------------------------
// Transforms
// ---------------------------------------------------------------------------

/** Shear a path in place about (ox, oy) by `deg`, positive leaning right. */
export function shearAbout(path, ox, oy, deg) {
  const s = Math.tan((deg * Math.PI) / 180);
  for (const cmd of path.commands) {
    for (const [cx, cy] of [['x', 'y'], ['x1', 'y1'], ['x2', 'y2']]) {
      if (cmd[cx] === undefined) continue;
      cmd[cx] += (cmd[cy] - oy) * s;
      void ox;
    }
  }
}

/** Translate a path in place. */
export function translate(path, dx, dy) {
  for (const cmd of path.commands) {
    if (cmd.x !== undefined) cmd.x += dx;
    if (cmd.y !== undefined) cmd.y += dy;
    if (cmd.x1 !== undefined) cmd.x1 += dx;
    if (cmd.y1 !== undefined) cmd.y1 += dy;
    if (cmd.x2 !== undefined) cmd.x2 += dx;
    if (cmd.y2 !== undefined) cmd.y2 += dy;
  }
}

// ---------------------------------------------------------------------------
// Direction correction
// ---------------------------------------------------------------------------

/** Split a command list into per-contour command lists. */
function splitContours(commands) {
  const out = [];
  let cur = [];
  for (const c of commands) {
    if (c.type === 'M' && cur.length) { out.push(cur); cur = []; }
    cur.push(c);
    if (c.type === 'Z') { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Flatten one contour to a polyline for area and containment tests. */
function flatten(contour, steps = 12) {
  const pts = [];
  let cx = 0;
  let cy = 0;
  for (const c of contour) {
    if (c.type === 'M' || c.type === 'L') { pts.push([c.x, c.y]); cx = c.x; cy = c.y; }
    else if (c.type === 'C') {
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        const u = 1 - t;
        pts.push([
          u * u * u * cx + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
          u * u * u * cy + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y,
        ]);
      }
      cx = c.x; cy = c.y;
    } else if (c.type === 'Q') {
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        const u = 1 - t;
        pts.push([
          u * u * cx + 2 * u * t * c.x1 + t * t * c.x,
          u * u * cy + 2 * u * t * c.y1 + t * t * c.y,
        ]);
      }
      cx = c.x; cy = c.y;
    }
  }
  return pts;
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

function bboxOf(pts) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

/** Fraction of `inner`'s sampled points that fall inside `outer`. */
function enclosedFraction(inner, outer) {
  const step = Math.max(1, Math.floor(inner.length / 24));
  let n = 0;
  let hit = 0;
  for (let i = 0; i < inner.length; i += step) {
    n += 1;
    if (pointInPolygon(inner[i], outer)) hit += 1;
  }
  return n ? hit / n : 0;
}

function pointInPolygon([px, py], pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Reverse a single contour's command list in place-equivalent form. */
function reverseContour(contour) {
  const body = contour.filter((c) => c.type !== 'Z');
  if (body.length < 2) return contour;
  const nodes = body.map((c) => (
    c.type === 'C'
      ? { p: [c.x, c.y], ctrl: [c.x1, c.y1, c.x2, c.y2] }
      : { p: [c.x, c.y], ctrl: null }
  ));
  const out = [{ type: 'M', x: nodes[nodes.length - 1].p[0], y: nodes[nodes.length - 1].p[1] }];
  for (let i = nodes.length - 1; i > 0; i -= 1) {
    const cur = nodes[i];
    const prev = nodes[i - 1];
    if (cur.ctrl) {
      out.push({
        type: 'C',
        x1: cur.ctrl[2], y1: cur.ctrl[3],
        x2: cur.ctrl[0], y2: cur.ctrl[1],
        x: prev.p[0], y: prev.p[1],
      });
    } else {
      out.push({ type: 'L', x: prev.p[0], y: prev.p[1] });
    }
  }
  out.push({ type: 'Z' });
  return out;
}

/**
 * Force every contour in a glyph to the convention this module documents:
 * outer contours clockwise (negative signed area here), counters
 * counter-clockwise, nesting depth deciding which is which.
 *
 * Without this, a hand-traced hook that happens to come out the wrong way round
 * silently cancels wherever it overlaps another piece — which is how `a` and
 * `t` came out with bites taken out of them, and how the *previous* generator
 * lost every bowl that touched a stem. A drawing function should not have to
 * get winding right by hand; the assembly pass settles it.
 */
export function correctDirections(path) {
  const contours = splitContours(path.commands);
  if (contours.length < 1) return path;
  const flat = contours.map((c) => flatten(c));
  const fixed = [];
  for (let i = 0; i < contours.length; i += 1) {
    if (flat[i].length < 3) { fixed.push(contours[i]); continue; }
    // Nesting depth: how many other contours contain this one's first point.
    let depth = 0;
    for (let j = 0; j < contours.length; j += 1) {
      if (i === j || flat[j].length < 3) continue;
      // Containment is decided by how much of the contour is enclosed, not by
      // one sample point. Two *overlapping* outer contours — the two arches of
      // `m`, where the second begins inside the first's right stem — share only
      // a sliver and must both stay outer; a counter, or the slash inside a
      // slashed zero, is enclosed almost entirely.
      if (enclosedFraction(flat[i], flat[j]) >= 0.8) depth += 1;
    }
    const wantOuter = depth % 2 === 0;
    const isOuter = signedArea(flat[i]) < 0;
    fixed.push(wantOuter === isOuter ? contours[i] : reverseContour(contours[i]));
  }
  path.commands = fixed.flat();
  return path;
}


/**
 * Ink bounds of a path, flattening curves so the box is the drawn extent rather
 * than the convex hull of the control points.
 *
 * The assembler uses this to place every glyph on its left sidebearing and to
 * derive the advance from the ink actually drawn. Without it a glyph that
 * reaches left of its own origin — `t` and `f` do, because their crossbars
 * project — silently overlaps the letter before it.
 */
export function pathBounds(path) {
  const cs = splitContours(path.commands).map((c) => flatten(c)).filter((c) => c.length);
  if (!cs.length) return null;
  const all = cs.flat();
  return bboxOf(all);
}


/** Mirror a path in place about the horizontal line y = axis. */
export function mirrorYAbout(path, axis) {
  for (const cmd of path.commands) {
    if (cmd.y !== undefined) cmd.y = 2 * axis - cmd.y;
    if (cmd.y1 !== undefined) cmd.y1 = 2 * axis - cmd.y1;
    if (cmd.y2 !== undefined) cmd.y2 = 2 * axis - cmd.y2;
  }
  return path;
}
