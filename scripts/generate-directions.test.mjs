/**
 * Conformance tests for the type directions.
 *
 * These exist because the first family shipped six styles that nobody had
 * rendered, carrying three defects that are all mechanically detectable:
 *
 *   1. lowercase letters that should share a height did not — 121 units of
 *      scatter on a 500-unit x-height, with `n` and `m` 12–14% too tall and
 *      `e` 10% too short;
 *   2. contours drawn in mixed directions, so bowls cancelled against the
 *      stems they touched and rendered detached;
 *   3. glyphs whose ink ran past their advance width, so letters collided.
 *
 * Every one of those is checked here, for every direction, so none of them can
 * come back quietly.
 */

import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { loadDirections } from './generate-directions.mjs';
import { CONCEPT_DIRECTIONS, isConcept, variantOf } from './type/concepts.mjs';
import { buildFont } from './type/skeleton.mjs';
import { pen } from './type/skeleton.mjs';
import { alignmentOf, edgesOf, ROUND, POINTED, ALIGN_TOLERANCE } from './type/metrics.mjs';

const dirRoot = resolve(import.meta.dirname, 'type/directions');
const directionFiles = readdirSync(dirRoot).filter((f) => f.endsWith('.mjs')).sort();

const specs = await loadDirections();

/** Flatten a glyph's contours to polylines in font units. */
function contoursOf(glyph) {
  const out = [];
  let cur = [];
  let cx = 0;
  let cy = 0;
  const push = (x, y) => { cur.push([x, y]); cx = x; cy = y; };
  for (const c of glyph.path.commands) {
    if (c.type === 'M') { if (cur.length > 2) out.push(cur); cur = []; push(c.x, c.y); }
    else if (c.type === 'L') push(c.x, c.y);
    else if (c.type === 'C') {
      const [sx, sy] = [cx, cy];
      for (let i = 1; i <= 16; i += 1) {
        const t = i / 16;
        const u = 1 - t;
        push(
          u * u * u * sx + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
          u * u * u * sy + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y,
        );
      }
    } else if (c.type === 'Z') { if (cur.length > 2) out.push(cur); cur = []; }
  }
  if (cur.length > 2) out.push(cur);
  return out;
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

function bounds(pts) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}

/**
 * Even-odd scanline fill of a glyph's contours onto a shared `N x N` grid, as
 * a bitset. The grid is the same box for every glyph in a direction, so two
 * glyphs that differ only in position or size do not cancel that difference
 * out by being normalised apart.
 */
const RASTER_N = 160;

/**
 * The grid, in font units, fixed rather than fitted to the glyphs present.
 *
 * Fitting the box to the union of the mapped glyphs' bounds couples every
 * measured overlap to the inventory: adding a glyph that reaches further than
 * the current widest moves the grid under all the other pairs. Measured on
 * `#307`'s 16 new symbols, a union box moved the four waived `I`/`l` pairs by
 * up to 0.8 points — more than `WAIVER_SLACK` — so an unrelated PR that maps a
 * codepoint could redden this check without touching a letterform. A box in
 * `UPM` units cannot move. It is wide enough that no glyph in any direction is
 * clipped: the widest ink reaches x=880 of 1200, the tallest y=763 of 850, and
 * the lowest y=-220 of -300.
 */
const BOX = { x0: -100, y0: -300, x1: 1200, y1: 850 };

function raster(contours, box) {
  const bits = new Uint32Array((RASTER_N * RASTER_N) / 32);
  const sx = (box.x1 - box.x0) / RASTER_N;
  const sy = (box.y1 - box.y0) / RASTER_N;
  const segs = [];
  for (const c of contours) {
    for (let i = 0; i < c.length; i += 1) {
      const a = c[i];
      const b = c[(i + 1) % c.length];
      if (a[1] !== b[1]) segs.push([a[0], a[1], b[0], b[1]]);
    }
  }
  for (let r = 0; r < RASTER_N; r += 1) {
    const y = box.y0 + (r + 0.5) * sy;
    const xs = [];
    for (const [ax, ay, bx, by] of segs) {
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
    xs.sort((m, n) => m - n);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil((xs[k] - box.x0) / sx - 0.5));
      const to = Math.min(RASTER_N - 1, Math.floor((xs[k + 1] - box.x0) / sx - 0.5));
      for (let c = from; c <= to; c += 1) {
        const i = r * RASTER_N + c;
        bits[i >>> 5] |= 1 << (i & 31);
      }
    }
  }
  return bits;
}

