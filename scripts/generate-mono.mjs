/**
 * generate-mono.mjs
 *
 * Generates fonts/Kognabo-Mono.ttf, a monospaced companion to Kognabo Regular.
 *
 * Every glyph shares the same advance width (MONO_WIDTH). Paths are centered
 * within the fixed-width cell by shifting all x-coordinates by half the
 * difference between the cell width and the glyph's natural width.
 *
 * The script reuses the Regular drawing infrastructure:
 *   1. generate-concepts.mjs draw function maps build base glyphs.
 *   2. expand-latin-set.mjs's buildExpandedFont() adds the full character set.
 *
 * Kerning is intentionally omitted (monospaced fonts should not kern).
 *
 * Programming ligatures for common operator sequences are registered under
 * OpenType stylistic set ss01 so editors can enable/disable them.
 *
 * Usage: node scripts/generate-mono.mjs
 */

import opentype from 'opentype.js';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  UPM, ASCENDER, DESCENDER,
  UPPERCASE, LOWERCASE, DIGITS, PUNCTUATION,
} from './generate-concepts.mjs';
import { buildExpandedFont } from './expand-latin-set.mjs';
import { MONO_STYLE } from './glyph-style.mjs';
import { toArrayBufferDeterministic } from './deterministic-head.mjs';
import { correctFontWinding } from './correct-winding.mjs';

const repoRoot = resolve(import.meta.dirname, '..');
const outPath = resolve(repoRoot, 'fonts', 'Kognabo-Mono.ttf');

const FAMILY_NAME = 'Kognabo Mono';
const STYLE_NAME = 'Regular';

// Fixed advance width for every glyph. 600 UPM is a standard monospace cell
// width — wide enough for M/W, narrow enough that i/l don't look lost.
const MONO_WIDTH = 600;

// Space glyph gets the same fixed width.
const SPACE_WIDTH = MONO_WIDTH;

/** Shift all x-coordinates in a path by `dx`. */
function shiftPath(path, dx) {
  if (dx === 0) return;
  for (const cmd of path.commands) {
    if (cmd.x  !== undefined) cmd.x  += dx;
    if (cmd.x1 !== undefined) cmd.x1 += dx;
    if (cmd.x2 !== undefined) cmd.x2 += dx;
  }
}

/** Compute the x-offset to center a glyph of `rawWidth` in the mono cell. */
function centerOffset(rawWidth) {
  return Math.round((MONO_WIDTH - rawWidth) / 2);
}

/** Build the base glyph set (.notdef, space, A-Z, a-z, 0-9, punctuation). */
function buildBaseMonoFont() {
  const glyphs = [];

  // .notdef glyph (required, index 0)
  const notdefPath = new opentype.Path();
  notdefPath.moveTo(50, 0);
  notdefPath.lineTo(450, 0);
  notdefPath.lineTo(450, 700);
  notdefPath.lineTo(50, 700);
  notdefPath.close();
  notdefPath.moveTo(100, 50);
  notdefPath.lineTo(100, 650);
  notdefPath.lineTo(400, 650);
  notdefPath.lineTo(400, 50);
  notdefPath.close();
  shiftPath(notdefPath, centerOffset(500));
  glyphs.push(new opentype.Glyph({
    name: '.notdef',
    unicode: 0,
    advanceWidth: MONO_WIDTH,
    path: notdefPath,
  }));

  glyphs.push(new opentype.Glyph({
    name: 'space',
    unicode: 32,
    advanceWidth: SPACE_WIDTH,
    path: new opentype.Path(),
  }));

  for (const [letter, drawFn] of Object.entries(UPPERCASE)) {
    const path = new opentype.Path();
    const rawWidth = drawFn(path, MONO_STYLE);
    shiftPath(path, centerOffset(rawWidth));
    glyphs.push(new opentype.Glyph({
      name: letter,
      unicode: letter.charCodeAt(0),
      advanceWidth: MONO_WIDTH,
      path,
    }));
  }

  for (const [letter, drawFn] of Object.entries(LOWERCASE)) {
    const path = new opentype.Path();
    const rawWidth = drawFn(path, MONO_STYLE);
    shiftPath(path, centerOffset(rawWidth));
    glyphs.push(new opentype.Glyph({
      name: letter,
      unicode: letter.charCodeAt(0),
      advanceWidth: MONO_WIDTH,
      path,
    }));
  }

  for (const [digit, drawFn] of Object.entries(DIGITS)) {
    const path = new opentype.Path();
    const rawWidth = drawFn(path, MONO_STYLE);
    shiftPath(path, centerOffset(rawWidth));
    glyphs.push(new opentype.Glyph({
      name: `digit${digit}`,
      unicode: digit.charCodeAt(0),
      advanceWidth: MONO_WIDTH,
      path,
    }));
  }

  for (const [, info] of Object.entries(PUNCTUATION)) {
    const path = new opentype.Path();
    const rawWidth = info.fn(path, MONO_STYLE);
    shiftPath(path, centerOffset(rawWidth));
    glyphs.push(new opentype.Glyph({
      name: `uni${info.unicode.toString(16).toUpperCase().padStart(4, '0')}`,
      unicode: info.unicode,
      advanceWidth: MONO_WIDTH,
      path,
    }));
  }

  return new opentype.Font({
    familyName: FAMILY_NAME,
    styleName: STYLE_NAME,
    unitsPerEm: UPM,
    ascender: ASCENDER,
    descender: DESCENDER,
    createdTimestamp: 0,
    glyphs,
  });
}

