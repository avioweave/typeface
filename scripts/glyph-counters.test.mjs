import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';

import { contoursOf, signedArea, hasEnclosedCounter, filledCounters } from './glyph-counters.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fontsDir = resolve(__dirname, '..', 'fonts');
const directionsDir = resolve(__dirname, '..', 'directions');

const FACES = ['Regular', 'Bold', 'Italic', 'BoldItalic', 'Mono'];

// Glyphs drawn as an outer curve plus a separate inner curve, where the counter
// only exists if the two are wound against each other. All of these shipped with
// both curves wound the same way and rendered as solid blobs (#275).
//
// `?` in the four superellipse faces is deliberately absent from this list: #274
// redrew it as a C-shaped bowl whose counter is an open gap, not an enclosed
// contour, so there is nothing here to wind. Only Kognabo-Mono still draws `?`
// from the older outer-plus-inner construction in generate-concepts.mjs.
// Glyphs that shipped with at least one counter wound the same way as the
// contour enclosing it, so the nonzero fill rule filled it in (#277). `Ð Þ ₧ ∆`
// were solid in all five faces; `B D P R` only in Kognabo-Mono, because the four
// superellipse faces build those from scripts/type/directions/08-superellipse.mjs
// while Mono still builds them from generate-concepts.mjs.
//
// Asserted with `filledCounters`, not `hasEnclosedCounter`: Mono's `B` and `D`
// have a second, correctly wound counter, so the per-glyph check called them
// fine while they rendered as blobs.
//
// `@` is here for a different reason: it was not missed, it was exempted.
// `filledCounters`' own doc comment named `@`'s score of 1 as the example of a
// correct candidate. The 1 was `drawAt`'s connecting stem, drawn with `rect()`
// inside a counter drawn with `ellipse()`, and the two conventions wind to zero
// under the nonzero rule — the stem rendered white and the inner counter leaked
// through it into the ring gap. One enclosed white region at 24/48/96/300px
// where a `@` needs two, in all five faces (#345).
const FILLED_COUNTER_REGRESSIONS = [
  ...FACES.flatMap((face) => ['Ð', 'Þ', '₧', '∆'].map((char) => ({ face, char }))),
  ...['B', 'D', 'P', 'R'].map((char) => ({ face: 'Mono', char })),
  ...FACES.map((face) => ({ face, char: '@' })),
];

const ENCLOSED_COUNTERS = [
  ...FACES.map((face) => ({ face, char: '¿' })),
  { face: 'Mono', char: '?' },
];

