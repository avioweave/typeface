/**
 * expand-latin-set.mjs
 *
 * Expands Kognabo-Regular.ttf to cover the full required character set:
 * - Basic Latin (U+0000–007F)
 * - Latin-1 Supplement (U+0080–00FF)
 * - Common typographic symbols
 * - Common currency symbols
 * - Common mathematical symbols
 *
 * Uses Concept D (SemiSerif) style from generate-concepts.mjs.
 * Reuses existing glyphs from the font; only adds missing ones.
 *
 * Usage: node scripts/expand-latin-set.mjs
 */

import opentype from 'opentype.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { toArrayBufferDeterministic } from './deterministic-head.mjs';
import { correctFontWinding } from './correct-winding.mjs';
import { shearAbout } from './type/geometry.mjs';

const repoRoot = resolve(import.meta.dirname, '..');
const fontPath = resolve(repoRoot, 'fonts', 'Kognabo-Regular.ttf');

// ---------------------------------------------------------------------------
// Shared constants (must match generate-concepts.mjs)
// ---------------------------------------------------------------------------
const UPM = 1000;
const ASCENDER = 800;
const DESCENDER = -200;
const DEFAULT_CAP_HEIGHT = 700;
const DEFAULT_X_HEIGHT = 500;
let CAP_HEIGHT = DEFAULT_CAP_HEIGHT;
let X_HEIGHT = DEFAULT_X_HEIGHT;
const DIGIT_HEIGHT = 700;

const DEFAULT_STYLE = {
  sw: 80,
  thin: 60,
  round: 0,
  serifLen: 25,
  capH: DEFAULT_CAP_HEIGHT,
  xH: DEFAULT_X_HEIGHT,
  descY: DESCENDER,
  concept: 'D',
};

// Concept D style (Regular). Reassigned by buildExpandedFont() when a
// different style (e.g. Bold) is requested; all draw functions below close
// over this module-level binding, so reassigning it updates their output.
let S = DEFAULT_STYLE;

// ---------------------------------------------------------------------------
// Path helpers (from generate-concepts.mjs)
// ---------------------------------------------------------------------------
function rect(path, x, y, w, h) {
  path.moveTo(x, y);
  path.lineTo(x + w, y);
  path.lineTo(x + w, y + h);
  path.lineTo(x, y + h);
  path.close();
}

function stem(path, x, y, w, h) { rect(path, x, y, w, h); }
function bar(path, x, y, w, h) { rect(path, x, y, w, h); }

/**
 * `rect()` the other way round.
 *
 * This file has two winding conventions. `ellipse()` runs top -> right ->
 * bottom -> left and encloses negative area; `rect()` runs bottom-left ->
 * bottom-right -> top-right -> top-left and encloses positive. Ink drawn with
 * one convention inside a counter drawn with the other winds to zero under the
 * nonzero fill rule and renders white (#345).
 *
 * Only `drawAt` nests the two — `drawSmallThorn` and `drawSmallAE` mix the
 * helpers but keep their rects outside any ring's counter, and both measure
 * clean.
 */
function rectReverse(path, x, y, w, h) {
  path.moveTo(x, y);
  path.lineTo(x, y + h);
  path.lineTo(x + w, y + h);
  path.lineTo(x + w, y);
  path.close();
}

function glyphTop(font, char) {
  const unicode = char.codePointAt(0);
  if (unicode == null) return null;

  for (let i = 0; i < font.glyphs.length; i += 1) {
    const glyph = font.glyphs.get(i);
    if (glyph.unicode !== unicode) continue;
    let top = -Infinity;
    for (const command of glyph.path.commands) {
      for (const key of ['y', 'y1', 'y2']) {
        if (command[key] !== undefined) top = Math.max(top, command[key]);
      }
    }
    return Number.isFinite(top) ? Math.round(top) : null;
  }

  return null;
}

function ellipseRing(path, cx, cy, rx, ry, thickness) {
  ellipse(path, cx, cy, rx, ry);
  ellipseReverse(path, cx, cy, rx - thickness, ry - thickness);
}

function ellipse(path, cx, cy, rx, ry) {
  const k = 0.5522847498;
  const kx = rx * k, ky = ry * k;
  path.moveTo(cx, cy + ry);
  path.bezierCurveTo(cx + kx, cy + ry, cx + rx, cy + ky, cx + rx, cy);
  path.bezierCurveTo(cx + rx, cy - ky, cx + kx, cy - ry, cx, cy - ry);
  path.bezierCurveTo(cx - kx, cy - ry, cx - rx, cy - ky, cx - rx, cy);
  path.bezierCurveTo(cx - rx, cy + ky, cx - kx, cy + ry, cx, cy + ry);
  path.close();
}

function ellipseReverse(path, cx, cy, rx, ry) {
  const k = 0.5522847498;
  const kx = rx * k, ky = ry * k;
  path.moveTo(cx, cy + ry);
  path.bezierCurveTo(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy);
  path.bezierCurveTo(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry);
  path.bezierCurveTo(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy);
  path.bezierCurveTo(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry);
  path.close();
}

function circle(path, cx, cy, r) { ellipse(path, cx, cy, r, r); }
function circleReverse(path, cx, cy, r) { ellipseReverse(path, cx, cy, r, r); }
function circleRing(path, cx, cy, r, thickness) { ellipseRing(path, cx, cy, r, r, thickness); }

function addSerifs(path, s, positions) {
  if (s.serifLen <= 0) return;
  const sl = s.serifLen;
  const sh = s.thin * 0.4;
  for (const pos of positions) {
    path.moveTo(pos.x, pos.y);
    path.lineTo(pos.x - sl, pos.y);
    path.lineTo(pos.x - sl, pos.y + sh);
    path.lineTo(pos.x, pos.y + sh);
    path.close();
    path.moveTo(pos.x + s.sw, pos.y);
    path.lineTo(pos.x + s.sw + sl, pos.y);
    path.lineTo(pos.x + s.sw + sl, pos.y + sh);
    path.lineTo(pos.x + s.sw, pos.y + sh);
    path.close();
  }
}

// ---------------------------------------------------------------------------
// Accent mark drawing helpers
// ---------------------------------------------------------------------------
function drawAcute(path, cx, baseTop) {
  const y = baseTop + 60;
  path.moveTo(cx + 10, y + 120);
  path.lineTo(cx + 50, y + 120);
  path.lineTo(cx + 10, y);
  path.lineTo(cx - 15, y + 20);
  path.close();
}

function drawGrave(path, cx, baseTop) {
  const y = baseTop + 60;
  path.moveTo(cx - 10, y + 120);
  path.lineTo(cx - 50, y + 120);
  path.lineTo(cx - 10, y);
  path.lineTo(cx + 15, y + 20);
  path.close();
}

function drawCircumflex(path, cx, baseTop) {
  const y = baseTop + 60;
  path.moveTo(cx, y + 110);
  path.lineTo(cx + 60, y);
  path.lineTo(cx + 40, y);
  path.lineTo(cx, y + 70);
  path.lineTo(cx - 40, y);
  path.lineTo(cx - 60, y);
  path.close();
}

function drawDiaeresis(path, cx, baseTop) {
  const y = baseTop + 80;
  const dotR = 25;
  circle(path, cx - 45, y + dotR, dotR);
  circle(path, cx + 45, y + dotR, dotR);
}

function drawTilde(path, cx, baseTop) {
  const y = baseTop + 80;
  const w = 100, h = 30;
  path.moveTo(cx - w, y);
  path.bezierCurveTo(cx - w, y + h * 3, cx, y - h, cx + w, y + h * 2);
  path.lineTo(cx + w, y + h * 2 - 25);
  path.bezierCurveTo(cx, y - h - 25, cx - w, y + h * 3 - 25, cx - w, y - 25);
  path.close();
}

function drawRing(path, cx, baseTop) {
  const y = baseTop + 100;
  circleRing(path, cx, y, 50, 25);
}

function drawCedilla(path, cx, baseBottom) {
  const y = baseBottom;
  path.moveTo(cx + 10, y);
  path.lineTo(cx - 10, y);
  path.lineTo(cx - 5, y - 40);
  path.bezierCurveTo(cx + 30, y - 70, cx + 50, y - 110, cx - 10, y - 120);
  path.lineTo(cx - 10, y - 120 - 25);
  path.bezierCurveTo(cx + 80, y - 110, cx + 60, y - 50, cx + 15, y - 20);
  path.close();
}

function drawOgonek(path, cx, baseBottom) {
  const y = baseBottom;
  path.moveTo(cx + 10, y);
  path.bezierCurveTo(cx + 30, y - 20, cx + 50, y - 60, cx + 30, y - 90);
  path.bezierCurveTo(cx, y - 120, cx - 40, y - 80, cx - 20, y - 50);
  path.lineTo(cx - 20 + 25, y - 50 + 10);
  path.bezierCurveTo(cx - 30, y - 70, cx + 10, y - 90, cx + 20, y - 70);
  path.bezierCurveTo(cx + 35, y - 45, cx + 10, y - 10, cx - 10, y);
  path.close();
}

function drawMacron(path, cx, baseTop) {
  const y = baseTop + 70;
  bar(path, cx - 70, y, 140, 30);
}

function drawCaron(path, cx, baseTop) {
  const y = baseTop + 60;
  path.moveTo(cx, y);
  path.lineTo(cx + 60, y + 110);
  path.lineTo(cx + 40, y + 110);
  path.lineTo(cx, y + 40);
  path.lineTo(cx - 40, y + 110);
  path.lineTo(cx - 60, y + 110);
  path.close();
}

function drawDotAbove(path, cx, baseTop) {
  circle(path, cx, baseTop + 100, 25);
}

function drawStroke(path, cx, cy, w) {
  path.moveTo(cx - w * 0.4, cy - 40);
  path.lineTo(cx + w * 0.4, cy + 40);
  path.lineTo(cx + w * 0.4, cy + 40 + 30);
  path.lineTo(cx - w * 0.4, cy - 40 + 30);
  path.close();
}

// ---------------------------------------------------------------------------
// Missing Basic Latin symbol drawing functions (U+0023–007E)
// ---------------------------------------------------------------------------

function drawHash(path) {
  const w = 500;
  const h = CAP_HEIGHT;
  // Two vertical bars (slightly slanted)
  rect(path, 130, 30, S.thin, h - 60);
  rect(path, 300, 30, S.thin, h - 60);
  // Two horizontal bars
  bar(path, 30, h * 0.6, w - 60, S.thin);
  bar(path, 30, h * 0.35, w - 60, S.thin);
  return w;
}

function drawDollar(path) {
  const w = 480;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  const midY = h * 0.52;
  const cx = w / 2;
  // S shape (same as drawS from concepts but smaller)
  path.moveTo(w - 50, h * 0.82);
  path.bezierCurveTo(w * 0.65, h + 10, 20, h + 10, 20, h * 0.68);
  path.bezierCurveTo(20, midY + 15, w - 20, midY + 15, w - 20, h * 0.3);
  path.bezierCurveTo(w - 20, -10, 20 + sw, -10, 50, h * 0.15);
  path.lineTo(50 + sw * 0.6, h * 0.15 + sw * 0.4);
  path.bezierCurveTo(20 + sw * 1.5, sw, w - 20 - sw, sw, w - 20 - sw, h * 0.3);
  path.bezierCurveTo(w - 20 - sw, midY, 20 + sw, midY, 20 + sw, h * 0.68);
  path.bezierCurveTo(20 + sw, h - sw, w * 0.55, h - sw, w - 50 - sw * 0.4, h * 0.82 - sw * 0.4);
  path.close();
  // Vertical bar through center
  rect(path, cx - S.thin / 2, -30, S.thin, h + 60);
  return w;
}

function drawPercent(path) {
  const w = 600;
  const h = CAP_HEIGHT;
  // Top-left circle
  circleRing(path, 130, h - 150, 80, S.sw * 0.7);
  // Bottom-right circle
  circleRing(path, w - 130, 150, 80, S.sw * 0.7);
  // Diagonal
  path.moveTo(w - 60, h);
  path.lineTo(w - 60 - S.sw, h);
  path.lineTo(60, 0);
  path.lineTo(60 + S.sw, 0);
  path.close();
  return w;
}

function drawAmpersand(path) {
  const w = 600;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  // Upper loop
  const topCy = h * 0.75;
  const topR = h * 0.22;
  circleRing(path, w * 0.35, topCy, topR, sw * 0.9);
  // Lower bowl
  const botCy = h * 0.3;
  const botRx = w * 0.3;
  const botRy = h * 0.28;
  ellipseRing(path, w * 0.35, botCy, botRx, botRy, sw);
  // Diagonal tail to the right
  path.moveTo(w * 0.5, h * 0.5);
  path.lineTo(w * 0.5 + sw, h * 0.5);
  path.lineTo(w - 20, 0);
  path.lineTo(w - 20 - sw, 0);
  path.close();
  return w;
}

