/**
 * correct-winding.mjs
 *
 * Wind every contour of a glyph the way the nonzero fill rule needs it:
 * outer contours clockwise, the contours nested inside them counter-clockwise,
 * alternating with depth.
 *
 * The drawing scripts have never had one convention. `rect()` — and `stem()`
 * and `bar()`, which are `rect()` — runs bottom-left, bottom-right, top-right,
 * top-left: counter-clockwise, positive area. `ellipse()` runs top, right,
 * bottom, left and says `// outer (clockwise)`. The hand-drawn strokes
 * (`drawEuro`, `drawCent`, `drawMicro`, `drawPilcrow`, `drawECU`,
 * `drawColonSign`) go counter-clockwise like `rect()`.
 *
 * Where the two conventions meet and the contours cross — a stem laid over a
 * bowl, a bar over a `C` — the nonzero rule cancels the lens and the join
 * renders white. That is #368: 56 glyphs in Kognabo-Mono and 249 across the
 * twenty built faces, none of them visible to a check on the path data, all of
 * them visible in a proof sheet.
 *
 * Flipping `rect()` alone does not fix it — measured, it takes 249 to 198 and
 * *adds* `Euro`, `cent`, `colonmonetary`, `mu`, `uni20A0` and `paragraph`,
 * because those glyphs' other contour is one of the hand-drawn ones. Any fix
 * that names primitives has to name all of them and stay named forever. This
 * one asks the geometry instead, so a new draw function cannot reintroduce the
 * class no matter which way its author happens to wind it.
 *
 * Nesting is decided by `enclosingContour` in `glyph-counters.mjs`, which
 * requires the inner contour to lie *entirely* within the outer one. A stem
 * that crosses a bowl is not enclosed by it, so it stays an outer contour and
 * unions; the counter of an `o`, which is enclosed, stays a counter.
 *
 * Reversing a contour changes no point on it, only the order they are visited,
 * so the outline is the same curve and the advance widths, metrics and glyph
 * order are untouched.
 */

import opentype from 'opentype.js';

import { contoursOf, signedArea, contourInside, contoursCross } from './glyph-counters.mjs';
import { toArrayBufferDeterministic } from './deterministic-head.mjs';

/** Split a command list into one array per contour, at each `M`. */
function commandRuns(commands) {
  const runs = [];
  let current = null;
  for (const cmd of commands) {
    if (cmd.type === 'M') {
      if (current && current.length) runs.push(current);
      current = [cmd];
    } else if (current) {
      current.push(cmd);
    }
  }
  if (current && current.length) runs.push(current);
  return runs;
}

/** A command with every coordinate rounded the way `glyf` will store it. */
function roundCommand(cmd) {
  const out = { type: cmd.type };
  for (const key of ['x', 'y', 'x1', 'y1', 'x2', 'y2']) {
    if (cmd[key] !== undefined) out[key] = Math.round(cmd[key]);
  }
  return out;
}

/**
 * The same contour, visited the other way.
 *
 * A cubic's two control points swap with each other as well as reversing, and
 * every segment's endpoint becomes the point the previous segment started at.
 */
export function reverseRun(run) {
  const closed = run[run.length - 1].type === 'Z';
  const segments = run.filter((cmd) => cmd.type !== 'M' && cmd.type !== 'Z');
  if (!segments.length) return run;

  const points = [{ x: run[0].x, y: run[0].y }];
  for (const segment of segments) points.push({ x: segment.x, y: segment.y });

  const last = points[points.length - 1];
  const out = [{ type: 'M', x: last.x, y: last.y }];
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const segment = segments[i];
    const from = points[i];
    if (segment.type === 'L') {
      out.push({ type: 'L', x: from.x, y: from.y });
    } else if (segment.type === 'Q') {
      out.push({ type: 'Q', x1: segment.x1, y1: segment.y1, x: from.x, y: from.y });
    } else if (segment.type === 'C') {
      out.push({
        type: 'C',
        x1: segment.x2, y1: segment.y2,
        x2: segment.x1, y2: segment.y1,
        x: from.x, y: from.y,
      });
    }
  }
  if (closed) out.push({ type: 'Z' });
  return out;
}

