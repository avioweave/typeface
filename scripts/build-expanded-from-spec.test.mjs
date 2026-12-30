import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildExpandedFontFromSpec, expansionStyleFromSpec } from './build-expanded-from-spec.mjs';
import { buildExpandedFont } from './expand-latin-set.mjs';
import { buildFont } from './type/skeleton.mjs';
import humanistSpec from './type/directions/02-humanist.mjs';
import boldSpec from './type/directions/08-superellipse-bold.mjs';
import italicSpec from './type/directions/08-superellipse-italic.mjs';

function glyphByChar(font, char) {
  for (let i = 0; i < font.glyphs.length; i += 1) {
    const glyph = font.glyphs.get(i);
    if (glyph.unicode === char.codePointAt(0)) return glyph;
  }
  throw new Error(`Missing glyph ${char}`);
}

function bounds(path) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;

  for (const command of path.commands) {
    for (const key of ['x', 'x1', 'x2']) {
      if (command[key] !== undefined) {
        x0 = Math.min(x0, command[key]);
        x1 = Math.max(x1, command[key]);
      }
    }
    for (const key of ['y', 'y1', 'y2']) {
      if (command[key] !== undefined) {
        y0 = Math.min(y0, command[key]);
        y1 = Math.max(y1, command[key]);
      }
    }
  }

  return { x0, y0, x1, y1 };
}

function xAtY(path, targetY) {
  const points = [];
  for (const command of path.commands) {
    if (command.x !== undefined && command.y !== undefined) {
      points.push([command.x, command.y]);
    }
    if (command.x1 !== undefined && command.y1 !== undefined) {
      points.push([command.x1, command.y1]);
    }
    if (command.x2 !== undefined && command.y2 !== undefined) {
      points.push([command.x2, command.y2]);
    }
  }
  // Total order, not just distance in y. Two points equally near `targetY` are
  // resolved by x and then y, so the answer is a property of the point set and
  // not of the order the contours happen to be visited in — reversing a
  // contour's direction changes no point on it and must not move this number.
  points.sort(
    (a, b) => Math.abs(a[1] - targetY) - Math.abs(b[1] - targetY) || a[0] - b[0] || a[1] - b[1]
  );
  return points[0][0];
}

test('expansionStyleFromSpec follows the direction metrics and weight', () => {
  assert.deepEqual(expansionStyleFromSpec(boldSpec), {
    sw: boldSpec.weight.stem,
    thin: boldSpec.weight.hairline,
    round: 0,
    serifLen: 0,
    capH: boldSpec.metrics.capHeight,
    xH: boldSpec.metrics.xHeight,
    descY: boldSpec.metrics.descender,
    concept: 'D',
  });
});

test('expanded bold glyphs use the bold stroke weight instead of Concept D defaults', () => {
  const { font } = buildExpandedFontFromSpec(boldSpec, 'Kognabo', 'Bold');
  const glyph = glyphByChar(font, '¢');
  const box = bounds(glyph.path);
  const leftStem = glyph.path.commands
    .filter((command) => command.x !== undefined && command.y !== undefined)
    .map((command) => ({ x: command.x, y: command.y }))
    .filter((point) => point.x <= box.x0 + boldSpec.weight.stem + 8 && point.y > box.y0 + 40 && point.y < box.y1 - 40)
    .map((point) => point.x);

  assert.ok(leftStem.length > 1, 'expected to sample the left stem of ¢');
  const measuredStem = Math.round(Math.max(...leftStem) - Math.min(...leftStem));
  assert.ok(
    Math.abs(measuredStem - boldSpec.weight.stem) <= 12,
    `¢ stem measured ${measuredStem}, expected about ${boldSpec.weight.stem}`,
  );
});

test('expanded italic glyphs are slanted with the direction slant', () => {
  const { font } = buildExpandedFontFromSpec(italicSpec, 'Kognabo', 'Italic');
  const glyph = glyphByChar(font, '¢');
  const box = bounds(glyph.path);
  const topX = xAtY(glyph.path, box.y1 - 20);
  const bottomX = xAtY(glyph.path, box.y0 + 20);

  assert.ok(
    topX - bottomX > 40,
    `¢ slant measured ${Math.round(topX - bottomX)}, expected a positive italic lean`,
  );
});

test('accented italic composites keep the base glyph slant and advance width', () => {
  const { font } = buildExpandedFontFromSpec(italicSpec, 'Kognabo', 'Italic');
  const baseGlyph = glyphByChar(font, 'E');
  const accentedGlyph = glyphByChar(font, 'É');

  assert.equal(accentedGlyph.advanceWidth, baseGlyph.advanceWidth);
  assert.equal(xAtY(accentedGlyph.path, italicSpec.metrics.capHeight), xAtY(baseGlyph.path, italicSpec.metrics.capHeight));
});

test('expanded glyph metrics follow the selected cap and x-height', () => {
  const { font } = buildExpandedFontFromSpec(boldSpec, 'Kognabo', 'Bold');
  const capGlyph = glyphByChar(font, '¥');
  const lowerGlyph = glyphByChar(font, 'µ');

  assert.equal(bounds(capGlyph.path).y1, boldSpec.metrics.capHeight);
  assert.equal(bounds(lowerGlyph.path).y1, boldSpec.metrics.xHeight);
});

test('buildExpandedFont resets to the input font metrics when style is omitted', () => {
  buildExpandedFontFromSpec(boldSpec, 'Kognabo', 'Bold');
  const font = buildExpandedFont({ inputFont: buildFont(humanistSpec) });
  const capGlyph = glyphByChar(font, '¥');
  const lowerGlyph = glyphByChar(font, 'µ');

  assert.equal(bounds(capGlyph.path).y1, humanistSpec.metrics.capHeight);
  assert.equal(bounds(lowerGlyph.path).y1, humanistSpec.metrics.xHeight);
});