function drawParenLeft(path) {
  const w = 280;
  const h = CAP_HEIGHT;
  const cy = h / 2;
  path.moveTo(w - 30, h + 50);
  path.bezierCurveTo(50, h * 0.7, 50, h * 0.3, w - 30, -50);
  path.lineTo(w - 30, -50 + S.sw);
  path.bezierCurveTo(50 + S.sw, h * 0.3, 50 + S.sw, h * 0.7, w - 30, h + 50 - S.sw);
  path.close();
  return w;
}

function drawParenRight(path) {
  const w = 280;
  const h = CAP_HEIGHT;
  path.moveTo(30, h + 50);
  path.bezierCurveTo(w - 50, h * 0.7, w - 50, h * 0.3, 30, -50);
  path.lineTo(30, -50 + S.sw);
  path.bezierCurveTo(w - 50 - S.sw, h * 0.3, w - 50 - S.sw, h * 0.7, 30, h + 50 - S.sw);
  path.close();
  return w;
}

function drawAsterisk(path) {
  const w = 400;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h * 0.75;
  const armLen = 100;
  const armW = 20;
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const px = -dy * armW;
    const py = dx * armW;
    path.moveTo(cx + px, cy + py);
    path.lineTo(cx - px, cy - py);
    path.lineTo(cx + dx * armLen - px, cy + dy * armLen - py);
    path.lineTo(cx + dx * armLen + px, cy + dy * armLen + py);
    path.close();
  }
  return w;
}

function drawPlus(path) {
  const w = 500;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  const armLen = 150;
  bar(path, cx - armLen, cy - S.thin / 2, armLen * 2, S.thin);
  stem(path, cx - S.thin / 2, cy - armLen, S.thin, armLen * 2);
  return w;
}

function drawSlash(path) {
  const w = 350;
  const h = CAP_HEIGHT;
  path.moveTo(w - 20, h + 50);
  path.lineTo(w - 20 - S.sw, h + 50);
  path.lineTo(20, -50);
  path.lineTo(20 + S.sw, -50);
  path.close();
  return w;
}

function drawLessThan(path) {
  const w = 480;
  const h = CAP_HEIGHT;
  const cy = h / 2;
  path.moveTo(w - 30, h * 0.8);
  path.lineTo(40, cy + S.thin / 2);
  path.lineTo(40, cy - S.thin / 2);
  path.lineTo(w - 30, h * 0.2);
  path.lineTo(w - 30, h * 0.2 + S.sw);
  path.lineTo(40 + S.sw * 2.5, cy);
  path.lineTo(w - 30, h * 0.8 - S.sw);
  path.close();
  return w;
}

function drawEquals(path) {
  const w = 500;
  const h = CAP_HEIGHT;
  bar(path, 40, h * 0.6, w - 80, S.thin);
  bar(path, 40, h * 0.35, w - 80, S.thin);
  return w;
}

function drawGreaterThan(path) {
  const w = 480;
  const h = CAP_HEIGHT;
  const cy = h / 2;
  path.moveTo(30, h * 0.8);
  path.lineTo(w - 40, cy + S.thin / 2);
  path.lineTo(w - 40, cy - S.thin / 2);
  path.lineTo(30, h * 0.2);
  path.lineTo(30, h * 0.2 + S.sw);
  path.lineTo(w - 40 - S.sw * 2.5, cy);
  path.lineTo(30, h * 0.8 - S.sw);
  path.close();
  return w;
}

function drawAt(path) {
  const w = 700;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  const rx = cx - 20;
  const ry = cy - 10;
  // Outer ring
  ellipseRing(path, cx, cy, rx, ry, S.sw);
  // Inner 'a' shape - small ellipse
  const irx = rx * 0.35;
  const iry = ry * 0.4;
  ellipseRing(path, cx + rx * 0.15, cy, irx, iry, S.sw * 0.7);
  // Connecting stem on right of inner 'a'. `rectReverse`, not `stem`: this one
  // sits inside the outer ring's counter, and a `rect()` there winds to zero
  // and renders as a white slit, taking the inner counter out with it (#345).
  rectReverse(path, cx + rx * 0.15 + irx - S.sw * 0.7, cy - iry, S.sw * 0.7, iry * 2);
  return w;
}

function drawBracketLeft(path) {
  const w = 280;
  const h = CAP_HEIGHT;
  stem(path, 40, -50, S.sw, h + 100);
  bar(path, 40, h + 50 - S.thin, w - 80, S.thin);
  bar(path, 40, -50, w - 80, S.thin);
  return w;
}

function drawBackslash(path) {
  const w = 350;
  const h = CAP_HEIGHT;
  path.moveTo(20, h + 50);
  path.lineTo(20 + S.sw, h + 50);
  path.lineTo(w - 20, -50);
  path.lineTo(w - 20 - S.sw, -50);
  path.close();
  return w;
}

function drawBracketRight(path) {
  const w = 280;
  const h = CAP_HEIGHT;
  stem(path, w - 40 - S.sw, -50, S.sw, h + 100);
  bar(path, 40, h + 50 - S.thin, w - 80, S.thin);
  bar(path, 40, -50, w - 80, S.thin);
  return w;
}

function drawCircumflexStandalone(path) {
  const w = 400;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const y = h * 0.75;
  path.moveTo(cx, y + 120);
  path.lineTo(cx + 80, y);
  path.lineTo(cx + 55, y);
  path.lineTo(cx, y + 75);
  path.lineTo(cx - 55, y);
  path.lineTo(cx - 80, y);
  path.close();
  return w;
}

function drawUnderscore(path) {
  const w = 500;
  bar(path, 0, -S.thin - 30, w, S.thin);
  return w;
}

function drawGraveAccent(path) {
  const w = 300;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const y = h * 0.75;
  path.moveTo(cx - 20, y + 120);
  path.lineTo(cx - 60, y + 120);
  path.lineTo(cx - 20, y);
  path.lineTo(cx + 10, y + 20);
  path.close();
  return w;
}

function drawBraceLeft(path) {
  const w = 320;
  const h = CAP_HEIGHT;
  const cy = h / 2;
  const sw = S.sw * 0.8;
  // Top curve
  path.moveTo(w - 40, h + 50);
  path.bezierCurveTo(w * 0.4, h + 50, w * 0.5, cy + 60, 40, cy);
  path.lineTo(40, cy);
  // Bottom curve
  path.bezierCurveTo(w * 0.5, cy - 60, w * 0.4, -50, w - 40, -50);
  path.lineTo(w - 40, -50 + sw);
  path.bezierCurveTo(w * 0.5, -50 + sw, w * 0.55, cy - 40, 40 + sw * 1.5, cy);
  path.bezierCurveTo(w * 0.55, cy + 40, w * 0.5, h + 50 - sw, w - 40, h + 50 - sw);
  path.close();
  return w;
}

function drawPipe(path) {
  const w = 200;
  const h = CAP_HEIGHT;
  stem(path, (w - S.thin) / 2, -50, S.thin, h + 100);
  return w;
}

function drawBraceRight(path) {
  const w = 320;
  const h = CAP_HEIGHT;
  const cy = h / 2;
  const sw = S.sw * 0.8;
  path.moveTo(40, h + 50);
  path.bezierCurveTo(w * 0.6, h + 50, w * 0.5, cy + 60, w - 40, cy);
  path.bezierCurveTo(w * 0.5, cy - 60, w * 0.6, -50, 40, -50);
  path.lineTo(40, -50 + sw);
  path.bezierCurveTo(w * 0.5, -50 + sw, w * 0.45, cy - 40, w - 40 - sw * 1.5, cy);
  path.bezierCurveTo(w * 0.45, cy + 40, w * 0.5, h + 50 - sw, 40, h + 50 - sw);
  path.close();
  return w;
}

function drawTildeStandalone(path) {
  const w = 500;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h * 0.5;
  const amp = 50;
  path.moveTo(40, cy);
  path.bezierCurveTo(40, cy + amp * 3, cx, cy - amp, w - 40, cy + amp * 2);
  path.lineTo(w - 40, cy + amp * 2 - S.thin);
  path.bezierCurveTo(cx, cy - amp - S.thin, 40, cy + amp * 3 - S.thin, 40, cy - S.thin);
  path.close();
  return w;
}

// ---------------------------------------------------------------------------
// Uppercase letter draw functions needed for accented composites
// We need to re-implement them here since we're building from scratch
// ---------------------------------------------------------------------------

// We'll load the existing font and copy existing glyph paths
// For accented characters, we draw the base letter + accent overlay

// ---------------------------------------------------------------------------
// Latin-1 Supplement and special symbol drawing
// ---------------------------------------------------------------------------

function drawInvertedExclamation(path) {
  const w = 200;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const dotR = sw * 0.55;
  // Dot at top
  circle(path, cx, h - dotR, dotR);
  // Stem going down (tapers)
  path.moveTo(cx - sw / 2, 0);
  path.lineTo(cx + sw / 2, 0);
  path.lineTo(cx + sw * 0.3, h - dotR * 2.5);
  path.lineTo(cx - sw * 0.3, h - dotR * 2.5);
  path.close();
  return w;
}

function drawCent(path) {
  const w = 440;
  const h = X_HEIGHT;
  const cx = w / 2 + 10;
  const cy = h / 2;
  // c shape
  path.moveTo(w - 15, h * 0.78);
  path.bezierCurveTo(w * 0.7, h + 5, cx * 0.4, h + 5, 10, cy);
  path.bezierCurveTo(cx * 0.4, -5, w * 0.7, -5, w - 15, h * 0.22);
  path.lineTo(w - 15, h * 0.22 + S.sw);
  path.bezierCurveTo(w * 0.6, S.sw, cx * 0.55, S.sw, 10 + S.sw, cy);
  path.bezierCurveTo(cx * 0.55, h - S.sw, w * 0.6, h - S.sw, w - 15, h * 0.78 - S.sw);
  path.close();
  // Vertical bar
  rect(path, cx - S.thin / 2, -30, S.thin, h + 60);
  return w;
}

function drawPound(path) {
  const w = 500;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  // Like an f with a bottom bar
  stem(path, 40, 0, sw, h - 100);
  path.moveTo(40, h - 100);
  path.bezierCurveTo(40, h + 10, w - 20, h + 10, w - 40, h * 0.82);
  path.lineTo(w - 40 - sw, h * 0.84);
  path.bezierCurveTo(w - 40, h - sw, 40 + sw, h - sw, 40 + sw, h - 100);
  path.close();
  // Crossbar
  bar(path, 10, h * 0.45, w * 0.7, S.thin);
  // Bottom bar
  bar(path, 10, 0, w - 30, S.thin);
  return w;
}

function drawCurrency(path) {
  const w = 500;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  const r = 120;
  circleRing(path, cx, cy, r, S.sw * 0.8);
  // Four diagonal lines from circle
  const diags = [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4];
  for (const a of diags) {
    const x1 = cx + r * Math.cos(a);
    const y1 = cy + r * Math.sin(a);
    const x2 = cx + (r + 80) * Math.cos(a);
    const y2 = cy + (r + 80) * Math.sin(a);
    const px = -Math.sin(a) * 15;
    const py = Math.cos(a) * 15;
    path.moveTo(x1 + px, y1 + py);
    path.lineTo(x1 - px, y1 - py);
    path.lineTo(x2 - px, y2 - py);
    path.lineTo(x2 + px, y2 + py);
    path.close();
  }
  return w;
}

function drawYen(path) {
  const w = 560;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const junctionY = h * 0.45;
  stem(path, cx - sw / 2, 0, sw, junctionY);
  path.moveTo(cx - sw / 2, junctionY);
  path.lineTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(cx, junctionY + sw * 0.5);
  path.close();
  path.moveTo(cx + sw / 2, junctionY);
  path.lineTo(w, h);
  path.lineTo(w - sw, h);
  path.lineTo(cx, junctionY + sw * 0.5);
  path.close();
  // Two horizontal bars
  bar(path, cx - 130, h * 0.35, 260, S.thin * 0.7);
  bar(path, cx - 130, h * 0.25, 260, S.thin * 0.7);
  return w;
}

function drawBrokenBar(path) {
  const w = 200;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const gap = 60;
  const cy = h / 2;
  stem(path, cx - S.thin / 2, cy + gap / 2, S.thin, h / 2 + 50 - gap / 2);
  stem(path, cx - S.thin / 2, -50, S.thin, h / 2 + 50 - gap / 2);
  return w;
}

function drawSection(path) {
  const w = 450;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  // Two S-curves stacked
  const midY = h * 0.5;
  // Top S
  path.moveTo(w - 40, h * 0.88);
  path.bezierCurveTo(w * 0.6, h + 5, 20, h + 5, 20, h * 0.72);
  path.bezierCurveTo(20, midY + 20, w - 20, midY + 20, w - 20, midY);
  path.lineTo(w - 20 - sw, midY);
  path.bezierCurveTo(w - 20 - sw, midY + 10, 20 + sw, midY + 10, 20 + sw, h * 0.72);
  path.bezierCurveTo(20 + sw, h - sw, w * 0.5, h - sw, w - 40 - sw * 0.4, h * 0.88 - sw * 0.4);
  path.close();
  // Bottom S (mirrored)
  path.moveTo(40, h * 0.12);
  path.bezierCurveTo(w * 0.4, -5, w - 20, -5, w - 20, h * 0.28);
  path.bezierCurveTo(w - 20, midY - 20, 20, midY - 20, 20, midY);
  path.lineTo(20 + sw, midY);
  path.bezierCurveTo(20 + sw, midY - 10, w - 20 - sw, midY - 10, w - 20 - sw, h * 0.28);
  path.bezierCurveTo(w - 20 - sw, sw, w * 0.5, sw, 40 + sw * 0.4, h * 0.12 + sw * 0.4);
  path.close();
  return w;
}

