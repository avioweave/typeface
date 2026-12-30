/**
 * glyph-counters.mjs
 *
 * Contour-level counter analysis for built .ttf files.
 *
 * A counter (the enclosed white of `o`, `P`, `?`) is only white because its
 * contour is wound in the opposite direction to the contour that encloses it.
 * Draw the inner path in the same direction and the nonzero fill rule fills it:
 * the outline still looks right in every coordinate dump, and the glyph renders
 * as a solid blob. That is how `?` shipped in Kognabo-Mono (#275) — nothing
 * about the path data is malformed, so no structural check catches it.
 *
 * `hasEnclosedCounter()` answers the one question a rasterizer would: is there
 * a contour strictly inside another one, wound the other way?
 */

const BEZIER_STEPS = 16;

/** How far a sample is pulled toward its own contour's centre before the
 * inside test, as a fraction. Big enough to clear a shared edge, small enough
 * that a contour poking out of another still reads as outside. */
const SHRINK = 0.02;

/** Flatten a glyph's path commands into one polyline per contour. */
export function contoursOf(glyph) {
  const contours = [];
  let current = null;
  let px = 0, py = 0, startX = 0, startY = 0;

  const push = (x, y) => { current.push([x, y]); px = x; py = y; };

  for (const cmd of glyph.path.commands) {
    if (cmd.type === 'M') {
      if (current && current.length) contours.push(current);
      current = [];
      startX = cmd.x; startY = cmd.y;
      push(cmd.x, cmd.y);
    } else if (!current) {
      continue;
    } else if (cmd.type === 'L') {
      push(cmd.x, cmd.y);
    } else if (cmd.type === 'Q') {
      const x0 = px, y0 = py;
      for (let i = 1; i <= BEZIER_STEPS; i++) {
        const t = i / BEZIER_STEPS, m = 1 - t;
        push(m * m * x0 + 2 * m * t * cmd.x1 + t * t * cmd.x,
             m * m * y0 + 2 * m * t * cmd.y1 + t * t * cmd.y);
      }
    } else if (cmd.type === 'C') {
      const x0 = px, y0 = py;
      for (let i = 1; i <= BEZIER_STEPS; i++) {
        const t = i / BEZIER_STEPS, m = 1 - t;
        push(m ** 3 * x0 + 3 * m * m * t * cmd.x1 + 3 * m * t * t * cmd.x2 + t ** 3 * cmd.x,
             m ** 3 * y0 + 3 * m * m * t * cmd.y1 + 3 * m * t * t * cmd.y2 + t ** 3 * cmd.y);
      }
    } else if (cmd.type === 'Z') {
      push(startX, startY);
    }
  }
  if (current && current.length) contours.push(current);
  return contours;
}

/** Shoelace area. Sign is the winding direction; magnitude is the enclosed area. */
export function signedArea(contour) {
  let a = 0;
  for (let i = 0; i < contour.length - 1; i++) {
    a += contour[i][0] * contour[i + 1][1] - contour[i + 1][0] * contour[i][1];
  }
  return a / 2;
}

