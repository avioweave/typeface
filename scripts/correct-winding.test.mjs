import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import opentype from 'opentype.js';

import { cancellingOverlaps, filledCounters, contoursOf, signedArea } from './glyph-counters.mjs';
import { correctWinding, reverseRun, correctFontWinding } from './correct-winding.mjs';

/** A path whose contours are the given point lists, each closed. */
function pathOf(contours) {
  const path = new opentype.Path();
  for (const points of contours) {
    path.moveTo(points[0][0], points[0][1]);
    for (const [x, y] of points.slice(1)) path.lineTo(x, y);
    path.close();
  }
  return path;
}

const glyphOf = (path) => new opentype.Glyph({ name: 'probe', unicode: 0x41, advanceWidth: 600, path });
const areasOf = (path) => contoursOf({ path }).map(signedArea);
const cw = (points) => [...points].reverse();

// Counter-clockwise in y-up font coordinates: positive signed area.
const OUTER = [[0, 0], [400, 0], [400, 400], [0, 400]];
const COUNTER = [[100, 100], [300, 100], [300, 300], [100, 300]];
// Crosses OUTER's left and right walls, so it is a stroke laid across it and
// not a counter, however completely its bounding box sits inside.
const CROSSING_BAR = [[-50, 150], [450, 150], [450, 250], [-50, 250]];

describe('reverseRun', () => {
  it('visits the same points in the opposite order', () => {
    const run = pathOf([OUTER]).commands;
    const back = reverseRun(run);
    assert.equal(back.length, run.length);
    assert.deepEqual(
      back.filter((c) => c.type !== 'Z').map((c) => [c.x, c.y]),
      [[0, 400], [400, 400], [400, 0], [0, 0]]
    );
  });

  it('swaps a cubic segment`s two control points', () => {
    const path = new opentype.Path();
    path.moveTo(0, 0);
    path.bezierCurveTo(10, 20, 30, 40, 50, 60);
    path.close();
    const [, curve] = reverseRun(path.commands);
    assert.deepEqual(
      { x1: curve.x1, y1: curve.y1, x2: curve.x2, y2: curve.y2, x: curve.x, y: curve.y },
      { x1: 30, y1: 40, x2: 10, y2: 20, x: 0, y: 0 }
    );
  });

  it('leaves the enclosed area unchanged and flips only its sign', () => {
    const [before] = areasOf(pathOf([OUTER]));
    const reversed = new opentype.Path();
    reversed.commands = reverseRun(pathOf([OUTER]).commands);
    const [after] = areasOf(reversed);
    assert.equal(after, -before);
  });
});