/**
 * The smallest contour that encloses contour `i` without crossing it, or -1.
 *
 * `glyph-counters.mjs` has `enclosingContour`, and it is not this: it does not
 * ask whether the two cross. Its `contourInside` pulls its samples 2% toward
 * the inner contour's centre so a shared edge does not read as "outside", so a
 * contour that crosses its neighbour and stays within its bounds reads as
 * enclosed. For a *check* that is the safe direction to err in. For a pass that
 * rewrites winding it is the wrong one — it turns a crossing stem into a
 * counter and cancels the join this exists to fix. Measured: without the
 * crossing test, `U` gains a cancel in Kognabo-Italic, Kognabo-BoldItalic and
 * four directions, and `paragraph` in both italics.
 */
function enclosingContour(contours, areas, i) {
  let best = -1;
  for (let o = 0; o < contours.length; o += 1) {
    if (o === i) continue;
    if (Math.abs(areas[o]) <= Math.abs(areas[i])) continue;
    if (!contourInside(contours[i], contours[o])) continue;
    if (contoursCross(contours[i], contours[o])) continue;
    if (best < 0 || Math.abs(areas[o]) < Math.abs(areas[best])) best = o;
  }
  return best;
}

/** How many contours enclose contour `i`, following the smallest each time. */
function depthOf(contours, areas, i) {
  let depth = 0;
  let at = i;
  const seen = new Set([i]);
  for (;;) {
    const outer = enclosingContour(contours, areas, at);
    if (outer < 0 || seen.has(outer)) return depth;
    seen.add(outer);
    depth += 1;
    at = outer;
  }
}

/**
 * Rewrite `path.commands` so contour winding alternates with nesting depth.
 *
 * Returns the number of contours reversed, so a build can report the count
 * rather than claim the pass ran.
 */
export function correctWinding(path, reference = path) {
  const runs = commandRuns(path.commands);
  if (runs.length < 2) return 0;

  // Decided on the outline that will ship, not the one in memory. opentype.js
  // writes rounded quadratics; the draw functions produce full-precision
  // cubics, and the two disagree about whether a tangent pair intersects.
  // `U` in the mechanical and condensed-ui directions and `paragraph` in both
  // italics are exactly that disagreement — tangent as drawn, crossing once
  // built, so deciding on the drawing made them counters and cut them.
  let source = commandRuns(reference.commands);
  if (source.length !== runs.length) source = runs.map((run) => run.map(roundCommand));
  const contours = source.map((run) => contoursOf({ path: { commands: run } })[0]);
  if (contours.some((contour) => !contour)) return 0;
  const areas = contours.map(signedArea);

  let reversed = 0;
  const out = [];
  for (let i = 0; i < runs.length; i += 1) {
    // Outer is clockwise, which is negative area in y-up font coordinates.
    const wanted = depthOf(contours, areas, i) % 2 === 0 ? -1 : 1;
    if (areas[i] !== 0 && Math.sign(areas[i]) !== wanted) {
      out.push(...reverseRun(runs[i]));
      reversed += 1;
    } else {
      out.push(...runs[i]);
    }
  }
  path.commands = out;
  return reversed;
}

/**
 * Apply `correctWinding` to every glyph in an opentype.js font.
 *
 * The font is serialized and parsed back first, and the winding decided on
 * *that* copy: it is the rounded, quadratic outline the `glyf` table holds and
 * the one every check and rasterizer downstream reads. A glyph whose contour
 * count does not survive the round trip falls back to its own path.
 */
export function correctFontWinding(font) {
  let built = null;
  try {
    built = opentype.parse(toArrayBufferDeterministic(font));
  } catch {
    built = null;
  }
  let reversed = 0;
  for (let i = 0; i < font.glyphs.length; i += 1) {
    const glyph = font.glyphs.get(i);
    if (!glyph || !glyph.path || !glyph.path.commands) continue;
    const reference = built && i < built.glyphs.length ? built.glyphs.get(i).path : glyph.path;
    reversed += correctWinding(glyph.path, reference);
  }
  return reversed;
}