/** Append an axis-aligned rectangle to `path`, wound the way `winding` names. */
function square(path, x0, y0, x1, y1, winding) {
  const points =
    winding === 'ccw'
      ? [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
      : [[x0, y0], [x0, y1], [x1, y1], [x1, y0]];
  path.moveTo(points[0][0], points[0][1]);
  for (const [x, y] of points.slice(1)) path.lineTo(x, y);
  path.close();
  return path;
}

function loadFont(face) {
  const buf = readFileSync(resolve(fontsDir, `Kognabo-${face}.ttf`));
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

function loadDirection(name) {
  const buf = readFileSync(resolve(directionsDir, `Kognabo-${name}.ttf`));
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

const built = FACES.every((f) => existsSync(resolve(fontsDir, `Kognabo-${f}.ttf`)));
const skip = !built && 'run `npm run build:fonts` first';
const skipDirections =
  !existsSync(resolve(directionsDir, 'Kognabo-02-humanist.ttf')) && 'run `npm run build:fonts` first';

describe('glyph counters', () => {
  it('reads one polyline per contour', () => {
    const path = new opentype.Path();
    path.moveTo(0, 0); path.lineTo(100, 0); path.lineTo(100, 100); path.close();
    path.moveTo(20, 20); path.lineTo(40, 20); path.lineTo(40, 40); path.close();
    assert.equal(contoursOf({ path }).length, 2);
  });

  it('signs area by winding direction', () => {
    const cw = [[0, 0], [0, 100], [100, 100], [100, 0], [0, 0]];
    const ccw = [...cw].reverse();
    assert.ok(signedArea(cw) < 0);
    assert.ok(signedArea(ccw) > 0);
    assert.equal(Math.abs(signedArea(cw)), 10_000);
  });

  it('rejects an inner contour wound the same way as its outer', () => {
    const path = new opentype.Path();
    path.moveTo(0, 0); path.lineTo(0, 100); path.lineTo(100, 100); path.lineTo(100, 0); path.close();
    path.moveTo(20, 20); path.lineTo(20, 80); path.lineTo(80, 80); path.lineTo(80, 20); path.close();
    assert.equal(hasEnclosedCounter({ path }), false, 'same winding fills the counter');
  });

  it('accepts an inner contour wound against its outer', () => {
    const path = new opentype.Path();
    path.moveTo(0, 0); path.lineTo(0, 100); path.lineTo(100, 100); path.lineTo(100, 0); path.close();
    path.moveTo(20, 20); path.lineTo(80, 20); path.lineTo(80, 80); path.lineTo(20, 80); path.close();
    assert.equal(hasEnclosedCounter({ path }), true);
  });

  it('counts a counter wound with its outer as filled', () => {
    const path = new opentype.Path();
    path.moveTo(0, 0); path.lineTo(0, 100); path.lineTo(100, 100); path.lineTo(100, 0); path.close();
    path.moveTo(20, 20); path.lineTo(20, 80); path.lineTo(80, 80); path.lineTo(80, 20); path.close();
    assert.equal(filledCounters({ path }), 1);
  });

  it('nests a counter against the smallest contour that encloses it', () => {
    // Outer, a bowl cut out of it, and a shape inside the bowl wound with the
    // bowl. Nested against the outer instead of the bowl its winding looks
    // right and the filled counter is lost.
    const path = new opentype.Path();
    path.moveTo(0, 0); path.lineTo(0, 400); path.lineTo(200, 400); path.lineTo(200, 0); path.close();
    path.moveTo(20, 20); path.lineTo(180, 20); path.lineTo(180, 380); path.lineTo(20, 380); path.close();
    path.moveTo(40, 40); path.lineTo(160, 40); path.lineTo(160, 360); path.lineTo(40, 360); path.close();
    assert.equal(filledCounters({ path }), 1);
    assert.equal(hasEnclosedCounter({ path }), true, 'the per-glyph check still sees the good counter');
  });

  it('flattens a curve all the way to its end point', () => {
    // The last step of the flattening loop is the one that lands on the command's
    // own end point. Stop a step early and every curved contour is closed by a
    // straight run back from t=15/16, which moves both the area and the edges the
    // crossing test walks.
    const path = new opentype.Path();
    path.moveTo(0, 0);
    path.quadraticCurveTo(50, 100, 100, 0);
    path.close();
    const [contour] = contoursOf({ path });
    assert.deepEqual(contour.at(-2), [100, 0], 'the curve never reached its end point');
    assert.deepEqual(contour.at(-1), [0, 0], 'and the close returns to the start');
  });

  it('treats a counter flush with two of the outer edges as enclosed', () => {
    // A counter that shares its bowl's edge exactly is the documented case
    // (Kognabo-Italic's `Ð`). A containment test that rejects on equal bounds
    // reads it as escaping and the counter assertion goes vacuous.
    const path = new opentype.Path();
    square(path, 0, 0, 1000, 1000, 'cw');
    square(path, 0, 0, 500, 500, 'ccw');
    assert.equal(hasEnclosedCounter({ path }), true, 'shares the left and bottom edges');

    const other = new opentype.Path();
    square(other, 0, 0, 1000, 1000, 'cw');
    square(other, 500, 500, 1000, 1000, 'ccw');
    assert.equal(hasEnclosedCounter({ path: other }), true, 'shares the right and top edges');
  });

  for (const [side, box] of [
    ['left', [-0.5, 200, 800, 800]],
    ['right', [200, 200, 1000.5, 800]],
    ['bottom', [200, -0.5, 800, 800]],
  ]) {
    it(`rejects a contour that escapes the outer on the ${side}`, () => {
      // Each escape is one side only. The samples are pulled 2% toward their own
      // centre before the ray cast, which is enough to drag a small overhang back
      // inside the outer - so the bounds are the only thing that still sees it,
      // and each of the four comparisons has to be able to reject on its own.
      const path = new opentype.Path();
      square(path, 0, 0, 1000, 1000, 'cw');
      square(path, ...box, 'ccw');
      assert.equal(hasEnclosedCounter({ path }), false, `escapes on the ${side}`);
    });
  }

  it('does not nest a contour inside a copy of itself', () => {
    // Two identical contours enclose each other by every sample, and neither is
    // the larger. Nesting on a tie makes a duplicated outline read as a filled
    // counter in both directions.
    const path = new opentype.Path();
    square(path, 0, 0, 100, 100, 'cw');
    square(path, 0, 0, 100, 100, 'cw');
    assert.equal(filledCounters({ path }), 0);
  });

  it('nests against the smallest enclosing contour whatever order they are drawn in', () => {
    // Same three contours as the test above, with the bowl registered before the
    // outer it sits in. The first enclosing contour found is now the wrong one,
    // so a search that keeps its first hit - or that compares signed areas
    // instead of magnitudes - scores the filled counter against the outer and
    // reports the glyph clean.
    const path = new opentype.Path();
    square(path, 20, 20, 180, 380, 'ccw');
    square(path, 0, 0, 200, 400, 'cw');
    square(path, 40, 40, 160, 360, 'ccw');
    assert.equal(filledCounters({ path }), 1);
  });

  it('does not read a contour drawn twice, wound both ways, as a counter', () => {
    // Each copy encloses the other by every sample and neither is the smaller,
    // so the only thing separating "a counter" from "the same outline twice" is
    // that the magnitudes are equal. A strict comparison here calls a duplicated
    // outline an open counter and the `?`/`¿` assertions go vacuous.
    const path = new opentype.Path();
    square(path, 0, 0, 100, 100, 'cw');
    square(path, 0, 0, 100, 100, 'ccw');
    assert.equal(hasEnclosedCounter({ path }), false);
  });

  it('keeps the first of two enclosing contours of equal area', () => {
    // Two outers of the same magnitude and opposite winding both enclose the
    // counter. Switching to the second on a tie scores the counter against the
    // contour that is not drawn around it, and the filled counter disappears.
    const path = new opentype.Path();
    square(path, 0, 0, 200, 400, 'cw');
    square(path, 0, 0, 400, 200, 'ccw');
    square(path, 90, 90, 110, 110, 'cw');
    assert.equal(filledCounters({ path }), 1);
  });

  // The three mutants below all leave `cancellingOverlaps` - and so the #368
  // winding baseline - byte-identical across all 20 built faces, which is why
  // the gate's own tests cannot see them. They move `filledCounters` and
  // `hasEnclosedCounter` on shipped glyphs instead, so the glyphs are the
  // fixture. Named rather than synthesised: a hand-drawn polygon that lands a
  // ray exactly on a vertex is guesswork, and these are the cases the family
  // actually contains.
  it('counts every edge of a closed contour exactly once', {  skip }, () => {
    // `pointInContour` walks `i` to the last *distinct* point: the flattened
    // contour repeats its first point to close, so running one index further
    // re-counts the closing edge and flips the verdict back. `¶` in Kognabo-Bold
    // is the glyph where that double count loses the counter altogether.
    //
    // Asserted with `hasEnclosedCounter`, not `filledCounters`. Before #368 the
    // bowl of `¶` was wound with its outer, so the double count moved the filled
    // count 1 -> 0 and `filledCounters(glyph) === 1` held this line. #368 winds
    // it against its outer, which is the fix, so the filled count is 0 on both
    // sides of the mutant and that assertion stopped holding anything. The
    // enclosure still moves: true -> false.
    const glyph = loadFont('Bold').charToGlyph('¶');
    assert.equal(hasEnclosedCounter(glyph), true, '¶ in Kognabo-Bold has an enclosed counter');
  });

  it('does not read ½ in Kognabo-BoldItalic as having a filled counter', { skip }, () => {
    // Same re-counted edge, the other way round: the extra crossing invents a
    // counter in a glyph that has none. Also moved off `hasEnclosedCounter`,
    // which reads false on both sides here — the invented counter scores as
    // filled, 0 -> 1, not as an enclosure.
    const glyph = loadFont('BoldItalic').charToGlyph('½');
    assert.equal(filledCounters(glyph), 0, '½ in Kognabo-BoldItalic has no filled counter');
  });

  it('keeps the ray cast half-open at a vertex', { skip: skipDirections }, () => {
    // `(yi > y) !== (yj > y)` is strict on both sides on purpose: it counts a
    // vertex lying exactly on the ray once, not twice and not zero times. Make
    // either side inclusive and `%` in Kognabo-02-humanist loses the counter it
    // renders with.
    const glyph = loadDirection('02-humanist').charToGlyph('%');
    assert.equal(hasEnclosedCounter(glyph), true, '% in the humanist direction renders an open counter');
  });

  for (const { face, char } of FILLED_COUNTER_REGRESSIONS) {
    it(`Kognabo-${face} cuts every counter in ${char}`, { skip }, () => {
      const glyph = loadFont(face).charToGlyph(char);
      assert.equal(
        filledCounters(glyph),
        0,
        `${char} in Kognabo-${face} has a counter wound with its outer — it renders filled`,
      );
    });
  }

  for (const { face, char } of ENCLOSED_COUNTERS) {
    it(`Kognabo-${face} renders ${char} with an open counter`, { skip }, () => {
      const glyph = loadFont(face).charToGlyph(char);
      assert.ok(
        hasEnclosedCounter(glyph),
        `${char} in Kognabo-${face} has no counter wound against its outer contour — it renders as a solid blob`,
      );
    });
  }
});