function drawCopyright(path) {
  const w = 650;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(cx, cy) - 10;
  circleRing(path, cx, cy, r, S.sw * 0.7);
  // Inner C
  const ir = r * 0.5;
  path.moveTo(cx + ir * 0.7, cy + ir * 0.7);
  path.bezierCurveTo(cx + ir * 0.2, cy + ir, cx - ir, cy + ir, cx - ir, cy);
  path.bezierCurveTo(cx - ir, cy - ir, cx + ir * 0.2, cy - ir, cx + ir * 0.7, cy - ir * 0.7);
  path.lineTo(cx + ir * 0.7, cy - ir * 0.7 + S.sw * 0.6);
  path.bezierCurveTo(cx + ir * 0.1, cy - ir + S.sw * 0.6, cx - ir + S.sw * 0.6, cy - ir + S.sw * 0.6, cx - ir + S.sw * 0.6, cy);
  path.bezierCurveTo(cx - ir + S.sw * 0.6, cy + ir - S.sw * 0.6, cx + ir * 0.1, cy + ir - S.sw * 0.6, cx + ir * 0.7, cy + ir * 0.7 - S.sw * 0.6);
  path.close();
  return w;
}

function drawRegistered(path) {
  const w = 650;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(cx, cy) - 10;
  circleRing(path, cx, cy, r, S.sw * 0.7);
  // Inner R
  const sw2 = S.sw * 0.55;
  const rh = r * 1.2;
  const ry2 = cy - rh / 2;
  const midRY = ry2 + rh * 0.48;
  stem(path, cx - r * 0.4, ry2, sw2, rh);
  // Bowl
  path.moveTo(cx - r * 0.4 + sw2, ry2 + rh);
  path.lineTo(cx + r * 0.1, ry2 + rh);
  path.bezierCurveTo(cx + r * 0.5, ry2 + rh, cx + r * 0.5, midRY, cx + r * 0.1, midRY);
  path.lineTo(cx - r * 0.4 + sw2, midRY);
  path.close();
  // Bowl cutout
  path.moveTo(cx - r * 0.4 + sw2, ry2 + rh - sw2);
  path.lineTo(cx + r * 0.05, ry2 + rh - sw2);
  path.bezierCurveTo(cx + r * 0.4, ry2 + rh - sw2, cx + r * 0.4, midRY + sw2, cx + r * 0.05, midRY + sw2);
  path.lineTo(cx - r * 0.4 + sw2, midRY + sw2);
  path.close();
  // Leg
  path.moveTo(cx, midRY);
  path.lineTo(cx + sw2, midRY);
  path.lineTo(cx + r * 0.4, ry2);
  path.lineTo(cx + r * 0.4 - sw2, ry2);
  path.close();
  return w;
}

function drawDegree(path) {
  const w = 350;
  const h = CAP_HEIGHT;
  circleRing(path, w / 2, h - 80, 80, S.sw * 0.7);
  return w;
}

function drawPlusMinus(path) {
  const w = 500;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const topCy = h * 0.65;
  // Plus
  bar(path, cx - 150, topCy - S.thin / 2, 300, S.thin);
  stem(path, cx - S.thin / 2, topCy - 150, S.thin, 300);
  // Bottom bar (minus)
  bar(path, cx - 150, h * 0.15, 300, S.thin);
  return w;
}

function drawMicro(path) {
  // µ - like u with a descending left stem
  const w = 500;
  const sw = S.sw;
  const h = X_HEIGHT;
  const hookR = h * 0.35;
  stem(path, 0, S.descY, sw, h - S.descY);
  stem(path, w - sw, 0, sw, h);
  path.moveTo(0, hookR);
  path.bezierCurveTo(0, -10, w - sw, -10, w - sw, hookR);
  path.lineTo(w - sw, hookR);
  path.bezierCurveTo(w - sw, sw, sw, sw, sw, hookR);
  path.close();
  return w;
}

function drawPilcrow(path) {
  const w = 450;
  const h = CAP_HEIGHT;
  const sw = S.sw * 0.7;
  // Vertical bars
  stem(path, 200, -100, sw, h + 100);
  stem(path, 300, -100, sw, h + 100);
  // Bowl on left
  path.moveTo(200, h);
  path.lineTo(150, h);
  path.bezierCurveTo(-30, h, -30, h * 0.45, 150, h * 0.45);
  path.lineTo(200, h * 0.45);
  path.close();
  // Cutout
  path.moveTo(200, h - sw);
  path.lineTo(160, h - sw);
  path.bezierCurveTo(sw, h - sw, sw, h * 0.45 + sw, 160, h * 0.45 + sw);
  path.lineTo(200, h * 0.45 + sw);
  path.close();
  return w;
}

function drawMiddleDot(path) {
  const w = 200;
  const h = X_HEIGHT;
  circle(path, w / 2, h / 2, S.sw * 0.45);
  return w;
}

function drawInvertedQuestion(path) {
  const w = 450;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const dotR = sw * 0.55;
  // Dot at bottom (inverted ? so dot is near the top visually, but in the inverted version it's at bottom)
  circle(path, cx, h - dotR, dotR);
  // Stem
  stem(path, cx - sw / 2, h * 0.75 - dotR * 2.5, sw, h * 0.25);
  // Curve going down
  path.moveTo(cx + sw / 2, h * 0.75 - dotR * 2.5);
  path.bezierCurveTo(cx * 1.5, h * 0.65, w - 10, h * 0.45, w - 10, h * 0.25);
  path.bezierCurveTo(w - 10, -10, 10, -10, 10, h * 0.28);
  path.bezierCurveTo(10, h * 0.55, cx - sw, h * 0.65, cx - sw / 2, h * 0.75 - dotR * 2.5);
  path.close();
  // Counter. Wound in the opposite direction to the outer curve above, so the
  // nonzero fill rule cuts it out instead of filling it in (#275).
  path.moveTo(cx - sw * 0.3, h * 0.7 - dotR * 2.5);
  path.bezierCurveTo(cx - sw * 0.5, h * 0.58, 10 + sw, h * 0.5, 10 + sw, h * 0.28);
  path.bezierCurveTo(10 + sw, sw, w - 10 - sw, sw, w - 10 - sw, h * 0.25);
  path.bezierCurveTo(w - 10 - sw, h * 0.42, cx * 1.4, h * 0.6, cx + sw * 0.3, h * 0.7 - dotR * 2.5);
  path.close();
  return w;
}

function drawMultiply(path) {
  const w = 500;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  const len = 140;
  const hw = S.thin / 2;
  // X shape
  for (const angle of [Math.PI / 4, 3 * Math.PI / 4]) {
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;
    const px = -Math.sin(angle) * hw;
    const py = Math.cos(angle) * hw;
    path.moveTo(cx - dx + px, cy - dy + py);
    path.lineTo(cx - dx - px, cy - dy - py);
    path.lineTo(cx + dx - px, cy + dy - py);
    path.lineTo(cx + dx + px, cy + dy + py);
    path.close();
  }
  return w;
}

function drawDivide(path) {
  const w = 500;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  bar(path, 40, cy - S.thin / 2, w - 80, S.thin);
  circle(path, cx, cy + 130, S.sw * 0.45);
  circle(path, cx, cy - 130, S.sw * 0.45);
  return w;
}

// ---------------------------------------------------------------------------
// Typographic symbols
// ---------------------------------------------------------------------------

function drawEnDash(path) {
  const w = 450;
  bar(path, 20, X_HEIGHT * 0.45, w - 40, S.thin);
  return w;
}

function drawEmDash(path) {
  const w = 700;
  bar(path, 20, X_HEIGHT * 0.45, w - 40, S.thin);
  return w;
}

function drawLeftSingleQuote(path) {
  const w = 180;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const dotR = S.sw * 0.5;
  path.moveTo(cx, h - dotR * 4.5);
  path.lineTo(cx + dotR, h - dotR * 2);
  path.lineTo(cx + dotR * 0.3, h);
  path.lineTo(cx - dotR * 0.3, h);
  path.lineTo(cx - dotR, h - dotR * 2);
  path.close();
  return w;
}

function drawRightSingleQuote(path) {
  const w = 180;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const dotR = S.sw * 0.5;
  path.moveTo(cx, h);
  path.lineTo(cx + dotR, h - dotR * 2);
  path.lineTo(cx + dotR * 0.3, h - dotR * 4.5);
  path.lineTo(cx - dotR * 0.3, h - dotR * 4.5);
  path.lineTo(cx - dotR, h - dotR * 2);
  path.close();
  return w;
}

function drawLeftDoubleQuote(path) {
  const w = 320;
  const h = CAP_HEIGHT;
  const dotR = S.sw * 0.4;
  const gap = dotR * 3.5;
  for (const cx of [w / 2 - gap / 2, w / 2 + gap / 2]) {
    path.moveTo(cx, h - dotR * 4);
    path.lineTo(cx + dotR, h - dotR * 2);
    path.lineTo(cx + dotR * 0.3, h);
    path.lineTo(cx - dotR * 0.3, h);
    path.lineTo(cx - dotR, h - dotR * 2);
    path.close();
  }
  return w;
}

function drawRightDoubleQuote(path) {
  const w = 320;
  const h = CAP_HEIGHT;
  const dotR = S.sw * 0.4;
  const gap = dotR * 3.5;
  for (const cx of [w / 2 - gap / 2, w / 2 + gap / 2]) {
    path.moveTo(cx, h);
    path.lineTo(cx + dotR, h - dotR * 2);
    path.lineTo(cx + dotR * 0.3, h - dotR * 4);
    path.lineTo(cx - dotR * 0.3, h - dotR * 4);
    path.lineTo(cx - dotR, h - dotR * 2);
    path.close();
  }
  return w;
}

function drawBullet(path) {
  const w = 300;
  const cy = X_HEIGHT * 0.55;
  circle(path, w / 2, cy, 70);
  return w;
}

function drawEllipsis(path) {
  const w = 500;
  const dotR = S.sw * 0.45;
  circle(path, 70, dotR, dotR);
  circle(path, w / 2, dotR, dotR);
  circle(path, w - 70, dotR, dotR);
  return w;
}

function drawPrime(path) {
  const w = 200;
  const h = CAP_HEIGHT;
  path.moveTo(w / 2 - 15, h);
  path.lineTo(w / 2 + 15, h);
  path.lineTo(w / 2 + 35, h * 0.55);
  path.lineTo(w / 2 + 5, h * 0.55);
  path.close();
  return w;
}

function drawDoublePrime(path) {
  const w = 300;
  const h = CAP_HEIGHT;
  for (const dx of [-40, 40]) {
    const cx = w / 2 + dx;
    path.moveTo(cx - 15, h);
    path.lineTo(cx + 15, h);
    path.lineTo(cx + 35, h * 0.55);
    path.lineTo(cx + 5, h * 0.55);
    path.close();
  }
  return w;
}

function drawTrademark(path) {
  const w = 600;
  const h = CAP_HEIGHT;
  const sw2 = S.sw * 0.45;
  const top = h;
  const bot = h * 0.55;
  const mid = (top + bot) / 2;
  // T
  stem(path, 40 + (100 - sw2) / 2, bot, sw2, top - bot);
  bar(path, 40, top - sw2, 100, sw2);
  // M
  stem(path, 180, bot, sw2, top - bot);
  stem(path, 380, bot, sw2, top - bot);
  path.moveTo(180, top);
  path.lineTo(180 + sw2, top);
  path.lineTo(280, mid);
  path.lineTo(280 - sw2 / 2, mid);
  path.close();
  path.moveTo(380, top);
  path.lineTo(380 + sw2, top);
  path.lineTo(280, mid);
  path.lineTo(280 + sw2 / 2, mid);
  path.close();
  return w;
}

// ---------------------------------------------------------------------------
// Currency symbols
// ---------------------------------------------------------------------------

function drawEuro(path) {
  const w = 550;
  const h = CAP_HEIGHT;
  const cx = w / 2 + 30;
  const cy = h / 2;
  // C shape
  path.moveTo(w - 20, h * 0.82);
  path.bezierCurveTo(w * 0.65, h + 10, cx * 0.3, h + 10, 50, cy);
  path.bezierCurveTo(cx * 0.3, -10, w * 0.65, -10, w - 20, h * 0.18);
  path.lineTo(w - 20, h * 0.18 + S.sw);
  path.bezierCurveTo(w * 0.6, S.sw, cx * 0.45, S.sw, 50 + S.sw, cy);
  path.bezierCurveTo(cx * 0.45, h - S.sw, w * 0.6, h - S.sw, w - 20, h * 0.82 - S.sw);
  path.close();
  // Two horizontal bars
  bar(path, 10, h * 0.55, w * 0.55, S.thin * 0.7);
  bar(path, 10, h * 0.4, w * 0.55, S.thin * 0.7);
  return w;
}