describe('correctWinding', () => {
  it('winds a lone outer contour clockwise', () => {
    // Two contours, because a glyph with one has nothing to disagree with.
    const path = pathOf([OUTER, [[600, 0], [700, 0], [700, 100], [600, 100]]]);
    assert.equal(correctWinding(path), 2);
    assert.deepEqual(areasOf(path).map(Math.sign), [-1, -1]);
  });

  it('keeps a counter wound against the contour enclosing it', () => {
    const path = pathOf([OUTER, cw(COUNTER)]);
    correctWinding(path);
    const [outer, counter] = areasOf(path);
    assert.equal(Math.sign(outer), -1);
    assert.equal(Math.sign(counter), 1);
    assert.equal(filledCounters(glyphOf(path)), 0);
  });

  it('fills nothing when the counter arrives wound the wrong way', () => {
    // #275's shape: the counter drawn in the enclosing contour's direction, so
    // the nonzero rule fills it and the glyph renders as a blob.
    const blob = pathOf([OUTER, COUNTER]);
    assert.equal(filledCounters(glyphOf(blob)), 1);
    correctWinding(blob);
    assert.equal(filledCounters(glyphOf(blob)), 0);
  });

  it('unions a stroke laid across a contour instead of cancelling it', () => {
    // #368's shape. CROSSING_BAR's bounding box is inside OUTER's, so a nesting
    // test that does not ask whether the two cross calls it a counter, winds it
    // the other way, and cuts the join.
    const path = pathOf([OUTER, cw(CROSSING_BAR)]);
    assert.equal(cancellingOverlaps(glyphOf(path)).length, 1);
    assert.equal(correctWinding(path), 1);
    assert.deepEqual(areasOf(path).map(Math.sign), [-1, -1]);
    assert.equal(cancellingOverlaps(glyphOf(path)).length, 0);
  });

  it('holds the counter and the crossing stroke apart in one glyph', () => {
    // The `Ø` shape: a ring plus a slash. The counter is wound against the
    // ring; the slash, which crosses both, is wound with it.
    const path = pathOf([OUTER, COUNTER, CROSSING_BAR]);
    correctWinding(path);
    const [outer, counter, slash] = areasOf(path).map(Math.sign);
    assert.deepEqual([outer, counter, slash], [-1, 1, -1]);
  });

  it('does not call a shallow crossing a counter', () => {
    // The `U` shape as the mechanical and condensed-ui directions build it: the
    // stroke pokes one unit past the enclosing wall, which the enclosure test's
    // 2% shrink pulls back inside. Bounding box contained, boundaries crossing.
    // Read as a counter it is wound against the wall it overlaps and the join
    // goes white.
    const notched = [[0, 0], [400, 0], [400, 400], [210, 400], [210, 398], [190, 398], [190, 400], [0, 400]];
    const stroke = [[100, 100], [300, 100], [300, 399], [100, 399]];
    const path = pathOf([notched, stroke]);
    correctWinding(path);
    assert.deepEqual(areasOf(path).map(Math.sign), [-1, -1]);
    assert.equal(cancellingOverlaps(glyphOf(path)).length, 0);
  });

  it('alternates through three levels of nesting', () => {
    // `%`'s zero over a counter, and every ring inside a ring: depth 2 is ink
    // again, so the sign has to follow the whole chain and not just the first
    // contour that encloses it.
    const island = [[150, 150], [250, 150], [250, 250], [150, 250]];
    const path = pathOf([OUTER, cw(COUNTER), island]);
    correctWinding(path);
    assert.deepEqual(areasOf(path).map(Math.sign), [-1, 1, -1]);
    assert.equal(filledCounters(glyphOf(path)), 0);
  });

  it('leaves a zero-area contour exactly as it found it', () => {
    // `Math.sign(0)` is 0, which matches neither wanted value, so a degenerate
    // contour would be reversed on every pass and the file would never settle.
    const collinear = [[500, 0], [600, 0], [700, 0]];
    const path = pathOf([OUTER, collinear]);
    const before = JSON.stringify(path.commands.slice(5));
    assert.equal(correctWinding(path), 1);
    assert.equal(JSON.stringify(path.commands.slice(5)), before);
  });

  it('is a fixed point: running it again reverses nothing', () => {
    const path = pathOf([OUTER, COUNTER, CROSSING_BAR]);
    correctWinding(path);
    assert.equal(correctWinding(path), 0);
  });

  it('leaves a single-contour glyph alone', () => {
    const path = pathOf([OUTER]);
    assert.equal(correctWinding(path), 0);
    assert.deepEqual(areasOf(path).map(Math.sign), [1]);
  });

  it('decides on the reference outline it is given, not the one it rewrites', () => {
    // The build passes the serialized-and-parsed copy: rounded quadratics,
    // which is what the `glyf` table holds and every check downstream reads.
    const path = pathOf([OUTER, cw(CROSSING_BAR)]);
    const reference = pathOf([OUTER, cw(COUNTER)]);
    correctWinding(path, reference);
    // Read as a counter, because that is what the reference says contour 1 is.
    assert.deepEqual(areasOf(path).map(Math.sign), [-1, 1]);
  });
});

describe('correctFontWinding', () => {
  it('reports how many contours it reversed across the face', () => {
    const font = new opentype.Font({
      familyName: 'Probe', styleName: 'Regular',
      unitsPerEm: 1000, ascender: 800, descender: -200,
      glyphs: [
        new opentype.Glyph({ name: '.notdef', unicode: 0, advanceWidth: 600, path: new opentype.Path() }),
        glyphOf(pathOf([OUTER, COUNTER])),
      ],
    });
    assert.equal(correctFontWinding(font), 1);
    assert.equal(correctFontWinding(font), 0);
  });
});
