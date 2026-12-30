/**
 * symbol-shadowing.test.mjs
 *
 * `expand-latin-set.mjs` draws `#$%&*+<=>@[]_{|}` for the proportional family and
 * refuses to touch a codepoint the base font already mapped:
 *
 *   function addGlyph(unicode, name, drawFn) {
 *     if (existingUnicodes.has(unicode)) return;
 *
 * So a symbol added to the skeleton's `GLYPHS` is not an addition in that
 * pipeline - it silently replaces the finished drawing. #307 added all sixteen
 * and every one of them was already drawn there; `$` was the only one with a
 * control pointed at it, and five rasterization failures were the whole signal
 * for sixteen substitutions (#343).
 *
 * The set of colliding codepoints is read out of `expand-latin-set.mjs` rather
 * than hardcoded, so a symbol added to either side later is covered here without
 * anyone remembering to come back.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { buildExpandedFontFromSpec } from './build-expanded-from-spec.mjs';
import { buildFont, CORE_GLYPHS, SYMBOL_GLYPHS, glyphName } from './type/skeleton.mjs';
import regularSpec from './type/directions/08-superellipse.mjs';
import italicSpec from './type/directions/08-superellipse-italic.mjs';

/** Codepoints `buildExpandedFont` draws itself, read from its source. */
function expansionCodepoints() {
  const src = readFileSync(resolve(import.meta.dirname, 'expand-latin-set.mjs'), 'utf8');
  const found = new Set();
  for (const m of src.matchAll(/add(?:Empty)?Glyph\(\s*(0x[0-9A-Fa-f]+)/g)) {
    found.add(Number.parseInt(m[1], 16));
  }
  assert.ok(found.size > 50, `expected the expansion set to be read, got ${found.size} codepoints`);
  return found;
}

function glyphByChar(font, char) {
  for (let i = 0; i < font.glyphs.length; i += 1) {
    const glyph = font.glyphs.get(i);
    if (glyph.unicode === char.codePointAt(0)) return glyph;
  }
  return null;
}

/** Horizontal extent of the ink, in font units. */
function inkWidth(path) {
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const command of path.commands) {
    for (const key of ['x', 'x1', 'x2']) {
      if (command[key] !== undefined) {
        x0 = Math.min(x0, command[key]);
        x1 = Math.max(x1, command[key]);
      }
    }
  }
  return x1 - x0;
}

const SYMBOL_CHARS = Object.keys(SYMBOL_GLYPHS);

describe('the skeleton symbol set collides with the expansion set', () => {
  test('every skeleton symbol is a codepoint the expansion draws itself', () => {
    const expansion = expansionCodepoints();
    assert.ok(SYMBOL_CHARS.length > 0, 'the skeleton must define symbols for the directions');
    const additive = SYMBOL_CHARS.filter((ch) => !expansion.has(ch.codePointAt(0)));
    assert.deepEqual(
      additive,
      [],
      `these skeleton symbols are not drawn by the expansion, so the collision set moved: ${additive.join(' ')}`,
    );
  });

  // `/`, `(` and `)` have shadowed the expansion since before #307 - they are in
  // `punct`, and every shipped family so far has drawn the skeleton's versions.
  // That is the state this repo has always been in, so it is pinned rather than
  // fixed here; anything joining them is a new substitution and fails.
  const KNOWN_CORE_COLLISIONS = ['/', '(', ')'];

  test('the core letterforms collide only where they always have', () => {
    const expansion = expansionCodepoints();
    const colliding = Object.keys(CORE_GLYPHS).filter((ch) => expansion.has(ch.codePointAt(0)));
    assert.deepEqual(
      colliding.sort(),
      [...KNOWN_CORE_COLLISIONS].sort(),
      `the set of core glyphs that replace an expansion drawing changed: ${colliding.join(' ')}`,
    );
  });
});