function drawColonSign(path) {
  // ₡ - C with two horizontal bars (Costa Rican Colón)
  const w = 520;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  // C shape
  path.moveTo(w - 30, h * 0.82);
  path.bezierCurveTo(w * 0.7, h + 10, cx * 0.3, h + 10, 10, cy);
  path.bezierCurveTo(cx * 0.3, -10, w * 0.7, -10, w - 30, h * 0.18);
  path.lineTo(w - 30, h * 0.18 + S.sw);
  path.bezierCurveTo(w * 0.65, S.sw, cx * 0.5, S.sw, 10 + S.sw, cy);
  path.bezierCurveTo(cx * 0.5, h - S.sw, w * 0.65, h - S.sw, w - 30, h * 0.82 - S.sw);
  path.close();
  // Vertical bar
  rect(path, cx - S.thin / 2, -30, S.thin, h + 60);
  return w;
}

function drawFranc(path) {
  // ₣ - F with an extra horizontal bar
  const w = 480;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  stem(path, 0, 0, sw, h);
  bar(path, 0, h - S.thin, w, S.thin);
  bar(path, 0, h * 0.55, w * 0.75, S.thin);
  bar(path, -20, h * 0.35, w * 0.6, S.thin);
  return w;
}

function drawLira(path) {
  // ₤ - L with two horizontal bars
  const w = 480;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  stem(path, 0, 0, sw, h);
  bar(path, 0, 0, w, S.thin);
  bar(path, -10, h * 0.55, w * 0.5, S.thin * 0.7);
  bar(path, -10, h * 0.38, w * 0.5, S.thin * 0.7);
  return w;
}

function drawPeseta(path) {
  // ₧ - Pts ligature (simplified as P with horizontal bars)
  const w = 600;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  const midY = h * 0.45;
  stem(path, 0, 0, sw, h);
  path.moveTo(sw, h);
  path.lineTo(w * 0.45, h);
  path.bezierCurveTo(w * 0.8, h, w * 0.8, midY, w * 0.45, midY);
  path.lineTo(sw, midY);
  path.close();
  // Wound against the bowl above, so the nonzero rule cuts it (#277).
  path.moveTo(sw, midY + S.thin);
  path.lineTo(w * 0.4, midY + S.thin);
  path.bezierCurveTo(w * 0.7, midY + S.thin, w * 0.7, h - S.thin, w * 0.4, h - S.thin);
  path.lineTo(sw, h - S.thin);
  path.close();
  // Extra bar
  bar(path, -10, h * 0.28, w * 0.6, S.thin * 0.7);
  return w;
}

function drawShekel(path) {
  // ₪ - New Shekel
  const w = 550;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  // Left half: reversed C shape going down
  stem(path, 30, 0, sw, h);
  bar(path, 30, h - S.thin, w * 0.4, S.thin);
  // Right half
  stem(path, w - 30 - sw, 0, sw, h);
  bar(path, w * 0.6, 0, w * 0.4 - 30, S.thin);
  return w;
}

function drawECU(path) {
  // ₠ - European Currency Unit (CE ligature)
  const w = 580;
  const h = CAP_HEIGHT;
  const cx = w * 0.35;
  const cy = h / 2;
  // C shape
  path.moveTo(w * 0.5, h * 0.82);
  path.bezierCurveTo(w * 0.35, h + 10, cx * 0.3, h + 10, 10, cy);
  path.bezierCurveTo(cx * 0.3, -10, w * 0.35, -10, w * 0.5, h * 0.18);
  path.lineTo(w * 0.5, h * 0.18 + S.sw);
  path.bezierCurveTo(w * 0.3, S.sw, cx * 0.5, S.sw, 10 + S.sw, cy);
  path.bezierCurveTo(cx * 0.5, h - S.sw, w * 0.3, h - S.sw, w * 0.5, h * 0.82 - S.sw);
  path.close();
  // E bars
  stem(path, w * 0.45, 0, S.sw, h);
  bar(path, w * 0.45, h - S.thin, w * 0.55, S.thin);
  bar(path, w * 0.45, h * 0.48, w * 0.4, S.thin);
  bar(path, w * 0.45, 0, w * 0.55, S.thin);
  return w;
}

// ---------------------------------------------------------------------------
// Math symbols
// ---------------------------------------------------------------------------

function drawPartialDiff(path) {
  // ∂
  const w = 480;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const bowlCy = h * 0.35;
  const bowlRx = cx - 15;
  const bowlRy = h * 0.3;
  ellipseRing(path, cx, bowlCy, bowlRx, bowlRy, S.sw);
  // Tail going up right
  path.moveTo(w - 15, bowlCy + bowlRy * 0.5);
  path.bezierCurveTo(w - 5, h * 0.8, w * 0.4, h + 10, w * 0.25, h * 0.8);
  path.lineTo(w * 0.25 + S.sw * 0.5, h * 0.8 - S.sw * 0.3);
  path.bezierCurveTo(w * 0.45, h - S.sw, w - 5 - S.sw, h * 0.75, w - 15 - S.sw, bowlCy + bowlRy * 0.5);
  path.close();
  return w;
}

function drawDelta(path) {
  // ∆
  const w = 580;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  path.moveTo(cx, h);
  path.lineTo(w - 20, 0);
  path.lineTo(20, 0);
  path.close();
  // Wound against the outer triangle, so the nonzero rule cuts it (#277).
  path.moveTo(cx, h - S.sw * 2);
  path.lineTo(20 + S.sw * 1.5, S.thin);
  path.lineTo(w - 20 - S.sw * 1.5, S.thin);
  path.close();
  return w;
}

function drawProduct(path) {
  // ∏
  const w = 580;
  const h = CAP_HEIGHT;
  stem(path, 20, -50, S.sw, h + 50);
  stem(path, w - 20 - S.sw, -50, S.sw, h + 50);
  bar(path, 20, h - S.thin, w - 40, S.thin);
  return w;
}

function drawSummation(path) {
  // ∑
  const w = 530;
  const h = CAP_HEIGHT;
  bar(path, 20, h - S.thin, w - 40, S.thin);
  bar(path, 20, 0, w - 40, S.thin);
  // Diagonal zig-zag
  const midY = h / 2;
  path.moveTo(20, h - S.thin);
  path.lineTo(20 + S.sw, h - S.thin);
  path.lineTo(w / 2 + S.sw / 2, midY);
  path.lineTo(20 + S.sw, S.thin);
  path.lineTo(20, S.thin);
  path.lineTo(w / 2 - S.sw / 2, midY);
  path.close();
  return w;
}

function drawSquareRoot(path) {
  // √
  const w = 500;
  const h = CAP_HEIGHT;
  path.moveTo(0, h * 0.4);
  path.lineTo(S.sw, h * 0.4);
  path.lineTo(w * 0.3, 0);
  path.lineTo(w * 0.3 + S.sw, 0);
  path.lineTo(w * 0.3 + S.sw, S.thin);
  path.lineTo(w, h);
  path.lineTo(w, h + 30);
  path.lineTo(w - S.sw, h + 30);
  path.close();
  return w;
}

function drawInfinity(path) {
  // ∞
  const w = 600;
  const h = CAP_HEIGHT;
  const cy = h / 2;
  const r = 120;
  const cx1 = w * 0.3;
  const cx2 = w * 0.7;
  // Left loop
  circleRing(path, cx1, cy, r, S.sw);
  // Right loop
  circleRing(path, cx2, cy, r, S.sw);
  return w;
}

function drawApproxEqual(path) {
  // ≈
  const w = 500;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const amp = 35;
  for (const dy of [h * 0.6, h * 0.35]) {
    path.moveTo(40, dy);
    path.bezierCurveTo(40, dy + amp * 3, cx, dy - amp, w - 40, dy + amp * 2);
    path.lineTo(w - 40, dy + amp * 2 - S.thin);
    path.bezierCurveTo(cx, dy - amp - S.thin, 40, dy + amp * 3 - S.thin, 40, dy - S.thin);
    path.close();
  }
  return w;
}

function drawNotEqual(path) {
  // ≠
  const w = 500;
  const h = CAP_HEIGHT;
  bar(path, 40, h * 0.6, w - 80, S.thin);
  bar(path, 40, h * 0.35, w - 80, S.thin);
  // Diagonal slash
  path.moveTo(w * 0.65, h * 0.8);
  path.lineTo(w * 0.65 + S.thin, h * 0.8);
  path.lineTo(w * 0.35, h * 0.15);
  path.lineTo(w * 0.35 - S.thin, h * 0.15);
  path.close();
  return w;
}

function drawLessEqual(path) {
  // ≤
  const w = 480;
  const h = CAP_HEIGHT;
  const topCy = h * 0.6;
  path.moveTo(w - 30, h * 0.9);
  path.lineTo(40, topCy + S.thin / 2);
  path.lineTo(40, topCy - S.thin / 2);
  path.lineTo(w - 30, h * 0.35);
  path.lineTo(w - 30, h * 0.35 + S.sw);
  path.lineTo(40 + S.sw * 2.5, topCy);
  path.lineTo(w - 30, h * 0.9 - S.sw);
  path.close();
  bar(path, 40, h * 0.12, w - 70, S.thin);
  return w;
}

function drawGreaterEqual(path) {
  // ≥
  const w = 480;
  const h = CAP_HEIGHT;
  const topCy = h * 0.6;
  path.moveTo(30, h * 0.9);
  path.lineTo(w - 40, topCy + S.thin / 2);
  path.lineTo(w - 40, topCy - S.thin / 2);
  path.lineTo(30, h * 0.35);
  path.lineTo(30, h * 0.35 + S.sw);
  path.lineTo(w - 40 - S.sw * 2.5, topCy);
  path.lineTo(30, h * 0.9 - S.sw);
  path.close();
  bar(path, 40, h * 0.12, w - 70, S.thin);
  return w;
}

// ---------------------------------------------------------------------------
// Superscript number drawing helpers
// ---------------------------------------------------------------------------

function drawSuperDigit(path, digitFn, cx) {
  const scale = 0.45;
  const y0 = CAP_HEIGHT * 0.55;
  const tempPath = new opentype.Path();
  const w = digitFn(tempPath, S);
  // Scale and translate the temp path commands into the real path
  for (const cmd of tempPath.commands) {
    const scaled = { type: cmd.type };
    if (cmd.x !== undefined) { scaled.x = (cmd.x - w / 2) * scale + cx; scaled.y = cmd.y * scale + y0; }
    if (cmd.x1 !== undefined) { scaled.x1 = (cmd.x1 - w / 2) * scale + cx; scaled.y1 = cmd.y1 * scale + y0; }
    if (cmd.x2 !== undefined) { scaled.x2 = (cmd.x2 - w / 2) * scale + cx; scaled.y2 = cmd.y2 * scale + y0; }
    path.commands.push(scaled);
  }
  return 280;
}