function popcount(v) {
  let x = v - ((v >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Ink shared between two rasters over ink in either: 1 means the same shape. */
function overlap(a, b) {
  let inter = 0;
  let union = 0;
  for (let w = 0; w < a.length; w += 1) {
    inter += popcount(a[w] & b[w]);
    union += popcount(a[w] | b[w]);
  }
  return union === 0 ? 0 : inter / union;
}

function glyphMap(font) {
  const map = new Map();
  for (let i = 0; i < font.glyphs.length; i += 1) {
    const g = font.glyphs.get(i);
    if (g.unicode) map.set(String.fromCodePoint(g.unicode), g);
  }
  return map;
}

/**
 * Overlap at which two glyphs are the same picture. Chosen from the measured
 * spread rather than picked round: at `RASTER_N = 160` on `BOX` the highest
 * overlap in the family that is *not* `I`/`l` is `q`/`g` at 93.1% in
 * 07-condensed-ui, and every `I`/`l` pair sits at 94.2% or above. The margin
 * between those two is 0.9 points, which is thin — a redraw that moves `q` or `g` can reach this
 * ceiling without either glyph being wrong. When that happens, measure the
 * pair and widen the threshold deliberately; do not raise it to make a run go
 * green.
 */
const COLLISION = 0.94;

/**
 * Pairs already this close on `develop`, recorded so the check can ship
 * without a redraw and still ratchet: a waived pair may not get closer than
 * the value it was measured at. Every entry names the issue that owes a fix.
 * Measured 2026-09-04 at develop 9095e07, on `BOX`. Because the grid is fixed,
 * these values do not move when a PR maps new codepoints: the same four pairs
 * measure identically with #307's 16 symbols added to the font.
 */
const WAIVER_SLACK = 0.005;
const WAIVED_PAIRS = {
  // #286: `l` is drawn as a plain bar, so it is `I` at a different height.
  // The new `|` mapping makes the same unresolved design ambiguity explicit.
  '01-neo-grotesque': { Il: 0.980, 'l|': 0.944 },
  '02-humanist': { Il: 0.942 },
  '05-high-contrast': { Il: 0.961 },
  '07-condensed-ui': { Il: 0.990 },
};

const built = specs.map((spec) => ({ spec, font: buildFont(spec), p: pen(spec) }));

for (const { spec, font, p } of built) {
  const glyphs = glyphMap(font);

  test(`${spec.id}: lowercase sits on one x-height line`, () => {
    // The defect this replaces: e=451 c=464 s=479 o=495 x=500 r=523 n=560 m=572
    // against a declared x-height of 500.
    for (const ch of 'acemnorsuvwxz') {
      const g = glyphs.get(ch);
      assert.ok(g, `${ch} missing`);
      const b = bounds(contoursOf(g).flat());
      const want = p.m.xTop(edgesOf(ch).top);
      assert.ok(
        Math.abs(b.y1 - want) <= ALIGN_TOLERANCE,
        `${ch} tops at ${b.y1.toFixed(0)}, expected ${want} (±${ALIGN_TOLERANCE})`,
      );
    }
  });

  test(`${spec.id}: round letters overshoot, flat letters do not`, () => {
    const flatTop = bounds(contoursOf(glyphs.get('x')).flat()).y1;
    for (const ch of 'oce') {
      const b = bounds(contoursOf(glyphs.get(ch)).flat());
      assert.ok(
        b.y1 > flatTop,
        `${ch} tops at ${b.y1.toFixed(0)} but flat x tops at ${flatTop.toFixed(0)}; `
        + 'a round letter that stops on the line reads short',
      );
      assert.ok(
        b.y0 < 0,
        `${ch} bottoms at ${b.y0.toFixed(0)}; a round letter must dip below the baseline`,
      );
    }
  });

  test(`${spec.id}: baselines are flat where they should be`, () => {
    for (const ch of 'inmuvwxz') {
      const b = bounds(contoursOf(glyphs.get(ch)).flat());
      const want = p.m.baseBottom(edgesOf(ch).bottom);
      assert.ok(
        Math.abs(b.y0 - want) <= ALIGN_TOLERANCE,
        `${ch} bottoms at ${b.y0.toFixed(0)}, expected ${want}`,
      );
    }
  });

  test(`${spec.id}: contour directions are consistent`, () => {
    // Outer contours negative, counters positive. A contour that disagrees
    // cancels wherever it overlaps another piece, which is how the previous
    // generator lost every bowl that touched a stem.
    for (const [ch, g] of glyphs) {
      const cs = contoursOf(g);
      if (cs.length < 2) continue;
      const outers = cs.filter((c) => signedArea(c) < 0);
      for (const c of cs) {
        if (signedArea(c) <= 0) continue;
        const cb = bounds(c);
        const nested = outers.some((o) => {
          const ob = bounds(o);
          return cb.x0 >= ob.x0 - 1 && cb.x1 <= ob.x1 + 1
            && cb.y0 >= ob.y0 - 1 && cb.y1 <= ob.y1 + 1;
        });
        assert.ok(nested, `${ch}: a counter-clockwise contour is not inside any outer contour`);
      }
    }
  });

  test(`${spec.id}: ink stays inside the advance width`, () => {
    // `t` and `f` project left of their origin; if the advance is taken from a
    // nominal width rather than the ink, they overlap the letter before them.
    for (const [ch, g] of glyphs) {
      const cs = contoursOf(g);
      if (!cs.length) continue;
      const b = bounds(cs.flat());
      assert.ok(b.x0 >= -1, `${ch}: ink starts at x=${b.x0.toFixed(0)}, left of the origin`);
      assert.ok(
        b.x1 <= g.advanceWidth + 1,
        `${ch}: ink ends at x=${b.x1.toFixed(0)}, past its ${g.advanceWidth} advance`,
      );
    }
  });

  test(`${spec.id}: every glyph has ink`, () => {
    for (const [ch, g] of glyphs) {
      if (ch === ' ') continue;
      assert.ok(contoursOf(g).length > 0, `${ch} drew nothing`);
    }
  });

  // Symbols are drawn with `stem(path, xCenter, y0, y1, w)` and
  // `bar(path, x0, x1, yCenter, t)`. Passing a height where an x is expected
  // is silent everywhere else in this file: the advance is derived from the
  // same wrong width, so ink still fits inside it, and a horizontal slab is
  // still ink. Orientation is the axis that slip moves things along, so it is
  // the axis checked here. Unmapped codepoints are skipped rather than
  // required, so a direction is only held to the symbols it actually draws.
  const symbolBounds = (ch) => {
    const g = glyphs.get(ch);
    if (!g) return null;
    const cs = contoursOf(g);
    if (!cs.length) return null;
    return { g, ...bounds(cs.flat()), contours: cs };
  };

  test(`${spec.id}: upright symbols are taller than wide`, () => {
    for (const ch of '|[]{}#') {
      const b = symbolBounds(ch);
      if (!b) continue;
      const w = b.x1 - b.x0;
      const h = b.y1 - b.y0;
      assert.ok(h > w, `${ch} is ${w.toFixed(0)} wide by ${h.toFixed(0)} tall; it should stand up`);
    }
  });

  test(`${spec.id}: flat symbols are wider than tall`, () => {
    for (const ch of '-=_~') {
      const b = symbolBounds(ch);
      if (!b) continue;
      const w = b.x1 - b.x0;
      const h = b.y1 - b.y0;
      assert.ok(w > h, `${ch} is ${w.toFixed(0)} wide by ${h.toFixed(0)} tall; it should lie down`);
    }
  });

  test(`${spec.id}: mirrored symbols carry equal advances`, () => {
    // `/` and `\` are the one pair a slant separates. The advance comes from the
    // ink, and `shearAbout` pushes the top of a glyph right: it widens the stroke
    // that already leans right and narrows the one that leans left. Measured on
    // this change, 04-mechanical-italic is 563 against 287. The other four pairs
    // span the same y-range on both sides, so the shear moves them together.
    const pairs = ['()', '[]', '{}', '<>', ...(spec.slant ? [] : ['/\\'])];
    for (const [a, b] of pairs) {
      const ga = glyphs.get(a);
      const gb = glyphs.get(b);
      if (!ga || !gb) continue;
      assert.equal(
        ga.advanceWidth, gb.advanceWidth,
        `${a} advances ${ga.advanceWidth} and ${b} advances ${gb.advanceWidth}; a mirrored pair `
        + 'that disagrees was not built by mirroring',
      );
    }
  });

  test(`${spec.id}: stacked-rule symbols have two separated rules`, () => {
    // Two bars written to the same yCenter overlap into one. They remain two
    // contours, so counting contours does not see it — the y-bands have to be
    // clustered and counted.
    for (const ch of '=#') {
      const b = symbolBounds(ch);
      if (!b) continue;
      const rules = b.contours
        .map((c) => bounds(c))
        .filter((r) => r.x1 - r.x0 > 2 * (r.y1 - r.y0))
        .map((r) => ({ cy: (r.y0 + r.y1) / 2, t: r.y1 - r.y0 }))
        .sort((r, s) => r.cy - s.cy);
      const bands = rules.filter((r, i) => i === 0 || r.cy - rules[i - 1].cy > r.t);
      assert.ok(
        bands.length >= 2,
        `${ch} has ${bands.length} horizontal rule(s) at y=${bands.map((r) => r.cy.toFixed(0)).join(', ')}; `
        + 'it is drawn with two',
      );
    }
  });

  test(`${spec.id}: the underscore sits below the baseline`, () => {
    const b = symbolBounds('_');
    if (!b) return;
    assert.ok(b.y1 <= 0, `_ tops at ${b.y1.toFixed(0)}; it belongs under the baseline, not on the line`);
  });

  test(`${spec.id}: no symbol is wider than the widest capital`, () => {
    const caps = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
      .map((ch) => glyphs.get(ch))
      .filter(Boolean)
      .map((g) => g.advanceWidth);
    if (!caps.length) return;
    const widest = Math.max(...caps);
    for (const ch of '#$%&*+<=>@[\\]^_`{|}~') {
      const g = glyphs.get(ch);
      if (!g) continue;
      assert.ok(
        g.advanceWidth <= widest,
        `${ch} advances ${g.advanceWidth}, past the widest capital at ${widest}`,
      );
    }
  });

  test(`${spec.id}: no two glyphs draw the same shape`, () => {
    // #311. The orientation checks above hold the axis a swapped `bar`/`stem`
    // argument moves things along. They say nothing about a glyph that is
    // built correctly and is nonetheless the same picture as another glyph —
    // which is what #286 is, and what OCR resilience is here to prevent.
    //
    // Rendered on a shared grid rather than each glyph normalised into its own
    // box, so a size or position difference counts as a difference.
    const items = [];
    for (const [ch, g] of glyphs) {
      const code = ch.codePointAt(0);
      if (code < 33 || code > 126) continue;
      const cs = contoursOf(g);
      if (!cs.length) continue;
      const b = bounds(cs.flat());
      assert.ok(
        b.x0 >= BOX.x0 && b.y0 >= BOX.y0 && b.x1 <= BOX.x1 && b.y1 <= BOX.y1,
        `${ch} draws outside the comparison grid (${b.x0},${b.y0})-(${b.x1},${b.y1}); `
        + 'ink past the grid is invisible to this check, so widen BOX and re-measure.',
      );
      items.push({ ch, cs });
    }
    if (items.length < 2) return;
    // Two rasters per glyph: where it actually sits, and slid so its bbox
    // centre is the grid's. Position-as-drawn is the honest picture, but on its
    // own it lets a duplicated outline hide behind a sidebearing — `J` built by
    // calling `I`'s builder scores 66.7–84.6% absolute, well under the ceiling,
    // because the two advances differ. The x-aligned pass costs almost nothing
    // in headroom (the highest non-`I`/`l` pair moves 93.1% → 93.3%) and closes
    // that hole. Height and size stay absolute, so `.` still is not `O`.
    for (const it of items) {
      it.bits = raster(it.cs, BOX);
      const b = bounds(it.cs.flat());
      const dx = (BOX.x0 + BOX.x1) / 2 - (b.x0 + b.x1) / 2;
      it.bitsX = raster(it.cs.map((c) => c.map(([x, y]) => [x + dx, y])), BOX);
    }

    const waived = WAIVED_PAIRS[spec.id] ?? {};
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i].ch;
        const b = items[j].ch;
        const j2 = Math.max(
          overlap(items[i].bits, items[j].bits),
          overlap(items[i].bitsX, items[j].bitsX),
        );
        const ceiling = waived[a + b];
        if (ceiling === undefined) {
          assert.ok(
            j2 < COLLISION,
            `${a} and ${b} share ${(j2 * 100).toFixed(1)}% of their ink, past `
            + `${(COLLISION * 100).toFixed(0)}%; they read as the same glyph. Redraw one, or `
            + `waive the pair in WAIVED_PAIRS with the issue that accepts it.`,
          );
        } else {
          assert.ok(
            j2 <= ceiling + WAIVER_SLACK,
            `${a} and ${b} are waived at ${(ceiling * 100).toFixed(1)}% and now share `
            + `${(j2 * 100).toFixed(1)}%; a waived pair may not get closer.`,
          );
        }
      }
    }
  });
}