/**
 * Force every glyph in the font to MONO_WIDTH, centering the paths.
 * buildExpandedFont adds glyphs with proportional widths (+40 side bearing);
 * this pass normalises them.
 */
function enforceMonoWidth(font) {
  for (let i = 0; i < font.glyphs.length; i++) {
    const g = font.glyphs.get(i);
    if (!g || g.advanceWidth === MONO_WIDTH) continue;
    // Zero-width control characters stay zero-width
    if (g.advanceWidth === 0) continue;
    const dx = Math.round((MONO_WIDTH - g.advanceWidth) / 2);
    shiftPath(g.path, dx);
    g.advanceWidth = MONO_WIDTH;
  }
}

// ---------------------------------------------------------------------------
// Programming ligature drawing functions
//
// Each draws a combined glyph spanning 2 or 3 mono cells (width = MONO_WIDTH * n).
// The underlying text is preserved by GSUB contextual chaining — only the
// rendering changes.
// ---------------------------------------------------------------------------

const CAP_HEIGHT = 700;
const X_HEIGHT = 500;

function drawLigArrowRight(path) {
  // => : fat arrow
  const w = MONO_WIDTH * 2;
  const cy = CAP_HEIGHT / 2;
  const sw = MONO_STYLE.sw;
  const thin = MONO_STYLE.thin;
  // Double horizontal bar (=)
  bar(path, 40, cy + thin * 0.8, w * 0.55, thin);
  bar(path, 40, cy - thin * 0.8 - thin, w * 0.55, thin);
  // Arrow head (>)
  const tipX = w - 40;
  const headW = MONO_WIDTH * 0.55;
  path.moveTo(tipX, cy);
  path.lineTo(tipX - headW, cy + headW * 0.7);
  path.lineTo(tipX - headW, cy + headW * 0.7 - sw);
  path.lineTo(tipX - sw * 1.5, cy);
  path.lineTo(tipX - headW, cy - headW * 0.7 + sw);
  path.lineTo(tipX - headW, cy - headW * 0.7);
  path.close();
  return w;
}

function drawLigThinArrowRight(path) {
  // -> : thin arrow
  const w = MONO_WIDTH * 2;
  const cy = CAP_HEIGHT / 2;
  const sw = MONO_STYLE.sw;
  const thin = MONO_STYLE.thin;
  // Single horizontal bar
  bar(path, 40, cy - thin / 2, w * 0.55, thin);
  // Arrow head
  const tipX = w - 40;
  const headW = MONO_WIDTH * 0.5;
  path.moveTo(tipX, cy);
  path.lineTo(tipX - headW, cy + headW * 0.7);
  path.lineTo(tipX - headW, cy + headW * 0.7 - sw);
  path.lineTo(tipX - sw * 1.5, cy);
  path.lineTo(tipX - headW, cy - headW * 0.7 + sw);
  path.lineTo(tipX - headW, cy - headW * 0.7);
  path.close();
  return w;
}