describe('buildFont symbol opt-out', () => {
  test('the default build maps every symbol, for the directions', () => {
    const font = buildFont(regularSpec);
    for (const ch of SYMBOL_CHARS) {
      assert.ok(glyphByChar(font, ch), `${ch} must be mapped when symbols are included`);
    }
  });

  test('symbols:false maps none of them and keeps every letterform', () => {
    const font = buildFont(regularSpec, { symbols: false });
    for (const ch of SYMBOL_CHARS) {
      assert.equal(glyphByChar(font, ch), null, `${ch} must not be in the letterform-only base`);
    }
    for (const ch of ['A', 'g', '7', '?']) {
      assert.ok(glyphByChar(font, ch), `${ch} must survive the opt-out`);
    }
  });
});

describe('the expanded family keeps the expansion drawings', () => {
  // The skeleton `$` is a bar with a lobe on each side; the expansion `$` is an
  // `S` with a bar through it. Measured against the `S` of the same font, the two
  // are 0.59-0.65 and 0.91-0.95 of its ink width - so the shipped ratio says
  // which of the two drawings reached the file, without rasterizing anything.
  for (const [style, spec] of [['Regular', regularSpec], ['Italic', italicSpec]]) {
    test(`${style}: $ is the expansion's S-with-a-bar, not the skeleton's`, () => {
      const { baseFont, font } = buildExpandedFontFromSpec(spec, 'Kognabo', style);

      assert.equal(glyphByChar(baseFont, '$'), null, 'the base handed to the expansion must not map $');

      const dollar = glyphByChar(font, '$');
      const s = glyphByChar(font, 'S');
      assert.ok(dollar && s, 'the expanded font must map $ and S');

      const ratio = inkWidth(dollar.path) / inkWidth(s.path);
      assert.ok(
        ratio >= 0.76,
        `$ is ${ratio.toFixed(4)} of S's ink width; the skeleton drawing scores ~0.6 and the expansion's ~0.9`,
      );
    });
  }

  test('every symbol in the expanded family carries its standard name', () => {
    const { font } = buildExpandedFontFromSpec(regularSpec, 'Kognabo', 'Regular');
    const expected = {
      '#': 'numbersign', $: 'dollar', '%': 'percent', '&': 'ampersand',
      '*': 'asterisk', '+': 'plus', '<': 'less', '=': 'equal', '>': 'greater',
      '@': 'at', '[': 'bracketleft', ']': 'bracketright', _: 'underscore',
      '{': 'braceleft', '|': 'bar', '}': 'braceright',
    };
    for (const [ch, name] of Object.entries(expected)) {
      const glyph = glyphByChar(font, ch);
      assert.ok(glyph, `${ch} must be mapped`);
      assert.equal(glyph.name, name, `${ch} is named ${glyph.name}`);
    }
  });
});

describe('glyph names the skeleton emits', () => {
  // A PostScript glyph name is [A-Za-z_][A-Za-z0-9._]*, and `[`, `]`, `{`, `}`,
  // `<`, `>`, `/`, `%` are forbidden outright. The fallback used to return the
  // character, so the directions shipped glyphs named `$`, `[` and `{`.
  const VALID = /^[A-Za-z_][A-Za-z0-9._]*$/;

  test('a direction build names every glyph legally', () => {
    const font = buildFont(regularSpec);
    for (let i = 0; i < font.glyphs.length; i += 1) {
      const glyph = font.glyphs.get(i);
      if (glyph.name === '.notdef') continue;
      assert.match(glyph.name, VALID, `glyph U+${(glyph.unicode ?? 0).toString(16)} is named ${glyph.name}`);
    }
  });

  test('every symbol resolves to its standard name in the directions too', () => {
    const font = buildFont(regularSpec);
    assert.equal(glyphByChar(font, '$').name, 'dollar');
    assert.equal(glyphByChar(font, '{').name, 'braceleft');
    assert.equal(glyphByChar(font, '|').name, 'bar');
  });

  test('an unnamed character is refused, not shipped under its own character', () => {
    assert.throws(() => glyphName('§'), /no glyph name for/);
  });
});