test('every direction covers uppercase Latin and numerals', () => {
  const required = [
    ...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)),
    ...Array.from({ length: 10 }, (_, i) => String(i)),
  ];
  for (const { spec, font } of built) {
    const mapped = new Set();
    for (let i = 0; i < font.glyphs.length; i += 1) {
      const code = font.glyphs.get(i).unicode;
      if (code != null) mapped.add(String.fromCodePoint(code));
    }
    assert.deepEqual(
      required.filter((ch) => !mapped.has(ch)),
      [],
      `${spec.id} is missing an uppercase or numeral glyph`,
    );
  }
});

test('the directions are actually distinct', () => {
  // The failure this guards against: four "concepts" that shared one skeleton
  // and differed only in stroke width, so they were one typeface four times.
  const seen = new Map();
  for (const { spec } of built) {
    const key = [
      spec.bowl, spec.aStorey, spec.gStorey, spec.terminal,
      Math.round(spec.stress), Math.round(spec.aperture / 12),
      Math.round(spec.metrics.xHeight / 25),
      Math.round((spec.weight.hairline / spec.weight.stem) * 8),
      Math.round(spec.widths.round / 40),
      Math.round(spec.slant || 0),
    ].join('|');
    assert.ok(
      !seen.has(key),
      `${spec.id} is not meaningfully different from ${seen.get(key)}`,
    );
    seen.set(key, spec.id);
  }
});