function drawLigThinArrowLeft(path) {
  // <- : thin arrow left
  const w = MONO_WIDTH * 2;
  const cy = CAP_HEIGHT / 2;
  const sw = MONO_STYLE.sw;
  const thin = MONO_STYLE.thin;
  // Single horizontal bar
  bar(path, w * 0.45, cy - thin / 2, w * 0.55 - 40, thin);
  // Arrow head pointing left
  const tipX = 40;
  const headW = MONO_WIDTH * 0.5;
  path.moveTo(tipX, cy);
  path.lineTo(tipX + headW, cy + headW * 0.7);
  path.lineTo(tipX + headW, cy + headW * 0.7 - sw);
  path.lineTo(tipX + sw * 1.5, cy);
  path.lineTo(tipX + headW, cy - headW * 0.7 + sw);
  path.lineTo(tipX + headW, cy - headW * 0.7);
  path.close();
  return w;
}

function drawLigTripleEquals(path) {
  // === : three bars
  const w = MONO_WIDTH * 3;
  const cy = CAP_HEIGHT / 2;
  const thin = MONO_STYLE.thin;
  const gap = thin * 1.1;
  bar(path, 40, cy + gap, w - 80, thin);
  bar(path, 40, cy - thin / 2, w - 80, thin);
  bar(path, 40, cy - gap - thin, w - 80, thin);
  return w;
}

function drawLigStrictNotEqual(path) {
  // !== : three bars with slash
  const w = MONO_WIDTH * 3;
  const cy = CAP_HEIGHT / 2;
  const thin = MONO_STYLE.thin;
  const gap = thin * 1.1;
  bar(path, 40, cy + gap, w - 80, thin);
  bar(path, 40, cy - thin / 2, w - 80, thin);
  bar(path, 40, cy - gap - thin, w - 80, thin);
  // Diagonal slash
  const slashW = thin * 0.9;
  path.moveTo(w * 0.58, cy + gap + thin + 60);
  path.lineTo(w * 0.58 + slashW, cy + gap + thin + 60);
  path.lineTo(w * 0.38, cy - gap - thin - 60);
  path.lineTo(w * 0.38 - slashW, cy - gap - thin - 60);
  path.close();
  return w;
}

function drawLigDoubleEquals(path) {
  // == : two bars (wider)
  const w = MONO_WIDTH * 2;
  const cy = CAP_HEIGHT / 2;
  const thin = MONO_STYLE.thin;
  bar(path, 40, cy + thin * 0.8, w - 80, thin);
  bar(path, 40, cy - thin * 0.8 - thin, w - 80, thin);
  return w;
}

function drawLigNotEqual(path) {
  // != : two bars with slash
  const w = MONO_WIDTH * 2;
  const cy = CAP_HEIGHT / 2;
  const thin = MONO_STYLE.thin;
  bar(path, 40, cy + thin * 0.8, w - 80, thin);
  bar(path, 40, cy - thin * 0.8 - thin, w - 80, thin);
  // Diagonal slash
  const slashW = thin * 0.9;
  path.moveTo(w * 0.58, cy + thin * 0.8 + thin + 60);
  path.lineTo(w * 0.58 + slashW, cy + thin * 0.8 + thin + 60);
  path.lineTo(w * 0.38, cy - thin * 0.8 - thin - 60);
  path.lineTo(w * 0.38 - slashW, cy - thin * 0.8 - thin - 60);
  path.close();
  return w;
}

function drawLigLessEqual(path) {
  // <= : chevron with underline
  const w = MONO_WIDTH * 2;
  const cy = CAP_HEIGHT * 0.6;
  const sw = MONO_STYLE.sw;
  const thin = MONO_STYLE.thin;
  path.moveTo(w - 40, CAP_HEIGHT * 0.9);
  path.lineTo(40, cy + thin / 2);
  path.lineTo(40, cy - thin / 2);
  path.lineTo(w - 40, CAP_HEIGHT * 0.35);
  path.lineTo(w - 40, CAP_HEIGHT * 0.35 + sw);
  path.lineTo(40 + sw * 2.5, cy);
  path.lineTo(w - 40, CAP_HEIGHT * 0.9 - sw);
  path.close();
  bar(path, 40, CAP_HEIGHT * 0.12, w - 80, thin);
  return w;
}