/** Even-odd point-in-polygon test against a flattened contour. */
function pointInContour([x, y], contour) {
  let inside = false;
  for (let i = 0, j = contour.length - 2; i < contour.length - 1; j = i++) {
    const [xi, yi] = contour[i];
    const [xj, yj] = contour[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Is `inner` enclosed by `outer`?
 *
 * Not "every point strictly inside": a cutout drawn against a stem shares the
 * stem's edge exactly, and an even-odd raycast through a point that lies *on*
 * the boundary answers either way depending on rounding. Kognabo-Italic's `Ð`
 * is that case — the same outline as Regular, sheared, where the shear moves
 * the shared edge just enough to flip the verdict. Requiring the bounding box
 * and the clear majority of the samples keeps boundary contact from reading as
 * "not enclosed", which would silently make a counter assertion vacuous.
 */
export function contourInside(inner, outer) {
  const [ix0, iy0, ix1, iy1] = boundsOf(inner);
  const [ox0, oy0, ox1, oy1] = boundsOf(outer);
  if (ix0 < ox0 || iy0 < oy0 || ix1 > ox1 || iy1 > oy1) return false;
  // Pulled a little toward the inner contour's own centre before testing, so a
  // point that lies exactly ON the outer edge is asked about a point that is
  // unambiguously inside the inner shape instead.
  let cx = 0, cy = 0;
  for (const [x, y] of inner) { cx += x; cy += y; }
  cx /= inner.length; cy /= inner.length;
  let hits = 0;
  for (const [x, y] of inner) {
    if (pointInContour([cx + (x - cx) * (1 - SHRINK), cy + (y - cy) * (1 - SHRINK)], outer)) hits++;
  }
  return hits === inner.length;
}

/** Axis-aligned bounds of a flattened contour, as [x0, y0, x1, y1]. */
function boundsOf(contour) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of contour) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

/**
 * The smallest contour that strictly encloses contour `i`, or -1.
 *
 * "Smallest" matters: a glyph like `B` has a stem, two bowls and two cutouts,
 * and every cutout is inside the stem's bounding run as well as its own bowl.
 * Nesting against the wrong parent is how a filled counter hides.
 */
function enclosingContour(contours, areas, i) {
  let best = -1;
  for (let o = 0; o < contours.length; o++) {
    if (o === i) continue;
    if (Math.abs(areas[o]) <= Math.abs(areas[i])) continue;
    if (!contourInside(contours[i], contours[o])) continue;
    if (best < 0 || Math.abs(areas[o]) < Math.abs(areas[best])) best = o;
  }
  return best;
}

/**
 * How many enclosed contours are wound the SAME way as the contour enclosing
 * them — i.e. how many counters the nonzero rule will fill in.
 *
 * This is the per-counter form of the question, and it is the one worth
 * asserting. `hasEnclosedCounter()` only answers "is there at least one white
 * counter", so a glyph with one good counter and one filled one — Kognabo-Mono's
 * `B` and `D` before #277 — passes it while rendering as a blob.
 *
 * A nonzero result is a *candidate*, not a finding — look at the glyph. This
 * comment used to name `@` as the example of a correct 1, on the reading that
 * its inner ring is meant to be ink. That was wrong. The 1 was the connecting
 * stem, wound with `rect()` inside a counter drawn with `ellipse()`, and it
 * rendered as a white slit that let the inner counter leak into the ring gap:
 * one enclosed white region at 24, 48, 96 and 300px where a `@` needs two
 * (#345). It scored 1 in `Kognabo-Mono` and 0 in the other four faces, measured
 * on `develop` `4bc293e`: the stem is only nested inside the ring at Mono's
 * proportions. An earlier draft of this comment said all five, which was a
 * count I had not re-run.
 */
export function filledCounters(glyph) {
  const contours = contoursOf(glyph);
  const areas = contours.map(signedArea);
  let filled = 0;
  for (let i = 0; i < contours.length; i++) {
    const outer = enclosingContour(contours, areas, i);
    if (outer >= 0 && Math.sign(areas[i]) === Math.sign(areas[outer])) filled++;
  }
  return filled;
}

/**
 * True when some contour lies entirely inside a larger one and is wound the
 * opposite way — i.e. the glyph has at least one counter that will render white.
 */
export function hasEnclosedCounter(glyph) {
  const contours = contoursOf(glyph);
  const areas = contours.map(signedArea);
  for (let outer = 0; outer < contours.length; outer++) {
    for (let inner = 0; inner < contours.length; inner++) {
      if (outer === inner) continue;
      if (Math.abs(areas[inner]) >= Math.abs(areas[outer])) continue;
      if (Math.sign(areas[inner]) === Math.sign(areas[outer])) continue;
      if (contourInside(contours[inner], contours[outer])) return true;
    }
  }
  return false;
}

/** Do segments p1->p2 and p3->p4 cross at a point interior to both? */
function segmentsCross([x1, y1], [x2, y2], [x3, y3], [x4, y4]) {
  const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
  if (d === 0) return false; // parallel or collinear: a shared edge, not a crossing
  const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
  const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
  return t > 0 && t < 1 && u > 0 && u < 1;
}

/** Do two flattened contours' boundaries cross anywhere? */
export function contoursCross(a, b) {
  const [ax0, ay0, ax1, ay1] = boundsOf(a);
  const [bx0, by0, bx1, by1] = boundsOf(b);
  if (ax1 < bx0 || bx1 < ax0 || ay1 < by0 || by1 < ay0) return false;
  for (let i = 0; i < a.length - 1; i++) {
    for (let j = 0; j < b.length - 1; j++) {
      if (segmentsCross(a[i], a[i + 1], b[j], b[j + 1])) return true;
    }
  }
  return false;
}

/**
 * Pairs of contours that cross each other while wound opposite ways.
 *
 * Distinct from `filledCounters`, which asks about *containment*: a counter is
 * meant to be wound against the contour enclosing it, and that is correct. This
 * asks about *crossing*, where a stem is laid across a bowl and the two are
 * meant to union. Wound against each other, the nonzero rule cancels the lens
 * where they overlap and the ink between them renders white — a slit at the
 * join, not a blob, which is why an ink-ratio or OCR control still passes it
 * (#368).
 *
 * Returns `[i, j]` contour index pairs, so a caller can report how many joins
 * in a glyph are cut rather than just that one is.
 */
export function cancellingOverlaps(glyph) {
  const contours = contoursOf(glyph);
  const areas = contours.map(signedArea);
  const found = [];
  for (let i = 0; i < contours.length; i++) {
    for (let j = i + 1; j < contours.length; j++) {
      if (Math.sign(areas[i]) === Math.sign(areas[j])) continue;
      if (areas[i] === 0 || areas[j] === 0) continue;
      if (!contoursCross(contours[i], contours[j])) continue;
      found.push([i, j]);
    }
  }
  return found;
}