test('every concept direction is present', () => {
  // The eight are pinned in a hand-maintained list rather than counted out of
  // the directory, so losing one is a failure and not a smaller number.
  const ids = new Set(built.map(({ spec }) => spec.id));
  for (const id of CONCEPT_DIRECTIONS) {
    assert.ok(ids.has(id), `concept direction ${id} is missing from ${dirRoot}`);
  }
});

test('nothing joins the candidate set without a decision', () => {
  // #197: a weight of the chosen face is not a peer of a losing proposal.
  // Every direction is either one of the eight or named as a variant of one,
  // so a ninth concept has to be added to CONCEPT_DIRECTIONS to pass here.
  for (const { spec } of built) {
    if (isConcept(spec.id)) continue;
    assert.ok(
      variantOf(spec.id),
      `${spec.id} is neither one of the eight concepts nor a variant of one; `
      + 'if it is a new concept, add it to CONCEPT_DIRECTIONS deliberately',
    );
  }
});

/**
 * Printable ASCII a direction is known not to map, each entry naming the issue
 * that owes it. #310 was closed on a `fonts/Kognabo-Regular.ttf` that maps all
 * 94 of these; the direction fonts are a different pipeline and mapped 74 on
 * the same commit, so "the family covers it" was true and not an answer. That
 * mistake is only possible while the number lives in a comment on an issue
 * instead of in the build.
 *
 * Measured 2026-09-05 at develop 279c3b0: 74 of 94 in all fourteen directions.
 */