function drawLigGreaterEqual(path) {
  // >= : chevron with underline
  const w = MONO_WIDTH * 2;
  const cy = CAP_HEIGHT * 0.6;
  const sw = MONO_STYLE.sw;
  const thin = MONO_STYLE.thin;
  path.moveTo(40, CAP_HEIGHT * 0.9);
  path.lineTo(w - 40, cy + thin / 2);
  path.lineTo(w - 40, cy - thin / 2);
  path.lineTo(40, CAP_HEIGHT * 0.35);
  path.lineTo(40, CAP_HEIGHT * 0.35 + sw);
  path.lineTo(w - 40 - sw * 2.5, cy);
  path.lineTo(40, CAP_HEIGHT * 0.9 - sw);
  path.close();
  bar(path, 40, CAP_HEIGHT * 0.12, w - 80, thin);
  return w;
}

function drawLigLogicalAnd(path) {
  // && : two ampersand-like shapes simplified
  const w = MONO_WIDTH * 2;
  const cy = CAP_HEIGHT / 2;
  const sw = MONO_STYLE.sw;
  const thin = MONO_STYLE.thin;
  // Two & shapes side by side, simplified as connected chevrons
  for (const cx of [MONO_WIDTH * 0.5, MONO_WIDTH * 1.5]) {
    const armW = MONO_WIDTH * 0.35;
    path.moveTo(cx, cy + armW);
    path.lineTo(cx + armW, cy);
    path.lineTo(cx, cy - armW);
    path.lineTo(cx - armW, cy);
    path.close();
    // Inner cutout
    path.moveTo(cx, cy + armW - sw);
    path.lineTo(cx - armW + sw, cy);
    path.lineTo(cx, cy - armW + sw);
    path.lineTo(cx + armW - sw, cy);
    path.close();
  }
  return w;
}

function drawLigLogicalOr(path) {
  // || : two vertical bars
  const w = MONO_WIDTH * 2;
  const thin = MONO_STYLE.thin;
  stem(path, MONO_WIDTH * 0.5 - thin / 2, -50, thin, CAP_HEIGHT + 100);
  stem(path, MONO_WIDTH * 1.5 - thin / 2, -50, thin, CAP_HEIGHT + 100);
  return w;
}

function drawLigIncrement(path) {
  // ++ : two plus signs
  const w = MONO_WIDTH * 2;
  const thin = MONO_STYLE.thin;
  const armLen = 120;
  for (const cx of [MONO_WIDTH * 0.5, MONO_WIDTH * 1.5]) {
    const cy = CAP_HEIGHT / 2;
    bar(path, cx - armLen, cy - thin / 2, armLen * 2, thin);
    stem(path, cx - thin / 2, cy - armLen, thin, armLen * 2);
  }
  return w;
}

function drawLigDecrement(path) {
  // -- : two minus signs
  const w = MONO_WIDTH * 2;
  const thin = MONO_STYLE.thin;
  const armLen = 120;
  for (const cx of [MONO_WIDTH * 0.5, MONO_WIDTH * 1.5]) {
    const cy = CAP_HEIGHT / 2;
    bar(path, cx - armLen, cy - thin / 2, armLen * 2, thin);
  }
  return w;
}

function drawLigNullishCoalesce(path) {
  // ?? : two question marks
  const w = MONO_WIDTH * 2;
  const sw = MONO_STYLE.sw;
  const dotR = sw * 0.55;
  for (const cx of [MONO_WIDTH * 0.5, MONO_WIDTH * 1.5]) {
    // Dot
    circle(path, cx, dotR, dotR);
    // Stem
    stem(path, cx - sw / 2, dotR * 2.5, sw, CAP_HEIGHT * 0.25);
    // Curve
    path.moveTo(cx - sw / 2, dotR * 2.5 + CAP_HEIGHT * 0.25);
    path.bezierCurveTo(cx * 0.8, CAP_HEIGHT * 0.65, cx - 80, CAP_HEIGHT + 10, cx + 120, CAP_HEIGHT + 10);
    path.bezierCurveTo(cx + 250, CAP_HEIGHT + 10, cx + 250, CAP_HEIGHT * 0.45, cx - 20, CAP_HEIGHT * 0.38);
    path.lineTo(cx - 20, CAP_HEIGHT * 0.38 + sw * 0.5);
    path.bezierCurveTo(cx + 200, CAP_HEIGHT * 0.5, cx + 200, CAP_HEIGHT - sw, cx + 120, CAP_HEIGHT - sw);
    path.bezierCurveTo(cx - 40, CAP_HEIGHT - sw, cx * 0.85, CAP_HEIGHT * 0.6, cx + sw / 2, dotR * 2.5 + CAP_HEIGHT * 0.25);
    path.close();
  }
  return w;
}