// Digit draw functions for superscripts (from generate-concepts.mjs concept D)
function digitDraw0(path, s) {
  const w = 520, h = DIGIT_HEIGHT, cx = w / 2, cy = h / 2;
  ellipseRing(path, cx, cy, cx - 10, cy - 5, s.sw);
  circle(path, cx, cy, s.sw * 0.5);
  return w;
}
function digitDraw0Slash(path, s) {
  const w = 520, h = DIGIT_HEIGHT, cx = w / 2, cy = h / 2;
  const rx = cx - 10, ry = cy - 5;
  ellipseRing(path, cx, cy, rx, ry, s.sw);
  const slashW = s.thin * 0.9;
  const inset = s.sw + 15;
  const x0 = cx - rx + inset + 20;
  const y0 = cy - ry + inset - 10;
  const x1 = cx + rx - inset - 20;
  const y1 = cy + ry - inset + 10;
  path.moveTo(x0, y0);
  path.lineTo(x0 + slashW, y0);
  path.lineTo(x1 + slashW, y1);
  path.lineTo(x1, y1);
  path.close();
  return w;
}
function digitDraw1(path, s) {
  const w = 320, sw = s.sw, h = DIGIT_HEIGHT;
  const sx = w * 0.45;
  stem(path, sx, 0, sw, h);
  bar(path, 10, 0, w - 20, s.thin);
  path.moveTo(sx, h - sw * 0.3);
  path.lineTo(sx - sw * 1.5, h - sw * 1.8);
  path.lineTo(sx - sw * 1.5, h);
  path.lineTo(sx, h);
  path.close();
  return w;
}
function digitDraw2(path, s) {
  const w = 500, sw = s.sw, h = DIGIT_HEIGHT;
  bar(path, 0, 0, w, s.thin);
  path.moveTo(0, s.thin);
  path.lineTo(sw * 0.5, s.thin + sw * 0.5);
  path.bezierCurveTo(w * 0.4, h * 0.45, w - sw, h * 0.5, w - sw, h * 0.72);
  path.bezierCurveTo(w - sw, h + 10, sw, h + 10, 10, h * 0.72);
  path.lineTo(10, h * 0.72 - sw * 0.5);
  path.bezierCurveTo(sw * 1.5, h - sw, w, h - sw, w, h * 0.72);
  path.bezierCurveTo(w, h * 0.55, w * 0.5, h * 0.5, sw, s.thin + sw * 0.8);
  path.close();
  return w;
}
function digitDraw3(path, s) {
  const w = 490, sw = s.sw, h = DIGIT_HEIGHT, midY = h * 0.5;
  path.moveTo(30, h * 0.85);
  path.bezierCurveTo(sw * 2, h + 10, w, h + 10, w - 10, h * 0.75);
  path.bezierCurveTo(w, midY + sw, w * 0.5, midY, w * 0.4, midY);
  path.lineTo(w * 0.4, midY + s.thin);
  path.bezierCurveTo(w * 0.5, midY + s.thin, w - sw, midY + sw, w - 10 - sw, h * 0.75);
  path.bezierCurveTo(w - sw, h - sw, sw * 3, h - sw, 30 + sw * 0.5, h * 0.85 - sw * 0.4);
  path.close();
  path.moveTo(w * 0.4, midY);
  path.bezierCurveTo(w * 0.55, midY, w + 10, midY - sw, w - 10, h * 0.25);
  path.bezierCurveTo(w, -10, sw * 2, -10, 30, h * 0.15);
  path.lineTo(30 + sw * 0.5, h * 0.15 + sw * 0.4);
  path.bezierCurveTo(sw * 3, sw, w - sw, sw, w - 10 - sw, h * 0.25);
  path.bezierCurveTo(w + 10 - sw, midY - sw * 2, w * 0.55, midY - s.thin, w * 0.4, midY - s.thin);
  path.close();
  return w;
}

function digitDraw4(path, s) {
  const w = 520, sw = s.sw, h = DIGIT_HEIGHT;
  const crossY = h * 0.35;
  stem(path, w - sw - 30, 0, sw, h);
  bar(path, 0, crossY, w, s.thin);
  path.moveTo(0, crossY + s.thin);
  path.lineTo(sw, crossY + s.thin);
  path.lineTo(w - sw - 30, h);
  path.lineTo(w - sw * 2 - 30, h);
  path.close();
  return w;
}
function digitDraw5(path, s) {
  const w = 500, sw = s.sw, h = DIGIT_HEIGHT;
  const midY = h * 0.52;
  bar(path, 10, h - s.thin, w - 20, s.thin);
  stem(path, 10, midY, sw, h - midY - s.thin);
  path.moveTo(10 + sw, midY + s.thin);
  path.lineTo(w * 0.5, midY + s.thin);
  path.bezierCurveTo(w + 10, midY + s.thin, w + 10, -5, w * 0.45, -5);
  path.lineTo(30, 0);
  path.lineTo(30, s.thin);
  path.lineTo(w * 0.45, s.thin);
  path.bezierCurveTo(w + 10 - sw, s.thin, w + 10 - sw, midY, w * 0.5, midY);
  path.lineTo(10 + sw, midY);
  path.close();
  return w;
}
function digitDraw6(path, s) {
  const w = 500, sw = s.sw, h = DIGIT_HEIGHT;
  const bowlCy = h * 0.3, bowlRy = h * 0.28;
  const bowlRx = (w - 20) / 2, cx = w / 2;
  ellipseRing(path, cx, bowlCy, bowlRx, bowlRy, sw);
  path.moveTo(15, bowlCy + bowlRy * 0.3);
  path.bezierCurveTo(5, h * 0.7, w * 0.3, h + 10, w - 30, h * 0.82);
  path.lineTo(w - 30 - sw * 0.5, h * 0.82 - sw * 0.5);
  path.bezierCurveTo(w * 0.35, h - sw, 5 + sw, h * 0.65, 15 + sw, bowlCy + bowlRy * 0.3);
  path.close();
  return w;
}
function digitDraw7(path, s) {
  const w = 500, sw = s.sw, h = DIGIT_HEIGHT;
  bar(path, 0, h - s.thin, w, s.thin);
  path.moveTo(w - 10, h);
  path.lineTo(w, h);
  path.lineTo(w * 0.35, 0);
  path.lineTo(w * 0.35 - sw, 0);
  path.close();
  return w;
}
function digitDraw8(path, s) {
  const w = 500, sw = s.sw, h = DIGIT_HEIGHT;
  const midY = h * 0.52, cx = w / 2;
  const topRy = (h - midY) / 2, topRx = (w - 30) / 2 - 10;
  ellipseRing(path, cx, midY + topRy, topRx, topRy, sw);
  const botRy = midY / 2, botRx = (w - 20) / 2;
  ellipseRing(path, cx, botRy, botRx, botRy, sw);
  return w;
}
function digitDraw9(path, s) {
  const w = 500, sw = s.sw, h = DIGIT_HEIGHT;
  const bowlCy = h * 0.7, bowlRy = h * 0.28;
  const bowlRx = (w - 20) / 2, cx = w / 2;
  ellipseRing(path, cx, bowlCy, bowlRx, bowlRy, sw);
  path.moveTo(w - 15, bowlCy - bowlRy * 0.3);
  path.bezierCurveTo(w - 5, h * 0.3, w * 0.7, -10, 30, h * 0.18);
  path.lineTo(30 + sw * 0.5, h * 0.18 + sw * 0.5);
  path.bezierCurveTo(w * 0.65, sw, w - 5 - sw, h * 0.35, w - 15 - sw, bowlCy - bowlRy * 0.3);
  path.close();
  return w;
}

const ALL_DIGIT_DRAW_FNS = [
  digitDraw0, digitDraw1, digitDraw2, digitDraw3, digitDraw4,
  digitDraw5, digitDraw6, digitDraw7, digitDraw8, digitDraw9,
];

// ---------------------------------------------------------------------------
// Fraction drawing helpers
// ---------------------------------------------------------------------------

function drawFraction(path, numFn, denFn) {
  const w = 500;
  const h = CAP_HEIGHT;
  const scale = 0.42;
  const numY = h * 0.55;
  const denY = -h * 0.05;
  // Diagonal bar
  path.moveTo(w * 0.65, h * 0.8);
  path.lineTo(w * 0.65 + S.thin * 0.7, h * 0.8);
  path.lineTo(w * 0.35, h * 0.05);
  path.lineTo(w * 0.35 - S.thin * 0.7, h * 0.05);
  path.close();
  // Numerator
  const tempNum = new opentype.Path();
  const nw = numFn(tempNum, S);
  for (const cmd of tempNum.commands) {
    const scaled = { type: cmd.type };
    if (cmd.x !== undefined) { scaled.x = (cmd.x - nw / 2) * scale + w * 0.25; scaled.y = cmd.y * scale + numY; }
    if (cmd.x1 !== undefined) { scaled.x1 = (cmd.x1 - nw / 2) * scale + w * 0.25; scaled.y1 = cmd.y1 * scale + numY; }
    if (cmd.x2 !== undefined) { scaled.x2 = (cmd.x2 - nw / 2) * scale + w * 0.25; scaled.y2 = cmd.y2 * scale + numY; }
    path.commands.push(scaled);
  }
  // Denominator
  const tempDen = new opentype.Path();
  const dw = denFn(tempDen, S);
  for (const cmd of tempDen.commands) {
    const scaled = { type: cmd.type };
    if (cmd.x !== undefined) { scaled.x = (cmd.x - dw / 2) * scale + w * 0.65; scaled.y = cmd.y * scale + denY; }
    if (cmd.x1 !== undefined) { scaled.x1 = (cmd.x1 - dw / 2) * scale + w * 0.65; scaled.y1 = cmd.y1 * scale + denY; }
    if (cmd.x2 !== undefined) { scaled.x2 = (cmd.x2 - dw / 2) * scale + w * 0.65; scaled.y2 = cmd.y2 * scale + denY; }
    path.commands.push(scaled);
  }
  return w;
}

// Latin-1 smallcaps/superscript indicators
function drawOrdFeminine(path) {
  // ª - small superscript 'a' with underline
  const w = 300;
  const h = CAP_HEIGHT;
  const scale = 0.4;
  const cx = w / 2;
  const y0 = h * 0.55;
  // Small 'a' bowl
  const r = 60;
  circleRing(path, cx, y0 + r + 20, r, S.sw * 0.6);
  stem(path, cx + r - S.sw * 0.6, y0, S.sw * 0.6, r * 2 + 20);
  // Underline
  bar(path, cx - 60, y0 - 10, 120, S.thin * 0.5);
  return w;
}

function drawOrdMasculine(path) {
  // º - small superscript 'o' with underline
  const w = 300;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const y0 = h * 0.55;
  const r = 60;
  circleRing(path, cx, y0 + r + 20, r, S.sw * 0.6);
  bar(path, cx - 60, y0 - 10, 120, S.thin * 0.5);
  return w;
}

function drawGuillemotLeft(path) {
  // «
  const w = 400;
  const h = CAP_HEIGHT;
  const cy = h * 0.4;
  const armH = 120;
  for (const dx of [0, 130]) {
    path.moveTo(60 + dx, cy);
    path.lineTo(160 + dx, cy + armH);
    path.lineTo(160 + dx, cy + armH - S.sw);
    path.lineTo(60 + S.sw + dx, cy);
    path.lineTo(160 + dx, cy - armH + S.sw);
    path.lineTo(160 + dx, cy - armH);
    path.close();
  }
  return w;
}

function drawGuillemotRight(path) {
  // »
  const w = 400;
  const h = CAP_HEIGHT;
  const cy = h * 0.4;
  const armH = 120;
  for (const dx of [0, 130]) {
    path.moveTo(w - 60 - dx, cy);
    path.lineTo(w - 160 - dx, cy + armH);
    path.lineTo(w - 160 - dx, cy + armH - S.sw);
    path.lineTo(w - 60 - S.sw - dx, cy);
    path.lineTo(w - 160 - dx, cy - armH + S.sw);
    path.lineTo(w - 160 - dx, cy - armH);
    path.close();
  }
  return w;
}

function drawNotSign(path) {
  // ¬
  const w = 450;
  const h = CAP_HEIGHT;
  bar(path, 30, h * 0.5, w - 60, S.thin);
  stem(path, w - 30 - S.thin, h * 0.25, S.thin, h * 0.25 + S.thin);
  return w;
}

// ---------------------------------------------------------------------------
// Eth and Thorn (Ð, Þ, ð, þ)
// ---------------------------------------------------------------------------
function drawEth(path) {
  // Ð - D with a stroke
  const w = 600;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  stem(path, 0, 0, sw, h);
  path.moveTo(sw, h);
  path.lineTo(w * 0.45, h);
  path.bezierCurveTo(w + 20, h, w + 20, 0, w * 0.45, 0);
  path.lineTo(sw, 0);
  path.close();
  // Wound against the bowl above, so the nonzero rule cuts it (#277).
  path.moveTo(sw, S.thin);
  path.lineTo(w * 0.42, S.thin);
  path.bezierCurveTo(w + 20 - sw, S.thin, w + 20 - sw, h - S.thin, w * 0.42, h - S.thin);
  path.lineTo(sw, h - S.thin);
  path.close();
  // Stroke
  bar(path, -20, h * 0.52, sw + 80, S.thin * 0.8);
  return w;
}

function drawThorn(path) {
  // Þ
  const w = 540;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  const midY = h * 0.2;
  const topY = h * 0.8;
  stem(path, 0, 0, sw, h);
  path.moveTo(sw, topY);
  path.lineTo(w * 0.55, topY);
  path.bezierCurveTo(w + 10, topY, w + 10, midY, w * 0.55, midY);
  path.lineTo(sw, midY);
  path.close();
  // Wound against the bowl above, so the nonzero rule cuts it (#277).
  path.moveTo(sw, midY + S.thin);
  path.lineTo(w * 0.5, midY + S.thin);
  path.bezierCurveTo(w + 10 - sw, midY + S.thin, w + 10 - sw, topY - S.thin, w * 0.5, topY - S.thin);
  path.lineTo(sw, topY - S.thin);
  path.close();
  return w;
}

function drawEszett(path) {
  // ß
  const w = 500;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  stem(path, 0, 0, sw, h);
  // Upper bowl
  path.moveTo(sw, h);
  path.lineTo(w * 0.45, h);
  path.bezierCurveTo(w - 10, h, w - 10, h * 0.55, w * 0.4, h * 0.52);
  path.lineTo(w * 0.4, h * 0.52 + S.thin);
  path.bezierCurveTo(w - sw - 10, h * 0.55 + S.thin, w - sw - 10, h - S.thin, w * 0.45, h - S.thin);
  path.lineTo(sw, h - S.thin);
  path.close();
  // Lower hook
  path.moveTo(w * 0.4, h * 0.52);
  path.bezierCurveTo(w + 20, h * 0.45, w + 20, 0, w * 0.4, 0);
  path.lineTo(w * 0.4, S.thin);
  path.bezierCurveTo(w + 20 - sw, S.thin, w + 20 - sw, h * 0.45, w * 0.4, h * 0.52 - S.thin);
  path.close();
  return w;
}