const UNMAPPED_ASCII = {
  // #273: the sixteen UI symbols. #307 maps them; each one it lands may be
  // deleted from here.
  '#': 273, $: 273, '%': 273, '&': 273, '*': 273, '+': 273, '<': 273,
  '=': 273, '>': 273, '@': 273, '[': 273, ']': 273, _: 273, '{': 273,
  '|': 273, '}': 273,
};

test('no direction maps an ASCII set the others do not', () => {
  // A symbol added to the shared skeleton reaches every direction, so a
  // direction that differs means a builder ran under a condition — a weight,
  // a slant, an aperture — that silently dropped a glyph. An unmapped
  // codepoint renders as blank space rather than `.notdef`, so the gap reads
  // as a spacing choice and nothing else reports it.
  const setOf = ({ font }) => {
    const have = [];
    for (let i = 0; i < font.glyphs.length; i += 1) {
      const code = font.glyphs.get(i).unicode;
      if (code >= 33 && code <= 126) have.push(String.fromCodePoint(code));
    }
    return have.sort().join('');
  };
  const reference = setOf(built[0]);
  for (const entry of built.slice(1)) {
    const mine = setOf(entry);
    if (mine === reference) continue;
    const missing = [...reference].filter((ch) => !mine.includes(ch));
    const extra = [...mine].filter((ch) => !reference.includes(ch));
    assert.fail(
      `${entry.spec.id} maps a different ASCII set than ${built[0].spec.id}: `
      + `absent here ${missing.join(' ') || '(none)'}; present only here `
      + `${extra.join(' ') || '(none)'}`,
    );
  }
});