function drawLigOptionalChain(path) {
  // ?. : question mark + dot
  const w = MONO_WIDTH * 2;
  const sw = MONO_STYLE.sw;
  const dotR = sw * 0.55;
  // Question mark in first cell
  const cx = MONO_WIDTH * 0.5;
  circle(path, cx, dotR, dotR);
  stem(path, cx - sw / 2, dotR * 2.5, sw, CAP_HEIGHT * 0.25);
  path.moveTo(cx - sw / 2, dotR * 2.5 + CAP_HEIGHT * 0.25);
  path.bezierCurveTo(cx * 0.8, CAP_HEIGHT * 0.65, cx - 80, CAP_HEIGHT + 10, cx + 120, CAP_HEIGHT + 10);
  path.bezierCurveTo(cx + 250, CAP_HEIGHT + 10, cx + 250, CAP_HEIGHT * 0.45, cx - 20, CAP_HEIGHT * 0.38);
  path.lineTo(cx - 20, CAP_HEIGHT * 0.38 + sw * 0.5);
  path.bezierCurveTo(cx + 200, CAP_HEIGHT * 0.5, cx + 200, CAP_HEIGHT - sw, cx + 120, CAP_HEIGHT - sw);
  path.bezierCurveTo(cx - 40, CAP_HEIGHT - sw, cx * 0.85, CAP_HEIGHT * 0.6, cx + sw / 2, dotR * 2.5 + CAP_HEIGHT * 0.25);
  path.close();
  // Period in second cell
  circle(path, MONO_WIDTH * 1.5, dotR, dotR);
  return w;
}

function drawLigDoubleColon(path) {
  // :: : two colons
  const w = MONO_WIDTH * 2;
  const sw = MONO_STYLE.sw;
  const dotR = sw * 0.45;
  for (const cx of [MONO_WIDTH * 0.5, MONO_WIDTH * 1.5]) {
    circle(path, cx, dotR + 10, dotR);
    circle(path, cx, X_HEIGHT - dotR - 10, dotR);
  }
  return w;
}

function drawLigSpreadOperator(path) {
  // ... : three dots spread across 3 cells
  const w = MONO_WIDTH * 3;
  const dotR = MONO_STYLE.sw * 0.45;
  for (const cx of [MONO_WIDTH * 0.5, MONO_WIDTH * 1.5, MONO_WIDTH * 2.5]) {
    circle(path, cx, dotR, dotR);
  }
  return w;
}

function drawLigShiftLeft(path) {
  // << : two left chevrons
  const w = MONO_WIDTH * 2;
  const cy = CAP_HEIGHT / 2;
  const sw = MONO_STYLE.sw;
  const thin = MONO_STYLE.thin;
  for (const ox of [0, MONO_WIDTH]) {
    const right = ox + MONO_WIDTH - 40;
    const left = ox + 40;
    path.moveTo(right, CAP_HEIGHT * 0.8);
    path.lineTo(left, cy + thin / 2);
    path.lineTo(left, cy - thin / 2);
    path.lineTo(right, CAP_HEIGHT * 0.2);
    path.lineTo(right, CAP_HEIGHT * 0.2 + sw);
    path.lineTo(left + sw * 2.5, cy);
    path.lineTo(right, CAP_HEIGHT * 0.8 - sw);
    path.close();
  }
  return w;
}