function drawSmallEth(path) {
  // ð - like o with a slash ascending tail
  const w = 480;
  const h = X_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  ellipseRing(path, cx, cy, cx - 10, cy - 5, S.sw);
  // Ascending tail
  path.moveTo(cx + (cx - 10) * 0.5, cy + (cy - 5) * 0.7);
  path.lineTo(w - 20, CAP_HEIGHT);
  path.lineTo(w - 20 - S.sw, CAP_HEIGHT);
  path.lineTo(cx + (cx - 10) * 0.5 - S.sw * 0.5, cy + (cy - 5) * 0.7);
  path.close();
  // Cross stroke on tail
  path.moveTo(w * 0.35, CAP_HEIGHT * 0.75);
  path.lineTo(w * 0.8, CAP_HEIGHT * 0.9);
  path.lineTo(w * 0.8, CAP_HEIGHT * 0.9 - S.thin * 0.6);
  path.lineTo(w * 0.35, CAP_HEIGHT * 0.75 - S.thin * 0.6);
  path.close();
  return w;
}

function drawSmallThorn(path) {
  // þ - like b with descender
  const w = 500;
  const sw = S.sw;
  const h = X_HEIGHT;
  stem(path, 0, S.descY, sw, CAP_HEIGHT - S.descY);
  const cx = w / 2 + sw * 0.2;
  const cy = h / 2;
  const rx = w / 2 - sw * 0.2 - 5;
  const ry = cy - 5;
  ellipseRing(path, cx, cy, rx, ry, sw);
  return w;
}

// ---------------------------------------------------------------------------
// AE, ae, Ø, ø ligatures
// ---------------------------------------------------------------------------
function drawAE(path) {
  const w = 800;
  const sw = S.sw;
  const h = CAP_HEIGHT;
  const mid = w * 0.45;
  const barY = h * 0.38;
  // A part
  path.moveTo(mid - sw / 2, h);
  path.lineTo(w * 0.5 - 10, 0);
  path.lineTo(w * 0.5 - 10 - sw, 0);
  path.lineTo(mid - sw / 2, h - sw * 1.2);
  path.lineTo(10 + sw, 0);
  path.lineTo(10, 0);
  path.close();
  bar(path, 10 + sw * 0.7, barY, mid - 10 - sw * 1.4, S.thin);
  // E part
  stem(path, mid - sw / 2, 0, sw, h);
  bar(path, mid - sw / 2, h - S.thin, w - mid + sw / 2, S.thin);
  bar(path, mid - sw / 2, h * 0.48, (w - mid) * 0.8, S.thin);
  bar(path, mid - sw / 2, 0, w - mid + sw / 2, S.thin);
  return w;
}

function drawSmallAE(path) {
  const w = 680;
  const sw = S.sw;
  const h = X_HEIGHT;
  const mid = w * 0.4;
  // a bowl
  const cx = mid / 2;
  const cy = h / 2;
  const rx = cx - 10;
  const ry = cy - 5;
  ellipseRing(path, cx, cy, rx, ry, sw);
  // Connecting stem
  stem(path, mid - sw / 2, 0, sw, h);
  // e part - simplified as C with bar
  const ecx = (mid + w) / 2;
  const ecy = h / 2;
  const erx = (w - mid) / 2 - 15;
  const ery = cy - 5;
  // Outer C
  path.moveTo(w - 15, h * 0.78);
  path.bezierCurveTo(w * 0.85, h + 5, mid + 30, h + 5, mid + sw / 2, ecy);
  path.bezierCurveTo(mid + 30, -5, w * 0.85, -5, w - 15, h * 0.22);
  path.lineTo(w - 15, h * 0.22 + sw);
  path.bezierCurveTo(w * 0.8, sw, mid + 50, sw, mid + sw, ecy);
  path.bezierCurveTo(mid + 50, h - sw, w * 0.8, h - sw, w - 15, h * 0.78 - sw);
  path.close();
  // e crossbar
  bar(path, mid + sw, h * 0.52, w - mid - sw - 30, S.thin);
  return w;
}

function drawOSlash(path) {
  const w = 620;
  const h = CAP_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  ellipseRing(path, cx, cy, cx - 10, cy - 5, S.sw);
  // Diagonal stroke
  path.moveTo(w - 40, h - 20);
  path.lineTo(w - 40 + S.thin * 0.7, h - 20);
  path.lineTo(40, 20);
  path.lineTo(40 - S.thin * 0.7, 20);
  path.close();
  return w;
}

function drawSmallOSlash(path) {
  const w = 480;
  const h = X_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  ellipseRing(path, cx, cy, cx - 10, cy - 5, S.sw);
  path.moveTo(w - 30, h - 10);
  path.lineTo(w - 30 + S.thin * 0.6, h - 10);
  path.lineTo(30, 10);
  path.lineTo(30 - S.thin * 0.6, 10);
  path.close();
  return w;
}

// ---------------------------------------------------------------------------
// Build all glyphs
// ---------------------------------------------------------------------------