test('every printable ASCII gap is a recorded one', () => {
  // Deliberately a subset check, not equality: a PR that maps a listed symbol
  // passes without touching this table, and a PR that loses a mapped one
  // fails. The table going stale downward is the cheap direction — the count
  // it exists to keep honest is the *missing* one.
  for (const { spec, font } of built) {
    const have = new Set();
    for (let i = 0; i < font.glyphs.length; i += 1) {
      const code = font.glyphs.get(i).unicode;
      if (code >= 33 && code <= 126) have.add(String.fromCodePoint(code));
    }
    for (let code = 33; code <= 126; code += 1) {
      const ch = String.fromCodePoint(code);
      if (have.has(ch)) continue;
      const issue = UNMAPPED_ASCII[ch];
      assert.ok(
        issue,
        `${spec.id} does not map U+${code.toString(16).toUpperCase().padStart(4, '0')} `
        + `\`${ch}\`, and no issue is recorded for it. Draw it, or add it to `
        + 'UNMAPPED_ASCII with the issue that accepts the gap.',
      );
    }
  }
});

test('every direction file declares the id it is named after', () => {
  // The id is the output filename and the CLI filter key, so a file whose id
  // disagrees with its name builds to somewhere nobody is looking.
  assert.equal(built.length, directionFiles.length);
  for (const [i, file] of directionFiles.entries()) {
    assert.equal(built[i].spec.id, file.replace(/\.mjs$/, ''));
  }
});

void POINTED;
void ROUND;
void alignmentOf;