function drawLigShiftRight(path) {
  // >> : two right chevrons
  const w = MONO_WIDTH * 2;
  const cy = CAP_HEIGHT / 2;
  const sw = MONO_STYLE.sw;
  const thin = MONO_STYLE.thin;
  for (const ox of [0, MONO_WIDTH]) {
    const left = ox + 40;
    const right = ox + MONO_WIDTH - 40;
    path.moveTo(left, CAP_HEIGHT * 0.8);
    path.lineTo(right, cy + thin / 2);
    path.lineTo(right, cy - thin / 2);
    path.lineTo(left, CAP_HEIGHT * 0.2);
    path.lineTo(left, CAP_HEIGHT * 0.2 + sw);
    path.lineTo(right - sw * 2.5, cy);
    path.lineTo(left, CAP_HEIGHT * 0.8 - sw);
    path.close();
  }
  return w;
}

// Path helpers (duplicated from generate-concepts.mjs to keep this module self-contained)
function rect(path, x, y, w, h) {
  path.moveTo(x, y); path.lineTo(x + w, y); path.lineTo(x + w, y + h); path.lineTo(x, y + h); path.close();
}
function stem(path, x, y, w, h) { rect(path, x, y, w, h); }
function bar(path, x, y, w, h) { rect(path, x, y, w, h); }
function circle(path, cx, cy, r) {
  const k = 0.5522847498;
  const kr = r * k;
  path.moveTo(cx, cy + r);
  path.bezierCurveTo(cx + kr, cy + r, cx + r, cy + kr, cx + r, cy);
  path.bezierCurveTo(cx + r, cy - kr, cx + kr, cy - r, cx, cy - r);
  path.bezierCurveTo(cx - kr, cy - r, cx - r, cy - kr, cx - r, cy);
  path.bezierCurveTo(cx - r, cy + kr, cx - kr, cy + r, cx, cy + r);
  path.close();
}

// ---------------------------------------------------------------------------
// Ligature definitions: [name, drawFn, componentUnicodes]
// ---------------------------------------------------------------------------
const LIGATURE_DEFS = [
  // 3-char ligatures first (longest match)
  ['lig_triple_equals', drawLigTripleEquals,     [0x3D, 0x3D, 0x3D]],  // ===
  ['lig_strict_not_eq', drawLigStrictNotEqual,   [0x21, 0x3D, 0x3D]],  // !==
  ['lig_spread',        drawLigSpreadOperator,   [0x2E, 0x2E, 0x2E]],  // ...
  // 2-char ligatures
  ['lig_fat_arrow',     drawLigArrowRight,       [0x3D, 0x3E]],        // =>
  ['lig_thin_arrow_r',  drawLigThinArrowRight,   [0x2D, 0x3E]],        // ->
  ['lig_thin_arrow_l',  drawLigThinArrowLeft,    [0x3C, 0x2D]],        // <-
  ['lig_double_eq',     drawLigDoubleEquals,      [0x3D, 0x3D]],        // ==
  ['lig_not_eq',        drawLigNotEqual,          [0x21, 0x3D]],        // !=
  ['lig_less_eq',       drawLigLessEqual,         [0x3C, 0x3D]],        // <=
  ['lig_greater_eq',    drawLigGreaterEqual,      [0x3E, 0x3D]],        // >=
  ['lig_logical_and',   drawLigLogicalAnd,        [0x26, 0x26]],        // &&
  ['lig_logical_or',    drawLigLogicalOr,         [0x7C, 0x7C]],        // ||
  ['lig_increment',     drawLigIncrement,         [0x2B, 0x2B]],        // ++
  ['lig_decrement',     drawLigDecrement,         [0x2D, 0x2D]],        // --
  ['lig_nullish',       drawLigNullishCoalesce,   [0x3F, 0x3F]],        // ??
  ['lig_opt_chain',     drawLigOptionalChain,     [0x3F, 0x2E]],        // ?.
  ['lig_double_colon',  drawLigDoubleColon,       [0x3A, 0x3A]],        // ::
  ['lig_shift_left',    drawLigShiftLeft,         [0x3C, 0x3C]],        // <<
  ['lig_shift_right',   drawLigShiftRight,        [0x3E, 0x3E]],        // >>
];

/**
 * Add programming ligature glyphs and register them under GSUB ss01.
 *
 * opentype.js requires features in alphabetical order. buildExpandedFont
 * already registers features through 'zero', so we insert ss01 directly
 * into the GSUB table at the correct position rather than using the
 * addLigature helper which would fail the ordering check.
 */