function loadExistingFont(path) {
  const buf = readFileSync(path);
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

// Map existing uppercase letters for accented composites
function getExistingGlyphPaths(font) {
  const map = new Map();
  for (let i = 0; i < font.glyphs.length; i++) {
    const g = font.glyphs.get(i);
    if (g && g.unicode != null) {
      map.set(g.unicode, { path: g.path, advanceWidth: g.advanceWidth });
    }
  }
  return map;
}

function copyPathCommands(targetPath, sourcePath) {
  for (const cmd of sourcePath.commands) {
    targetPath.commands.push({ ...cmd });
  }
}

function createAccentedGlyph(basePath, baseWidth, accentFn, cx, baseTop) {
  const path = new opentype.Path();
  copyPathCommands(path, basePath);
  accentFn(path, cx, baseTop);
  return { path, advanceWidth: baseWidth };
}

// Build the full glyph set.
//
// options:
//   style        - style object (sw/thin/round/serifLen/capH/xH/descY/concept)
//                  to draw the added glyphs with; defaults to Concept D Regular.
//   inputFont    - an already-built opentype.Font to expand (preferred when
//                  the base font was just built in-memory, e.g. Bold).
//   inputFontPath- path to a TTF to load as the base font when inputFont is
//                  not given; defaults to fonts/Kognabo-Regular.ttf.
//   familyName   - output font family name; defaults to 'Kognabo'.
//   styleName    - output font style name; defaults to 'Regular'.
export function buildExpandedFont(options = {}) {
  const {
    style,
    slantDegrees = 0,
    slantAdvance = 0,
    inputFont,
    inputFontPath,
    familyName = 'Kognabo',
    styleName = 'Regular',
  } = options;
  const existingFont = inputFont || loadExistingFont(inputFontPath || fontPath);
  const fallbackCapHeight = existingFont.tables?.os2?.sCapHeight ?? glyphTop(existingFont, 'H') ?? DEFAULT_CAP_HEIGHT;
  const fallbackXHeight = existingFont.tables?.os2?.sxHeight ?? glyphTop(existingFont, 'x') ?? DEFAULT_X_HEIGHT;
  S = {
    ...DEFAULT_STYLE,
    capH: fallbackCapHeight,
    xH: fallbackXHeight,
    ...style,
  };
  CAP_HEIGHT = S.capH ?? fallbackCapHeight;
  X_HEIGHT = S.xH ?? fallbackXHeight;
  const existingGlyphs = getExistingGlyphPaths(existingFont);
  const glyphs = [];
  const derivedFromBaseUnicodes = new Set();

  // Copy all existing glyphs
  for (let i = 0; i < existingFont.glyphs.length; i++) {
    const g = existingFont.glyphs.get(i);
    glyphs.push(new opentype.Glyph({
      name: g.name,
      unicode: g.unicode,
      advanceWidth: g.advanceWidth,
      path: g.path,
    }));
  }

  const existingUnicodes = new Set(glyphs.map(g => g.unicode).filter(u => u != null));

  function addGlyph(unicode, name, drawFn) {
    if (existingUnicodes.has(unicode)) return;
    existingUnicodes.add(unicode);
    const path = new opentype.Path();
    const advanceWidth = drawFn(path);
    glyphs.push(new opentype.Glyph({
      name,
      unicode,
      advanceWidth: advanceWidth + 40,
      path,
    }));
  }

  function addEmptyGlyph(unicode, name, width = 0) {
    if (existingUnicodes.has(unicode)) return;
    existingUnicodes.add(unicode);
    glyphs.push(new opentype.Glyph({
      name,
      unicode,
      advanceWidth: width,
      path: new opentype.Path(),
    }));
  }

  function addAccentedGlyph(unicode, name, baseUnicode, accentFn, isLowercase = false) {
    if (existingUnicodes.has(unicode)) return;
    const base = existingGlyphs.get(baseUnicode);
    if (!base) {
      console.warn(`  Missing base glyph U+${baseUnicode.toString(16).toUpperCase().padStart(4, '0')} for ${name}`);
      return;
    }
    existingUnicodes.add(unicode);
    const path = new opentype.Path();
    copyPathCommands(path, base.path);
    const baseTop = isLowercase ? X_HEIGHT : CAP_HEIGHT;
    const baseAdvanceWidth = slantDegrees ? Math.round(base.advanceWidth - slantAdvance) : base.advanceWidth;
    const cx = (baseAdvanceWidth - 40) / 2;
    const accentPath = new opentype.Path();
    accentFn(accentPath, cx, baseTop);
    if (slantDegrees) {
      shearAbout(accentPath, 0, 0, slantDegrees);
    }
    copyPathCommands(path, accentPath);
    glyphs.push(new opentype.Glyph({
      name,
      unicode,
      advanceWidth: base.advanceWidth,
      path,
    }));
    derivedFromBaseUnicodes.add(unicode);
  }

  // -------------------------------------------------------------------
  // Control characters (U+0000-001F, U+007F-009F) - empty zero-width
  // -------------------------------------------------------------------
  for (let cp = 0x0001; cp <= 0x001F; cp++) {
    addEmptyGlyph(cp, `uni${cp.toString(16).toUpperCase().padStart(4, '0')}`);
  }
  addEmptyGlyph(0x007F, 'uni007F');
  for (let cp = 0x0080; cp <= 0x009F; cp++) {
    addEmptyGlyph(cp, `uni${cp.toString(16).toUpperCase().padStart(4, '0')}`);
  }
  addEmptyGlyph(0x00A0, 'nbspace', 250); // non-breaking space
  addEmptyGlyph(0x00AD, 'uni00AD', 0); // soft hyphen

  // -------------------------------------------------------------------
  // Missing Basic Latin symbols
  // -------------------------------------------------------------------
  addGlyph(0x23, 'numbersign', drawHash);
  addGlyph(0x24, 'dollar', drawDollar);
  addGlyph(0x25, 'percent', drawPercent);
  addGlyph(0x26, 'ampersand', drawAmpersand);
  addGlyph(0x28, 'parenleft', drawParenLeft);
  addGlyph(0x29, 'parenright', drawParenRight);
  addGlyph(0x2A, 'asterisk', drawAsterisk);
  addGlyph(0x2B, 'plus', drawPlus);
  addGlyph(0x2F, 'slash', drawSlash);
  addGlyph(0x3C, 'less', drawLessThan);
  addGlyph(0x3D, 'equal', drawEquals);
  addGlyph(0x3E, 'greater', drawGreaterThan);
  addGlyph(0x40, 'at', drawAt);
  addGlyph(0x5B, 'bracketleft', drawBracketLeft);
  addGlyph(0x5C, 'backslash', drawBackslash);
  addGlyph(0x5D, 'bracketright', drawBracketRight);
  addGlyph(0x5E, 'asciicircum', drawCircumflexStandalone);
  addGlyph(0x5F, 'underscore', drawUnderscore);
  addGlyph(0x60, 'grave', drawGraveAccent);
  addGlyph(0x7B, 'braceleft', drawBraceLeft);
  addGlyph(0x7C, 'bar', drawPipe);
  addGlyph(0x7D, 'braceright', drawBraceRight);
  addGlyph(0x7E, 'asciitilde', drawTildeStandalone);

  // -------------------------------------------------------------------
  // Latin-1 Supplement visible symbols
  // -------------------------------------------------------------------
  addGlyph(0xA1, 'exclamdown', drawInvertedExclamation);
  addGlyph(0xA2, 'cent', drawCent);
  addGlyph(0xA3, 'sterling', drawPound);
  addGlyph(0xA4, 'currency', drawCurrency);
  addGlyph(0xA5, 'yen', drawYen);
  addGlyph(0xA6, 'brokenbar', drawBrokenBar);
  addGlyph(0xA7, 'section', drawSection);
  addGlyph(0xA8, 'dieresis', (p) => { drawDiaeresis(p, 150, 0); return 300; });
  addGlyph(0xA9, 'copyright', drawCopyright);
  addGlyph(0xAA, 'ordfeminine', drawOrdFeminine);
  addGlyph(0xAB, 'guillemotleft', drawGuillemotLeft);
  addGlyph(0xAC, 'logicalnot', drawNotSign);
  addGlyph(0xAE, 'registered', drawRegistered);
  addGlyph(0xAF, 'macron', (p) => { drawMacron(p, 150, 0); return 300; });
  addGlyph(0xB0, 'degree', drawDegree);
  addGlyph(0xB1, 'plusminus', drawPlusMinus);
  addGlyph(0xB2, 'twosuperior', (p) => drawSuperDigit(p, digitDraw2, 140));
  addGlyph(0xB3, 'threesuperior', (p) => drawSuperDigit(p, digitDraw3, 140));
  addGlyph(0xB4, 'acute', (p) => { drawAcute(p, 150, 0); return 300; });
  addGlyph(0xB5, 'mu', drawMicro);
  addGlyph(0xB6, 'paragraph', drawPilcrow);
  addGlyph(0xB7, 'periodcentered', drawMiddleDot);
  addGlyph(0xB8, 'cedilla', (p) => { drawCedilla(p, 150, 100); return 300; });
  addGlyph(0xB9, 'onesuperior', (p) => drawSuperDigit(p, digitDraw1, 140));
  addGlyph(0xBA, 'ordmasculine', drawOrdMasculine);
  addGlyph(0xBB, 'guillemotright', drawGuillemotRight);
  addGlyph(0xBC, 'onequarter', (p) => drawFraction(p, digitDraw1, digitDraw4));
  addGlyph(0xBD, 'onehalf', (p) => drawFraction(p, digitDraw1, digitDraw2));
  addGlyph(0xBE, 'threequarters', (p) => drawFraction(p, digitDraw3, digitDraw4));
  addGlyph(0xBF, 'questiondown', drawInvertedQuestion);

  // -------------------------------------------------------------------
  // Accented uppercase letters (U+00C0-00D6, U+00D8-00DE)
  // -------------------------------------------------------------------
  addAccentedGlyph(0xC0, 'Agrave', 0x41, drawGrave);
  addAccentedGlyph(0xC1, 'Aacute', 0x41, drawAcute);
  addAccentedGlyph(0xC2, 'Acircumflex', 0x41, drawCircumflex);
  addAccentedGlyph(0xC3, 'Atilde', 0x41, drawTilde);
  addAccentedGlyph(0xC4, 'Adieresis', 0x41, drawDiaeresis);
  addAccentedGlyph(0xC5, 'Aring', 0x41, drawRing);
  addGlyph(0xC6, 'AE', drawAE);
  addAccentedGlyph(0xC7, 'Ccedilla', 0x43, (p, cx) => drawCedilla(p, cx, 0));
  addAccentedGlyph(0xC8, 'Egrave', 0x45, drawGrave);
  addAccentedGlyph(0xC9, 'Eacute', 0x45, drawAcute);
  addAccentedGlyph(0xCA, 'Ecircumflex', 0x45, drawCircumflex);
  addAccentedGlyph(0xCB, 'Edieresis', 0x45, drawDiaeresis);
  addAccentedGlyph(0xCC, 'Igrave', 0x49, drawGrave);
  addAccentedGlyph(0xCD, 'Iacute', 0x49, drawAcute);
  addAccentedGlyph(0xCE, 'Icircumflex', 0x49, drawCircumflex);
  addAccentedGlyph(0xCF, 'Idieresis', 0x49, drawDiaeresis);
  addGlyph(0xD0, 'Eth', drawEth);
  addAccentedGlyph(0xD1, 'Ntilde', 0x4E, drawTilde);
  addAccentedGlyph(0xD2, 'Ograve', 0x4F, drawGrave);
  addAccentedGlyph(0xD3, 'Oacute', 0x4F, drawAcute);
  addAccentedGlyph(0xD4, 'Ocircumflex', 0x4F, drawCircumflex);
  addAccentedGlyph(0xD5, 'Otilde', 0x4F, drawTilde);
  addAccentedGlyph(0xD6, 'Odieresis', 0x4F, drawDiaeresis);
  addGlyph(0xD7, 'multiply', drawMultiply);
  addGlyph(0xD8, 'Oslash', drawOSlash);
  addAccentedGlyph(0xD9, 'Ugrave', 0x55, drawGrave);
  addAccentedGlyph(0xDA, 'Uacute', 0x55, drawAcute);
  addAccentedGlyph(0xDB, 'Ucircumflex', 0x55, drawCircumflex);
  addAccentedGlyph(0xDC, 'Udieresis', 0x55, drawDiaeresis);
  addAccentedGlyph(0xDD, 'Yacute', 0x59, drawAcute);
  addGlyph(0xDE, 'Thorn', drawThorn);
  addGlyph(0xDF, 'germandbls', drawEszett);

  // -------------------------------------------------------------------
  // Accented lowercase letters (U+00E0-00F6, U+00F8-00FF)
  // -------------------------------------------------------------------
  addAccentedGlyph(0xE0, 'agrave', 0x61, drawGrave, true);
  addAccentedGlyph(0xE1, 'aacute', 0x61, drawAcute, true);
  addAccentedGlyph(0xE2, 'acircumflex', 0x61, drawCircumflex, true);
  addAccentedGlyph(0xE3, 'atilde', 0x61, drawTilde, true);
  addAccentedGlyph(0xE4, 'adieresis', 0x61, drawDiaeresis, true);
  addAccentedGlyph(0xE5, 'aring', 0x61, drawRing, true);
  addGlyph(0xE6, 'ae', drawSmallAE);
  addAccentedGlyph(0xE7, 'ccedilla', 0x63, (p, cx) => drawCedilla(p, cx, 0), true);
  addAccentedGlyph(0xE8, 'egrave', 0x65, drawGrave, true);
  addAccentedGlyph(0xE9, 'eacute', 0x65, drawAcute, true);
  addAccentedGlyph(0xEA, 'ecircumflex', 0x65, drawCircumflex, true);
  addAccentedGlyph(0xEB, 'edieresis', 0x65, drawDiaeresis, true);
  addAccentedGlyph(0xEC, 'igrave', 0x69, drawGrave, true);
  addAccentedGlyph(0xED, 'iacute', 0x69, drawAcute, true);
  addAccentedGlyph(0xEE, 'icircumflex', 0x69, drawCircumflex, true);
  addAccentedGlyph(0xEF, 'idieresis', 0x69, drawDiaeresis, true);
  addGlyph(0xF0, 'eth', drawSmallEth);
  addAccentedGlyph(0xF1, 'ntilde', 0x6E, drawTilde, true);
  addAccentedGlyph(0xF2, 'ograve', 0x6F, drawGrave, true);
  addAccentedGlyph(0xF3, 'oacute', 0x6F, drawAcute, true);
  addAccentedGlyph(0xF4, 'ocircumflex', 0x6F, drawCircumflex, true);
  addAccentedGlyph(0xF5, 'otilde', 0x6F, drawTilde, true);
  addAccentedGlyph(0xF6, 'odieresis', 0x6F, drawDiaeresis, true);
  addGlyph(0xF7, 'divide', drawDivide);
  addGlyph(0xF8, 'oslash', drawSmallOSlash);
  addAccentedGlyph(0xF9, 'ugrave', 0x75, drawGrave, true);
  addAccentedGlyph(0xFA, 'uacute', 0x75, drawAcute, true);
  addAccentedGlyph(0xFB, 'ucircumflex', 0x75, drawCircumflex, true);
  addAccentedGlyph(0xFC, 'udieresis', 0x75, drawDiaeresis, true);
  addAccentedGlyph(0xFD, 'yacute', 0x79, drawAcute, true);
  addGlyph(0xFE, 'thorn', drawSmallThorn);
  addAccentedGlyph(0xFF, 'ydieresis', 0x79, drawDiaeresis, true);

  // -------------------------------------------------------------------
  // Typographic symbols
  // -------------------------------------------------------------------
  addGlyph(0x2013, 'endash', drawEnDash);
  addGlyph(0x2014, 'emdash', drawEmDash);
  addGlyph(0x2018, 'quoteleft', drawLeftSingleQuote);
  addGlyph(0x2019, 'quoteright', drawRightSingleQuote);
  addGlyph(0x201C, 'quotedblleft', drawLeftDoubleQuote);
  addGlyph(0x201D, 'quotedblright', drawRightDoubleQuote);
  addGlyph(0x2022, 'bullet', drawBullet);
  addGlyph(0x2026, 'ellipsis', drawEllipsis);
  addGlyph(0x2032, 'minute', drawPrime);
  addGlyph(0x2033, 'second', drawDoublePrime);
  addGlyph(0x2044, 'fraction', (p) => {
    const w = 250;
    const h = CAP_HEIGHT;
    p.moveTo(w - 10, h + 80);
    p.lineTo(w - 10 + S.thin * 0.7, h + 80);
    p.lineTo(10 + S.thin * 0.7, -80);
    p.lineTo(10, -80);
    p.close();
    return w;
  });
  addGlyph(0x2122, 'trademark', drawTrademark);

  // -------------------------------------------------------------------
  // Vulgar fraction glyphs (U+2150–U+215E)
  // -------------------------------------------------------------------
  addGlyph(0x2153, 'onethird', (p) => drawFraction(p, digitDraw1, digitDraw3));
  addGlyph(0x2154, 'twothirds', (p) => drawFraction(p, digitDraw2, digitDraw3));
  addGlyph(0x2155, 'onefifth', (p) => drawFraction(p, digitDraw1, digitDraw5));
  addGlyph(0x2156, 'twofifths', (p) => drawFraction(p, digitDraw2, digitDraw5));
  addGlyph(0x2157, 'threefifths', (p) => drawFraction(p, digitDraw3, digitDraw5));
  addGlyph(0x2158, 'fourfifths', (p) => drawFraction(p, digitDraw4, digitDraw5));
  addGlyph(0x2159, 'onesixth', (p) => drawFraction(p, digitDraw1, digitDraw6));
  addGlyph(0x215A, 'fivesixths', (p) => drawFraction(p, digitDraw5, digitDraw6));
  addGlyph(0x215B, 'oneeighth', (p) => drawFraction(p, digitDraw1, digitDraw8));
  addGlyph(0x215C, 'threeeighths', (p) => drawFraction(p, digitDraw3, digitDraw8));
  addGlyph(0x215D, 'fiveeighths', (p) => drawFraction(p, digitDraw5, digitDraw8));
  addGlyph(0x215E, 'seveneighths', (p) => drawFraction(p, digitDraw7, digitDraw8));

  // -------------------------------------------------------------------
  // Currency symbols
  // -------------------------------------------------------------------
  addGlyph(0x20A0, 'uni20A0', drawECU);
  addGlyph(0x20A1, 'colonmonetary', drawColonSign);
  addGlyph(0x20A3, 'franc', drawFranc);
  addGlyph(0x20A4, 'lira', drawLira);
  addGlyph(0x20A7, 'peseta', drawPeseta);
  addGlyph(0x20AA, 'sheqel', drawShekel);
  addGlyph(0x20AC, 'Euro', drawEuro);

  // -------------------------------------------------------------------
  // Mathematical symbols
  // -------------------------------------------------------------------
  addGlyph(0x2202, 'partialdiff', drawPartialDiff);
  addGlyph(0x2206, 'increment', drawDelta);
  addGlyph(0x220F, 'product', drawProduct);
  addGlyph(0x2211, 'summation', drawSummation);
  addGlyph(0x221A, 'radical', drawSquareRoot);
  addGlyph(0x221E, 'infinity', drawInfinity);
  addGlyph(0x2248, 'approxequal', drawApproxEqual);
  addGlyph(0x2260, 'notequal', drawNotEqual);
  addGlyph(0x2264, 'lessequal', drawLessEqual);
  addGlyph(0x2265, 'greaterequal', drawGreaterEqual);

  // -------------------------------------------------------------------
  // Standard ligature glyphs (liga)
  // -------------------------------------------------------------------
  const ligatureGlyphIndices = {};

  function splitContours(pathObj) {
    const contours = [];
    let current = [];
    for (const cmd of pathObj.commands) {
      current.push(cmd);
      if (cmd.type === 'Z') {
        contours.push(current);
        current = [];
      }
    }
    if (current.length > 0) contours.push(current);
    return contours;
  }

  function addLigatureGlyph(name, componentUnicodes, overlapReduce) {
    const componentPaths = componentUnicodes.map(u => {
      const idx = glyphs.findIndex(g => g.unicode === u);
      if (idx < 0) return null;
      return { path: glyphs[idx].path, advanceWidth: glyphs[idx].advanceWidth };
    });
    if (componentPaths.some(p => p === null)) return;

    const ligPath = new opentype.Path();
    let cursor = 0;
    const dotThreshold = X_HEIGHT + 20;

    for (let c = 0; c < componentPaths.length; c++) {
      const comp = componentPaths[c];
      const skipDot = componentUnicodes[c] === 0x69 && c > 0 && componentUnicodes[c - 1] === 0x66;
      const contours = splitContours(comp.path);

      for (const contour of contours) {
        if (skipDot) {
          const isDotContour = contour.some(cmd =>
            cmd.type !== 'Z' && cmd.y !== undefined && cmd.y > dotThreshold
          );
          if (isDotContour) continue;
        }

        for (const cmd of contour) {
          const shifted = { type: cmd.type };
          if (cmd.x !== undefined) shifted.x = cmd.x + cursor;
          if (cmd.y !== undefined) shifted.y = cmd.y;
          if (cmd.x1 !== undefined) shifted.x1 = cmd.x1 + cursor;
          if (cmd.y1 !== undefined) shifted.y1 = cmd.y1;
          if (cmd.x2 !== undefined) shifted.x2 = cmd.x2 + cursor;
          if (cmd.y2 !== undefined) shifted.y2 = cmd.y2;
          ligPath.commands.push(shifted);
        }
      }

      cursor += comp.advanceWidth - overlapReduce;
    }

    const totalWidth = cursor + overlapReduce;
    ligatureGlyphIndices[name] = glyphs.length;
    glyphs.push(new opentype.Glyph({
      name,
      advanceWidth: totalWidth,
      path: ligPath,
    }));
  }

  const LIGA_OVERLAP = 80;
  addLigatureGlyph('f_i', [0x66, 0x69], LIGA_OVERLAP);
  addLigatureGlyph('f_l', [0x66, 0x6C], LIGA_OVERLAP);
  addLigatureGlyph('f_f', [0x66, 0x66], LIGA_OVERLAP);
  addLigatureGlyph('f_f_i', [0x66, 0x66, 0x69], LIGA_OVERLAP);
  addLigatureGlyph('f_f_l', [0x66, 0x66, 0x6C], LIGA_OVERLAP);

  // -------------------------------------------------------------------
  // Tabular-width digit alternates (tnum)
  // -------------------------------------------------------------------
  const TABULAR_WIDTH = 560;
  const digitUnicodes = [0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39];
  const digitGlyphIndices = {};
  const tabularGlyphIndices = {};

  for (const unicode of digitUnicodes) {
    const idx = glyphs.findIndex(g => g.unicode === unicode);
    if (idx < 0) continue;
    digitGlyphIndices[unicode] = idx;

    const src = glyphs[idx];
    const offset = (TABULAR_WIDTH - src.advanceWidth) / 2;
    const tabPath = new opentype.Path();
    for (const cmd of src.path.commands) {
      const shifted = { ...cmd };
      if ('x' in shifted) shifted.x += offset;
      if ('y' in shifted) shifted.y = shifted.y;
      if ('x1' in shifted) shifted.x1 += offset;
      if ('x2' in shifted) shifted.x2 += offset;
      tabPath.commands.push(shifted);
    }
    tabularGlyphIndices[unicode] = glyphs.length;
    glyphs.push(new opentype.Glyph({
      name: `${src.name}.tnum`,
      advanceWidth: TABULAR_WIDTH,
      path: tabPath,
    }));
  }

  // -------------------------------------------------------------------
  // Slashed-zero alternate (zero feature)
  // -------------------------------------------------------------------
  let slashedZeroGlyphIndex = null;
  {
    const zeroIdx = glyphs.findIndex(g => g.unicode === 0x30);
    if (zeroIdx >= 0) {
      const src = glyphs[zeroIdx];
      const slashPath = new opentype.Path();
      digitDraw0Slash(slashPath, S);
      slashedZeroGlyphIndex = glyphs.length;
      glyphs.push(new opentype.Glyph({
        name: 'zero.slash',
        advanceWidth: src.advanceWidth,
        path: slashPath,
      }));
    }
  }

  // -------------------------------------------------------------------
  // Build final font
  // -------------------------------------------------------------------
  const font = new opentype.Font({
    familyName,
    styleName,
    unitsPerEm: UPM,
    ascender: ASCENDER,
    descender: DESCENDER,
    createdTimestamp: 0,
    glyphs,
  });

  // -------------------------------------------------------------------
  // Register GSUB features (must be in alphabetical order)
  // -------------------------------------------------------------------

  // frac — fraction ligatures (digit + slash + digit → pre-composed fraction)
  {
    const slashIdx = glyphs.findIndex(g => g.unicode === 0x2F);
    const fracDefs = [
      { num: 0x31, den: 0x32, result: 0xBD },   // 1/2 → ½
      { num: 0x31, den: 0x34, result: 0xBC },   // 1/4 → ¼
      { num: 0x33, den: 0x34, result: 0xBE },   // 3/4 → ¾
      { num: 0x31, den: 0x33, result: 0x2153 }, // 1/3 → ⅓
      { num: 0x32, den: 0x33, result: 0x2154 }, // 2/3 → ⅔
      { num: 0x31, den: 0x35, result: 0x2155 }, // 1/5 → ⅕
      { num: 0x32, den: 0x35, result: 0x2156 }, // 2/5 → ⅖
      { num: 0x33, den: 0x35, result: 0x2157 }, // 3/5 → ⅗
      { num: 0x34, den: 0x35, result: 0x2158 }, // 4/5 → ⅘
      { num: 0x31, den: 0x36, result: 0x2159 }, // 1/6 → ⅙
      { num: 0x35, den: 0x36, result: 0x215A }, // 5/6 → ⅚
      { num: 0x31, den: 0x38, result: 0x215B }, // 1/8 → ⅛
      { num: 0x33, den: 0x38, result: 0x215C }, // 3/8 → ⅜
      { num: 0x35, den: 0x38, result: 0x215D }, // 5/8 → ⅝
      { num: 0x37, den: 0x38, result: 0x215E }, // 7/8 → ⅞
    ];

    if (slashIdx >= 0) {
      for (const { num, den, result } of fracDefs) {
        const numIdx = glyphs.findIndex(g => g.unicode === num);
        const denIdx = glyphs.findIndex(g => g.unicode === den);
        const resultIdx = glyphs.findIndex(g => g.unicode === result);
        if (numIdx >= 0 && denIdx >= 0 && resultIdx >= 0) {
          font.substitution.addLigature('frac', {
            sub: [numIdx, slashIdx, denIdx],
            by: resultIdx,
          });
        }
      }
    }
  }

  // liga — standard ligatures
  const fIdx = glyphs.findIndex(g => g.unicode === 0x66);
  const iIdx = glyphs.findIndex(g => g.unicode === 0x69);
  const lIdx = glyphs.findIndex(g => g.unicode === 0x6C);

  if (fIdx >= 0 && iIdx >= 0 && lIdx >= 0) {
    const ligaDefs = [
      { name: 'f_f_i', components: [fIdx, fIdx, iIdx] },
      { name: 'f_f_l', components: [fIdx, fIdx, lIdx] },
      { name: 'f_f', components: [fIdx, fIdx] },
      { name: 'f_i', components: [fIdx, iIdx] },
      { name: 'f_l', components: [fIdx, lIdx] },
    ];

    for (const { name, components } of ligaDefs) {
      if (ligatureGlyphIndices[name] == null) continue;
      font.substitution.addLigature('liga', {
        sub: components,
        by: ligatureGlyphIndices[name],
      });
    }
  }

  // lnum — identity (default digits are lining)
  for (const unicode of digitUnicodes) {
    if (digitGlyphIndices[unicode] == null) continue;
    font.substitution.addSingle('lnum', {
      sub: digitGlyphIndices[unicode],
      by: digitGlyphIndices[unicode],
    });
  }

  // ordn — ordinal forms (contextual: only after digits)
  {
    const aIdx = glyphs.findIndex(g => g.unicode === 0x61);
    const oIdx = glyphs.findIndex(g => g.unicode === 0x6F);
    const ordFemIdx = glyphs.findIndex(g => g.unicode === 0xAA);
    const ordMascIdx = glyphs.findIndex(g => g.unicode === 0xBA);
    const ordnInputGlyphs = [];
    const ordnSubstitutes = [];
    if (aIdx >= 0 && ordFemIdx >= 0) {
      ordnInputGlyphs.push(aIdx);
      ordnSubstitutes.push(ordFemIdx);
    }
    if (oIdx >= 0 && ordMascIdx >= 0) {
      ordnInputGlyphs.push(oIdx);
      ordnSubstitutes.push(ordMascIdx);
    }
    if (ordnInputGlyphs.length > 0) {
      // OpenType Coverage tables must be ordered by glyph ID. Keep the
      // replacement values paired while canonicalising the coverage order.
      const ordnPairs = ordnInputGlyphs
        .map((glyph, index) => ({ glyph, substitute: ordnSubstitutes[index] }))
        .sort((left, right) => left.glyph - right.glyph);
      const orderedOrdnInputGlyphs = ordnPairs.map(({ glyph }) => glyph);
      const orderedOrdnSubstitutes = ordnPairs.map(({ substitute }) => substitute);
      const gsub = font.tables.gsub;
      // standalone single-sub lookup (not tied to any feature)
      const singleSubLookupIndex = gsub.lookups.length;
      gsub.lookups.push({
        lookupType: 1,
        lookupFlag: 0,
        subtables: [{
          substFormat: 2,
          coverage: { format: 1, glyphs: orderedOrdnInputGlyphs },
          substitute: orderedOrdnSubstitutes,
        }],
        markFilteringSet: undefined,
      });
      // digit glyph indices for backtrack coverage
      const digitGlyphs = digitUnicodes
        .map(u => digitGlyphIndices[u])
        .filter(idx => idx != null)
        .sort((a, b) => a - b);
      // chaining contextual lookup: substitute only when preceded by a digit
      const chainingLookup = {
        lookupType: 6,
        lookupFlag: 0,
        subtables: [{
          substFormat: 3,
          backtrackCoverage: [{ format: 1, glyphs: digitGlyphs }],
          inputCoverage: [{ format: 1, glyphs: orderedOrdnInputGlyphs }],
          lookaheadCoverage: [],
          lookupRecords: [{ sequenceIndex: 0, lookupListIndex: singleSubLookupIndex }],
        }],
        markFilteringSet: undefined,
      };
      const chainingLookupIndex = gsub.lookups.length;
      gsub.lookups.push(chainingLookup);
      // register the chaining lookup under the ordn feature
      const featureTable = font.substitution.getFeatureTable('DFLT', 'dlft', 'ordn', true);
      featureTable.lookupListIndexes.push(chainingLookupIndex);
    }
  }

  // pnum — identity (default digits are proportional)
  for (const unicode of digitUnicodes) {
    if (digitGlyphIndices[unicode] == null) continue;
    font.substitution.addSingle('pnum', {
      sub: digitGlyphIndices[unicode],
      by: digitGlyphIndices[unicode],
    });
  }

  // tnum — tabular figures
  for (const unicode of digitUnicodes) {
    if (digitGlyphIndices[unicode] == null || tabularGlyphIndices[unicode] == null) continue;
    font.substitution.addSingle('tnum', {
      sub: digitGlyphIndices[unicode],
      by: tabularGlyphIndices[unicode],
    });
  }

  // zero — slashed zero alternate
  if (slashedZeroGlyphIndex != null && digitGlyphIndices[0x30] != null) {
    font.substitution.addSingle('zero', {
      sub: digitGlyphIndices[0x30],
      by: slashedZeroGlyphIndex,
    });
  }

  font.kognaboDerivedFromBaseUnicodes = [...derivedFromBaseUnicodes];
  // Before the italic shear, not after. The shear is applied to a finished
  // outline and rounds its coordinates, which makes a counter that shares an
  // edge with its stem read as crossing it: decided after the shear, `Ð` `Þ`
  // `₧` `®` lose their counters and fill in both italic faces (#368).
  correctFontWinding(font);
  return font;
}

// ---------------------------------------------------------------------------
// Add GPOS kerning ("kern" feature)
//
// opentype.js has no practical GPOS kerning support, so class-based kern
// pairs are layered onto the saved binary with a fontTools/feaLib script.
// Exported so other build scripts (e.g. generate-bold.mjs) can reuse it.
// ---------------------------------------------------------------------------
export function applyKerning(targetPath) {
  execFileSync(
    'python3',
    [resolve(repoRoot, 'scripts', 'python', 'add-kerning.py'), targetPath],
    { stdio: 'inherit' }
  );
}

// ---------------------------------------------------------------------------
// Generate (only when run directly, not when imported by another script)
// ---------------------------------------------------------------------------
const isMainModule = import.meta.url === `file://${process.argv[1]}`;
if (isMainModule) {
  console.log('Expanding Kognabo-Regular.ttf character set...');
  const font = buildExpandedFont();
  correctFontWinding(font);
  const buffer = Buffer.from(toArrayBufferDeterministic(font));
  writeFileSync(fontPath, buffer);
  console.log(`  -> ${fontPath} (${buffer.length} bytes, ${font.glyphs.length} glyphs)`);

  console.log('Adding kern (GPOS) feature...');
  applyKerning(fontPath);
  console.log('  -> kern feature added');

  console.log('Done!');
}