function addProgrammingLigatures(font) {
  const glyphs = font.glyphs;

  // Build unicode -> glyph index lookup
  const unicodeToIdx = new Map();
  for (let i = 0; i < glyphs.length; i++) {
    const g = glyphs.get(i);
    if (g && g.unicode != null) unicodeToIdx.set(g.unicode, i);
  }

  const gsub = font.tables.gsub;

  // Build ligature subtable entries
  const ligSubstitutions = [];

  for (const [name, drawFn, componentUnicodes] of LIGATURE_DEFS) {
    const componentIndices = componentUnicodes.map(u => unicodeToIdx.get(u));
    if (componentIndices.some(idx => idx === undefined)) continue;

    const path = new opentype.Path();
    drawFn(path);

    const ligGlyphIndex = glyphs.length;
    const glyph = new opentype.Glyph({
      name,
      advanceWidth: MONO_WIDTH * componentUnicodes.length,
      path,
    });
    glyphs.push(ligGlyphIndex, () => glyph);

    ligSubstitutions.push({
      sub: componentIndices,
      by: ligGlyphIndex,
    });
  }

  if (ligSubstitutions.length === 0) return;

  // Create a ligature lookup (type 4) manually
  const lookupIndex = gsub.lookups.length;
  gsub.lookups.push({
    lookupType: 4,
    lookupFlag: 0,
    subtables: [{
      substFormat: 1,
      coverage: {
        format: 1,
        glyphs: [...new Set(ligSubstitutions.map(l => l.sub[0]))].sort((a, b) => a - b),
      },
      ligatureSets: buildLigatureSets(ligSubstitutions),
    }],
    markFilteringSet: undefined,
  });

  // Insert ss01 feature into the feature list at the correct alphabetical position
  const features = gsub.features;
  const featureRecord = {
    tag: 'ss01',
    feature: { featureParams: 0, lookupListIndexes: [lookupIndex] },
  };

  // Find insertion index (after pnum, before tnum)
  let insertIdx = features.length;
  for (let i = 0; i < features.length; i++) {
    if (features[i].tag > 'ss01') {
      insertIdx = i;
      break;
    }
  }
  features.splice(insertIdx, 0, featureRecord);

  // Update script records to include the new feature index
  for (const script of gsub.scripts) {
    const langSys = script.script.defaultLangSys;
    if (langSys) {
      // Shift existing feature indices >= insertIdx
      langSys.featureIndexes = langSys.featureIndexes.map(fi =>
        fi >= insertIdx ? fi + 1 : fi
      );
      langSys.featureIndexes.push(insertIdx);
      langSys.featureIndexes.sort((a, b) => a - b);
    }
  }
}

/**
 * Group ligature substitutions by their first glyph (coverage glyph)
 * into the format opentype.js expects for ligature lookup subtables.
 */
function buildLigatureSets(substitutions) {
  const byFirst = new Map();
  for (const { sub, by } of substitutions) {
    const first = sub[0];
    if (!byFirst.has(first)) byFirst.set(first, []);
    byFirst.get(first).push({
      ligGlyph: by,
      components: sub.slice(1),
    });
  }

  // Sort by first glyph index to match coverage order
  const sortedKeys = [...byFirst.keys()].sort((a, b) => a - b);
  return sortedKeys.map(key => byFirst.get(key));
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

console.log('Generating Kognabo-Mono.ttf base glyph set (A-Z, a-z, 0-9, punctuation)...');
const baseFont = buildBaseMonoFont();
console.log(`  -> ${baseFont.glyphs.length} base glyphs`);

console.log('Expanding Mono character set (Latin-1, symbols, ligatures, fractions)...');
const font = buildExpandedFont({
  style: MONO_STYLE,
  inputFont: baseFont,
  familyName: FAMILY_NAME,
  styleName: STYLE_NAME,
});

console.log('Enforcing monospace advance widths...');
enforceMonoWidth(font);

console.log('Adding programming ligatures (ss01)...');
addProgrammingLigatures(font);

// Outer contours clockwise, counters counter-clockwise, whichever way the draw
// function that made them happened to wind (#368).
correctFontWinding(font);

const buffer = Buffer.from(toArrayBufferDeterministic(font));
writeFileSync(outPath, buffer);
console.log(`  -> ${outPath} (${buffer.length} bytes, ${font.glyphs.length} glyphs)`);

console.log('Done!');
