/**
 * generate-concepts.mjs
 *
 * Generates 4 distinct TTF concept fonts using opentype.js.
 * Each concept covers A-Z, a-z, 0-9, and common punctuation.
 *
 * Usage: node scripts/generate-concepts.mjs
 */

import opentype from 'opentype.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { toArrayBufferDeterministic } from './deterministic-head.mjs';
import { correctFontWinding } from './correct-winding.mjs';

const repoRoot = resolve(import.meta.dirname, '..');
const outDir = resolve(repoRoot, 'concepts');

// True when this module is executed directly (`node generate-concepts.mjs`)
// rather than imported by another script (e.g. generate-bold.mjs).
const isMainModule = import.meta.url === `file://${process.argv[1]}`;

// ---------------------------------------------------------------------------
// Shared constants
// ---------------------------------------------------------------------------
export const UPM = 1000;
export const ASCENDER = 800;
export const DESCENDER = -200;

// Baseline glyph metrics
export const CAP_HEIGHT = 700;
export const X_HEIGHT = 500;
export const DIGIT_HEIGHT = 700;

// ---------------------------------------------------------------------------
// Path helper utilities
// ---------------------------------------------------------------------------

/** Create a rectangular path */
function rect(path, x, y, w, h) {
  path.moveTo(x, y);
  path.lineTo(x + w, y);
  path.lineTo(x + w, y + h);
  path.lineTo(x, y + h);
  path.close();
}

/** Create a rectangular path with rounded corners */
function roundedRect(path, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.quadraticCurveTo(x + w, y, x + w, y + r);
  path.lineTo(x + w, y + h - r);
  path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  path.lineTo(x + r, y + h);
  path.quadraticCurveTo(x, y + h, x, y + h - r);
  path.lineTo(x, y + r);
  path.quadraticCurveTo(x, y, x + r, y);
  path.close();
}

/** Draw a vertical stem */
function stem(path, x, y, w, h) {
  rect(path, x, y, w, h);
}

/** Draw a horizontal bar */
function bar(path, x, y, w, h) {
  rect(path, x, y, w, h);
}

/**
 * Draw an elliptical ring (outer - inner) using cubic Bezier approximation.
 * cx, cy = center; rx, ry = outer radii; thickness = wall thickness
 */
function ellipseRing(path, cx, cy, rx, ry, thickness) {
  ellipse(path, cx, cy, rx, ry);             // outer (clockwise)
  ellipseReverse(path, cx, cy, rx - thickness, ry - thickness); // inner (counter-clockwise)
}

/** Clockwise ellipse using 4 cubic Beziers */
function ellipse(path, cx, cy, rx, ry) {
  const k = 0.5522847498;
  const kx = rx * k;
  const ky = ry * k;
  path.moveTo(cx, cy + ry);
  path.bezierCurveTo(cx + kx, cy + ry, cx + rx, cy + ky, cx + rx, cy);
  path.bezierCurveTo(cx + rx, cy - ky, cx + kx, cy - ry, cx, cy - ry);
  path.bezierCurveTo(cx - kx, cy - ry, cx - rx, cy - ky, cx - rx, cy);
  path.bezierCurveTo(cx - rx, cy + ky, cx - kx, cy + ry, cx, cy + ry);
  path.close();
}

/** Counter-clockwise ellipse (for cutouts) */
function ellipseReverse(path, cx, cy, rx, ry) {
  const k = 0.5522847498;
  const kx = rx * k;
  const ky = ry * k;
  path.moveTo(cx, cy + ry);
  path.bezierCurveTo(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy);
  path.bezierCurveTo(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry);
  path.bezierCurveTo(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy);
  path.bezierCurveTo(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry);
  path.close();
}

/** Draw a circle ring */
function circleRing(path, cx, cy, r, thickness) {
  ellipseRing(path, cx, cy, r, r, thickness);
}

/** Clockwise circle */
function circle(path, cx, cy, r) {
  ellipse(path, cx, cy, r, r);
}

/** Counter-clockwise circle (cutout) */
function circleReverse(path, cx, cy, r) {
  ellipseReverse(path, cx, cy, r, r);
}

/**
 * Draw an arc segment (partial ellipse) using cubic Bezier.
 * startAngle and endAngle in radians, measured from positive x-axis.
 * This draws the outer edge only (not a closed shape).
 */
function arcTo(path, cx, cy, rx, ry, startAngle, endAngle, segments) {
  segments = segments || 8;
  const step = (endAngle - startAngle) / segments;
  for (let i = 0; i < segments; i++) {
    const a0 = startAngle + i * step;
    const a1 = a0 + step;
    const alpha = step;
    const f = (4 / 3) * Math.tan(alpha / 4);

    const x0 = cx + rx * Math.cos(a0);
    const y0 = cy + ry * Math.sin(a0);
    const x1 = cx + rx * Math.cos(a1);
    const y1 = cy + ry * Math.sin(a1);

    const cp1x = x0 - f * rx * Math.sin(a0);
    const cp1y = y0 + f * ry * Math.cos(a0);
    const cp2x = x1 + f * rx * Math.sin(a1);
    const cp2y = y1 - f * ry * Math.cos(a1);

    if (i === 0) {
      path.moveTo(x0, y0);
    }
    path.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x1, y1);
  }
}

// ---------------------------------------------------------------------------
// Glyph drawing functions for each letter/digit/punctuation
// Each function receives (path, style) where style contains concept params.
// Returns advanceWidth.
// ---------------------------------------------------------------------------

/**
 * Style object properties per concept:
 *   sw       - main stem width
 *   thin     - thin stroke (for contrast concepts)
 *   round    - corner rounding radius (0 = sharp)
 *   serifLen - serif/flare length (0 = sans)
 *   capH     - cap height
 *   xH       - x-height
 *   descY    - descender depth (negative)
 *   concept  - 'A','B','C','D'
 */

export function defaultStyle(concept) {
  switch (concept) {
    case 'A': // Humanist: stroke contrast, organic
      return { sw: 85, thin: 55, round: 0, serifLen: 0, capH: CAP_HEIGHT, xH: X_HEIGHT, descY: -200, concept: 'A' };
    case 'B': // Geometric: even stroke, circular
      return { sw: 75, thin: 75, round: 0, serifLen: 0, capH: CAP_HEIGHT, xH: X_HEIGHT, descY: -200, concept: 'B' };
    case 'C': // Game-Tech: rounded corners, sturdy
      return { sw: 90, thin: 80, round: 30, serifLen: 0, capH: CAP_HEIGHT, xH: X_HEIGHT, descY: -200, concept: 'C' };
    case 'D': // Semi-Serif: subtle entry/exit strokes
      return { sw: 80, thin: 60, round: 0, serifLen: 25, capH: CAP_HEIGHT, xH: X_HEIGHT, descY: -200, concept: 'D' };
    default:
      return { sw: 80, thin: 80, round: 0, serifLen: 0, capH: CAP_HEIGHT, xH: X_HEIGHT, descY: -200, concept };
  }
}

// ---------------------------------------------------------------------------
// UPPERCASE LETTER DRAWING FUNCTIONS
// ---------------------------------------------------------------------------

function drawA(path, s) {
  const w = 600;
  const sw = s.sw;
  const h = s.capH;
  const mid = w / 2;
  const barY = h * 0.38;

  if (s.concept === 'B') {
    // Geometric: pointed apex, very symmetrical
    path.moveTo(mid, h);
    path.lineTo(w - 20, 0);
    path.lineTo(w - 20 - sw, 0);
    path.lineTo(mid, h - sw * 1.5);
    path.lineTo(20 + sw, 0);
    path.lineTo(20, 0);
    path.close();
    // crossbar
    bar(path, 20 + sw * 0.8, barY, w - 40 - sw * 1.6, s.thin);
  } else {
    // Default triangular A
    path.moveTo(mid, h);
    path.lineTo(w - 10, 0);
    path.lineTo(w - 10 - sw, 0);
    path.lineTo(mid, h - sw * 1.2);
    path.lineTo(10 + sw, 0);
    path.lineTo(10, 0);
    path.close();
    bar(path, 10 + sw * 0.7, barY, w - 20 - sw * 1.4, s.thin);
  }
  addSerifs(path, s, [{ x: 10, y: 0 }, { x: w - 10 - sw, y: 0 }]);
  return w;
}

function drawB(path, s) {
  const w = 550;
  const sw = s.sw;
  const h = s.capH;
  const midY = h * 0.52;
  // Left stem
  stem(path, 0, 0, sw, h);
  // Upper bowl (narrower than lower to distinguish from 8)
  path.moveTo(sw, h);
  path.lineTo(w * 0.55, h);
  path.bezierCurveTo(w - 20, h, w - 20, midY + s.thin, w * 0.55, midY);
  path.lineTo(sw, midY);
  path.close();
  // Upper bowl cutout, wound against the bowl so nonzero cuts it (#277)
  path.moveTo(sw, midY + s.thin);
  path.lineTo(w * 0.5, midY + s.thin);
  path.bezierCurveTo(w - 20 - sw, midY + s.thin * 1.5, w - 20 - sw, h - s.thin, w * 0.5, h - s.thin);
  path.lineTo(sw, h - s.thin);
  path.close();
  // Lower bowl (wider, emphasizing asymmetry vs 8)
  path.moveTo(sw, midY);
  path.lineTo(w * 0.65, midY);
  path.bezierCurveTo(w + 20, midY, w + 20, 0, w * 0.65, 0);
  path.lineTo(sw, 0);
  path.close();
  // Lower bowl cutout, wound against the bowl so nonzero cuts it (#277)
  path.moveTo(sw, s.thin);
  path.lineTo(w * 0.6, s.thin);
  path.bezierCurveTo(w + 20 - sw, s.thin, w + 20 - sw, midY - s.thin, w * 0.6, midY - s.thin);
  path.lineTo(sw, midY - s.thin);
  path.close();
  // Horizontal midbar for clearer B vs 8 distinction
  bar(path, sw, midY - s.thin * 0.3, sw * 1.5, s.thin * 0.6);
  addSerifs(path, s, [{ x: 0, y: 0 }, { x: 0, y: h - sw }]);
  return w;
}

function drawC(path, s) {
  const w = 580;
  const sw = s.sw;
  const h = s.capH;
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2 - 10;
  const ry = h / 2;
  // Outer C shape
  path.moveTo(w - 30, h * 0.82);
  path.bezierCurveTo(w * 0.7, h + 10, cx * 0.3, h + 10, 10, cy);
  path.bezierCurveTo(cx * 0.3, -10, w * 0.7, -10, w - 30, h * 0.18);
  path.lineTo(w - 30, h * 0.18 + sw);
  path.bezierCurveTo(w * 0.65, sw, cx * 0.5, sw, 10 + sw, cy);
  path.bezierCurveTo(cx * 0.5, h - sw, w * 0.65, h - sw, w - 30, h * 0.82 - sw);
  path.close();
  return w;
}

function drawD(path, s) {
  const w = 600;
  const sw = s.sw;
  const h = s.capH;
  // Left stem
  stem(path, 0, 0, sw, h);
  // Bowl
  path.moveTo(sw, h);
  path.lineTo(w * 0.45, h);
  path.bezierCurveTo(w + 20, h, w + 20, 0, w * 0.45, 0);
  path.lineTo(sw, 0);
  path.close();
  // Cutout, wound against the bowl so nonzero cuts it (#277)
  path.moveTo(sw, s.thin);
  path.lineTo(w * 0.42, s.thin);
  path.bezierCurveTo(w + 20 - sw, s.thin, w + 20 - sw, h - s.thin, w * 0.42, h - s.thin);
  path.lineTo(sw, h - s.thin);
  path.close();
  addSerifs(path, s, [{ x: 0, y: 0 }, { x: 0, y: h - sw }]);
  return w;
}

function drawE(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = s.capH;
  stem(path, 0, 0, sw, h);
  bar(path, 0, h - s.thin, w, s.thin);
  bar(path, 0, h * 0.48, w * 0.8, s.thin);
  bar(path, 0, 0, w, s.thin);
  addSerifs(path, s, [{ x: 0, y: 0 }]);
  return w;
}

function drawF(path, s) {
  const w = 480;
  const sw = s.sw;
  const h = s.capH;
  stem(path, 0, 0, sw, h);
  bar(path, 0, h - s.thin, w, s.thin);
  bar(path, 0, h * 0.48, w * 0.75, s.thin);
  addSerifs(path, s, [{ x: 0, y: 0 }]);
  return w;
}

function drawG(path, s) {
  const w = 620;
  const sw = s.sw;
  const h = s.capH;
  const cx = w / 2;
  const cy = h / 2;
  // Outer C shape
  path.moveTo(w - 20, h * 0.82);
  path.bezierCurveTo(w * 0.7, h + 10, cx * 0.3, h + 10, 10, cy);
  path.bezierCurveTo(cx * 0.3, -10, w * 0.7, -10, w - 20, h * 0.18);
  path.lineTo(w - 20, h * 0.18 + sw);
  path.bezierCurveTo(w * 0.65, sw, cx * 0.5, sw, 10 + sw, cy);
  path.bezierCurveTo(cx * 0.5, h - sw, w * 0.65, h - sw, w - 20, h * 0.82 - sw);
  path.close();
  // Horizontal bar + vertical stub
  bar(path, w * 0.45, cy - s.thin / 2, w * 0.55 - 20, s.thin);
  stem(path, w - 20 - sw, 0, sw, cy);
  return w;
}

function drawH(path, s) {
  const w = 580;
  const sw = s.sw;
  const h = s.capH;
  stem(path, 0, 0, sw, h);
  stem(path, w - sw, 0, sw, h);
  bar(path, 0, h * 0.48, w, s.thin);
  addSerifs(path, s, [{ x: 0, y: 0 }, { x: w - sw, y: 0 }, { x: 0, y: h - sw }, { x: w - sw, y: h - sw }]);
  return w;
}

function drawI(path, s) {
  // I must be clearly distinct from l and 1
  const sw = s.sw;
  const h = s.capH;
  if (s.concept === 'B') {
    const w = 300;
    const barW = w;
    stem(path, (w - sw) / 2, 0, sw, h);
    bar(path, 0, h - s.thin, barW, s.thin);
    bar(path, 0, 0, barW, s.thin);
    return w;
  }
  const w = 320;
  const barW = w;
  const barH = s.thin * 1.1;
  stem(path, (w - sw) / 2, barH, sw, h - barH * 2);
  bar(path, (w - barW) / 2, h - barH, barW, barH);
  bar(path, (w - barW) / 2, 0, barW, barH);
  addSerifs(path, s, [
    { x: (w - sw) / 2, y: barH },
    { x: (w - sw) / 2, y: h - barH - s.thin * 0.4 },
  ]);
  return w;
}

function drawJ(path, s) {
  const w = 400;
  const sw = s.sw;
  const h = s.capH;
  const hookR = w * 0.4;
  // Stem (right side)
  stem(path, w - sw, hookR, sw, h - hookR);
  // Top bar
  bar(path, w * 0.3, h - s.thin, w * 0.7, s.thin);
  // Hook at bottom
  path.moveTo(w - sw, hookR);
  path.bezierCurveTo(w - sw, 0, w * 0.3, -10, 10, hookR * 0.6);
  path.lineTo(10 + sw, hookR * 0.7);
  path.bezierCurveTo(w * 0.35, sw, w, sw, w, hookR);
  path.close();
  return w;
}

function drawK(path, s) {
  const w = 560;
  const sw = s.sw;
  const h = s.capH;
  const midY = h * 0.45;
  stem(path, 0, 0, sw, h);
  // Upper diagonal
  path.moveTo(w, h);
  path.lineTo(w - sw, h);
  path.lineTo(sw, midY + sw * 0.3);
  path.lineTo(sw, midY + sw * 0.3 + s.thin);
  path.close();
  // Lower diagonal
  path.moveTo(w - 10, 0);
  path.lineTo(w - 10 - sw, 0);
  path.lineTo(sw, midY - sw * 0.2);
  path.lineTo(sw, midY - sw * 0.2 + s.thin);
  path.close();
  addSerifs(path, s, [{ x: 0, y: 0 }]);
  return w;
}

function drawL(path, s) {
  const w = 480;
  const sw = s.sw;
  const h = s.capH;
  stem(path, 0, 0, sw, h);
  bar(path, 0, 0, w, s.thin);
  addSerifs(path, s, [{ x: 0, y: h - sw }]);
  return w;
}

function drawM(path, s) {
  const w = 700;
  const sw = s.sw;
  const h = s.capH;
  const mid = w / 2;
  // Left stem
  stem(path, 0, 0, sw, h);
  // Right stem
  stem(path, w - sw, 0, sw, h);
  // Left diagonal
  path.moveTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(mid, h * 0.3);
  path.lineTo(mid - sw / 2, h * 0.3);
  path.close();
  // Right diagonal
  path.moveTo(w, h);
  path.lineTo(w - sw, h);
  path.lineTo(mid, h * 0.3);
  path.lineTo(mid + sw / 2, h * 0.3);
  path.close();
  addSerifs(path, s, [{ x: 0, y: 0 }, { x: w - sw, y: 0 }]);
  return w;
}

function drawN(path, s) {
  const w = 600;
  const sw = s.sw;
  const h = s.capH;
  stem(path, 0, 0, sw, h);
  stem(path, w - sw, 0, sw, h);
  // Diagonal
  path.moveTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(w, 0);
  path.lineTo(w - sw, 0);
  path.close();
  addSerifs(path, s, [{ x: 0, y: 0 }, { x: w - sw, y: 0 }]);
  return w;
}

function drawO(path, s) {
  const w = s.concept === 'B' ? 620 : 640;
  const h = s.capH;
  const cx = w / 2;
  const cy = h / 2;
  if (s.concept === 'B') {
    const r = Math.min(cx, cy) - 5;
    circleRing(path, cx, cy, r, s.sw);
    return w;
  }
  ellipseRing(path, cx, cy, cx - 10, cy - 5, s.sw);
  return w;
}

function drawP(path, s) {
  const w = 540;
  const sw = s.sw;
  const h = s.capH;
  const midY = h * 0.45;
  stem(path, 0, 0, sw, h);
  // Bowl
  path.moveTo(sw, h);
  path.lineTo(w * 0.55, h);
  path.bezierCurveTo(w + 10, h, w + 10, midY, w * 0.55, midY);
  path.lineTo(sw, midY);
  path.close();
  // Cutout, wound against the bowl so nonzero cuts it (#277)
  path.moveTo(sw, midY + s.thin);
  path.lineTo(w * 0.5, midY + s.thin);
  path.bezierCurveTo(w + 10 - sw, midY + s.thin, w + 10 - sw, h - s.thin, w * 0.5, h - s.thin);
  path.lineTo(sw, h - s.thin);
  path.close();
  addSerifs(path, s, [{ x: 0, y: 0 }]);
  return w;
}

function drawQ(path, s) {
  const w = 620;
  const h = s.capH;
  const cx = w / 2;
  const cy = h / 2;
  // O shape
  if (s.concept === 'B') {
    const r = Math.min(cx, cy) - 5;
    circleRing(path, cx, cy, r, s.sw);
  } else {
    ellipseRing(path, cx, cy, cx - 10, cy - 5, s.sw);
  }
  // Tail
  path.moveTo(cx + 40, cy * 0.5);
  path.lineTo(cx + 40 + s.sw, cy * 0.5);
  path.lineTo(w + 10, -50);
  path.lineTo(w + 10 - s.sw, -50);
  path.close();
  return w + 30;
}

function drawR(path, s) {
  const w = 560;
  const sw = s.sw;
  const h = s.capH;
  const midY = h * 0.48;
  stem(path, 0, 0, sw, h);
  // Bowl
  path.moveTo(sw, h);
  path.lineTo(w * 0.55, h);
  path.bezierCurveTo(w, h, w, midY, w * 0.55, midY);
  path.lineTo(sw, midY);
  path.close();
  // Bowl cutout, wound against the bowl so nonzero cuts it (#277)
  path.moveTo(sw, midY + s.thin);
  path.lineTo(w * 0.5, midY + s.thin);
  path.bezierCurveTo(w - sw, midY + s.thin, w - sw, h - s.thin, w * 0.5, h - s.thin);
  path.lineTo(sw, h - s.thin);
  path.close();
  // Leg
  path.moveTo(sw + 60, midY);
  path.lineTo(sw + 60 + sw, midY);
  path.lineTo(w, 0);
  path.lineTo(w - sw, 0);
  path.close();
  addSerifs(path, s, [{ x: 0, y: 0 }]);
  return w;
}

function drawS(path, s) {
  const w = 520;
  const sw = s.sw;
  const h = s.capH;
  const midY = h * 0.52;
  // S shape using Bezier curves - outer
  path.moveTo(w - 40, h * 0.85);
  path.bezierCurveTo(w * 0.7, h + 15, 10, h + 15, 10, h * 0.7);
  path.bezierCurveTo(10, midY + 20, w - 10, midY + 20, w - 10, h * 0.3);
  path.bezierCurveTo(w - 10, -15, 10 + sw, -15, 40, h * 0.15);
  // inner return
  path.lineTo(40 + sw * 0.7, h * 0.15 + sw * 0.5);
  path.bezierCurveTo(10 + sw * 2, sw, w - 10 - sw, sw, w - 10 - sw, h * 0.3);
  path.bezierCurveTo(w - 10 - sw, midY, 10 + sw, midY, 10 + sw, h * 0.7);
  path.bezierCurveTo(10 + sw, h - sw, w * 0.6, h - sw, w - 40 - sw * 0.5, h * 0.85 - sw * 0.5);
  path.close();
  return w;
}

function drawT(path, s) {
  const w = 520;
  const sw = s.sw;
  const h = s.capH;
  stem(path, (w - sw) / 2, 0, sw, h);
  bar(path, 0, h - s.thin, w, s.thin);
  addSerifs(path, s, [{ x: (w - sw) / 2, y: 0 }]);
  return w;
}

function drawU(path, s) {
  const w = 580;
  const sw = s.sw;
  const h = s.capH;
  const hookR = h * 0.35;
  // Left stem
  stem(path, 0, hookR, sw, h - hookR);
  // Right stem
  stem(path, w - sw, hookR, sw, h - hookR);
  // Bottom curve - outer
  path.moveTo(0, hookR);
  path.bezierCurveTo(0, -15, w, -15, w, hookR);
  path.lineTo(w - sw, hookR);
  path.bezierCurveTo(w - sw, sw, sw, sw, sw, hookR);
  path.close();
  addSerifs(path, s, [{ x: 0, y: h - sw }, { x: w - sw, y: h - sw }]);
  return w;
}

function drawV(path, s) {
  const w = 600;
  const sw = s.sw;
  const h = s.capH;
  const mid = w / 2;
  path.moveTo(mid, 0);
  path.lineTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(mid, sw * 1.2);
  path.lineTo(w - sw, h);
  path.lineTo(w, h);
  path.close();
  addSerifs(path, s, []);
  return w;
}

function drawW(path, s) {
  const w = 780;
  const sw = s.sw;
  const h = s.capH;
  const q = w / 4;
  path.moveTo(q, 0);
  path.lineTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(q, sw * 1.5);
  path.lineTo(q * 2 - sw / 2, h * 0.65);
  path.lineTo(q * 2 + sw / 2, h * 0.65);
  path.lineTo(q * 3, sw * 1.5);
  path.lineTo(w - sw, h);
  path.lineTo(w, h);
  path.lineTo(q * 3, 0);
  path.lineTo(q * 2 + sw / 2, h * 0.55);
  path.lineTo(q * 2 - sw / 2, h * 0.55);
  path.close();
  return w;
}

function drawX(path, s) {
  const w = 560;
  const sw = s.sw;
  const h = s.capH;
  const cx = w / 2;
  const cy = h / 2;
  // Forward diagonal
  path.moveTo(0, 0);
  path.lineTo(cx - sw / 2, cy - sw * 0.3);
  path.lineTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(cx, cy + sw * 0.3);
  path.lineTo(sw, 0);
  path.close();
  // Backward diagonal
  path.moveTo(w, 0);
  path.lineTo(cx + sw / 2, cy - sw * 0.3);
  path.lineTo(w, h);
  path.lineTo(w - sw, h);
  path.lineTo(cx, cy + sw * 0.3);
  path.lineTo(w - sw, 0);
  path.close();
  return w;
}

function drawY(path, s) {
  const w = 560;
  const sw = s.sw;
  const h = s.capH;
  const cx = w / 2;
  const junctionY = h * 0.45;
  // Stem below junction
  stem(path, cx - sw / 2, 0, sw, junctionY);
  // Left arm
  path.moveTo(cx - sw / 2, junctionY);
  path.lineTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(cx, junctionY + sw * 0.5);
  path.close();
  // Right arm
  path.moveTo(cx + sw / 2, junctionY);
  path.lineTo(w, h);
  path.lineTo(w - sw, h);
  path.lineTo(cx, junctionY + sw * 0.5);
  path.close();
  addSerifs(path, s, [{ x: cx - sw / 2, y: 0 }]);
  return w;
}

function drawZ(path, s) {
  const w = 520;
  const sw = s.sw;
  const h = s.capH;
  bar(path, 0, h - s.thin, w, s.thin);
  bar(path, 0, 0, w, s.thin);
  // Diagonal
  path.moveTo(0, 0);
  path.lineTo(0, s.thin + 10);
  path.lineTo(w - sw, h - s.thin);
  path.lineTo(w, h - s.thin);
  path.lineTo(w, h - s.thin - 10);
  path.lineTo(sw, s.thin);
  path.close();
  return w;
}

// ---------------------------------------------------------------------------
// LOWERCASE LETTER DRAWING FUNCTIONS
// ---------------------------------------------------------------------------

function draw_a(path, s) {
  const w = 480;
  const sw = s.sw;
  const h = s.xH;
  // Right stem
  stem(path, w - sw, 0, sw, h);
  // Bowl
  const cx = w / 2 - sw * 0.1;
  const cy = h / 2;
  const rx = cx - 10;
  const ry = cy - 5;
  ellipseRing(path, cx, cy, rx, ry, sw);
  return w;
}

function draw_b(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = s.xH;
  // Left stem (full ascender height)
  stem(path, 0, 0, sw, s.capH);
  // Bowl
  const cx = w / 2 + sw * 0.2;
  const cy = h / 2;
  const rx = w / 2 - sw * 0.2 - 5;
  const ry = cy - 5;
  ellipseRing(path, cx, cy, rx, ry, sw);
  return w;
}

function draw_c(path, s) {
  const w = 440;
  const h = s.xH;
  const cx = w / 2 + 10;
  const cy = h / 2;
  // C shape
  path.moveTo(w - 15, h * 0.78);
  path.bezierCurveTo(w * 0.7, h + 5, cx * 0.4, h + 5, 10, cy);
  path.bezierCurveTo(cx * 0.4, -5, w * 0.7, -5, w - 15, h * 0.22);
  path.lineTo(w - 15, h * 0.22 + s.sw);
  path.bezierCurveTo(w * 0.6, s.sw, cx * 0.55, s.sw, 10 + s.sw, cy);
  path.bezierCurveTo(cx * 0.55, h - s.sw, w * 0.6, h - s.sw, w - 15, h * 0.78 - s.sw);
  path.close();
  return w;
}

function draw_d(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = s.xH;
  // Right stem (full ascender)
  stem(path, w - sw, 0, sw, s.capH);
  // Bowl
  const cx = w / 2 - sw * 0.2;
  const cy = h / 2;
  const rx = w / 2 - sw * 0.2 - 5;
  const ry = cy - 5;
  ellipseRing(path, cx, cy, rx, ry, sw);
  return w;
}

function draw_e(path, s) {
  const w = 470;
  const sw = s.sw;
  const h = s.xH;
  const cx = w / 2;
  const cy = h / 2;
  const midY = h * 0.52;
  // Outer shape
  path.moveTo(w - 15, midY);
  path.lineTo(w - 15, midY + s.thin);
  // Continue around as C but with bar
  path.bezierCurveTo(w - 15, h + 5, 10, h + 5, 10, cy);
  path.bezierCurveTo(10, -5, w - 15, -5, w - 15, h * 0.22);
  path.lineTo(w - 15, h * 0.22 + sw);
  path.bezierCurveTo(w * 0.6, sw, cx * 0.5, sw, 10 + sw, cy);
  path.bezierCurveTo(10 + sw, h - sw, w - sw, h - sw, w - 15, midY + s.thin);
  // This is getting complex; let's simplify
  path.close();
  // Crossbar
  bar(path, 10 + sw * 0.5, midY, w - 20 - sw, s.thin);
  return w;
}

function draw_f(path, s) {
  const w = 320;
  const sw = s.sw;
  const h = s.xH;
  const ascH = s.capH;
  // Stem
  stem(path, 0, 0, sw, ascH - 80);
  // Hook top
  path.moveTo(0, ascH - 80);
  path.bezierCurveTo(0, ascH + 10, w + 20, ascH + 10, w, ascH * 0.85);
  path.lineTo(w - sw, ascH * 0.87);
  path.bezierCurveTo(w, ascH, sw, ascH - 10, sw, ascH - 80);
  path.close();
  // Crossbar at x-height
  bar(path, -sw * 0.3, h - s.thin / 2, w + sw * 0.3, s.thin);
  return w;
}

function draw_g(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = s.xH;
  // Right stem down to descender
  stem(path, w - sw, s.descY + 80, sw, h - 80);
  // Bowl
  const cx = w / 2 - sw * 0.1;
  const cy = h / 2;
  const rx = cx - 5;
  const ry = cy - 5;
  ellipseRing(path, cx, cy, rx, ry, sw);
  // Descender hook
  path.moveTo(w, s.descY + 80);
  path.bezierCurveTo(w, s.descY - 10, 10, s.descY - 10, 10, s.descY + 60);
  path.lineTo(10 + sw, s.descY + 55);
  path.bezierCurveTo(10 + sw, s.descY + sw, w - sw, s.descY + sw, w - sw, s.descY + 80);
  path.close();
  return w;
}

function draw_h(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = s.xH;
  // Left stem (ascender height)
  stem(path, 0, 0, sw, s.capH);
  // Right stem
  stem(path, w - sw, 0, sw, h);
  // Shoulder
  path.moveTo(0, h);
  path.lineTo(sw, h);
  path.bezierCurveTo(sw, h + 20, w - sw, h + 20, w - sw, h);
  path.lineTo(w, h);
  path.bezierCurveTo(w, h + 20 + s.thin, 0, h + 20 + s.thin, 0, h);
  path.close();
  return w;
}

function draw_i(path, s) {
  const w = 200;
  const sw = s.sw;
  const h = s.xH;
  const cx = w / 2;
  // Stem
  stem(path, cx - sw / 2, 0, sw, h);
  // Dot
  const dotR = sw * 0.55;
  circle(path, cx, h + dotR + 40, dotR);
  addSerifs(path, s, [{ x: cx - sw / 2, y: 0 }]);
  return w;
}

function draw_j(path, s) {
  const w = 220;
  const sw = s.sw;
  const h = s.xH;
  const cx = w / 2 + 20;
  // Stem
  stem(path, cx - sw / 2, s.descY + 80, sw, h - 80);
  // Dot
  const dotR = sw * 0.55;
  circle(path, cx, h + dotR + 40, dotR);
  // Hook
  path.moveTo(cx + sw / 2, s.descY + 80);
  path.bezierCurveTo(cx + sw / 2, s.descY - 10, -20, s.descY - 10, -10, s.descY + 50);
  path.lineTo(-10 + sw, s.descY + 50);
  path.bezierCurveTo(-10 + sw, s.descY + sw, cx - sw / 2, s.descY + sw, cx - sw / 2, s.descY + 80);
  path.close();
  return w;
}

function draw_k(path, s) {
  const w = 460;
  const sw = s.sw;
  const h = s.xH;
  const midY = h * 0.45;
  // Left stem (ascender)
  stem(path, 0, 0, sw, s.capH);
  // Upper diagonal
  path.moveTo(w - 10, h);
  path.lineTo(w - 10 - sw, h);
  path.lineTo(sw, midY + sw * 0.2);
  path.lineTo(sw, midY + sw * 0.2 + s.thin);
  path.close();
  // Lower diagonal
  path.moveTo(w - 10, 0);
  path.lineTo(w - 10 - sw, 0);
  path.lineTo(sw, midY - sw * 0.1);
  path.lineTo(sw, midY - sw * 0.1 + s.thin);
  path.close();
  return w;
}

function draw_l(path, s) {
  // l (lowercase L) - must be distinct from I and 1
  const sw = s.sw;
  const h = s.capH;
  if (s.concept === 'B' || s.concept === 'C') {
    const w = 250;
    stem(path, 0, sw, sw, h - sw);
    path.moveTo(0, sw);
    path.bezierCurveTo(0, -10, w, -10, w, sw * 0.8);
    path.lineTo(w, sw * 0.8 + s.thin);
    path.bezierCurveTo(w - sw * 0.5, sw, sw, sw * 0.5, sw, sw);
    path.close();
    return w;
  }
  const w = 260;
  const stemX = (w - sw) / 2 - 20;
  stem(path, stemX, sw * 1.2, sw, h - sw * 1.2);
  addSerifs(path, s, [{ x: stemX, y: h - sw }]);
  path.moveTo(stemX, sw * 1.2);
  path.bezierCurveTo(stemX, 0, stemX + sw * 0.5, -5, stemX + sw, 0);
  path.lineTo(w - 10, 0);
  path.lineTo(w - 10, s.thin);
  path.lineTo(stemX + sw, s.thin);
  path.bezierCurveTo(stemX + sw, sw * 0.6, stemX + sw, sw * 1.2, stemX + sw, sw * 1.2);
  path.close();
  return w;
}

function draw_m(path, s) {
  const w = 740;
  const sw = s.sw;
  const h = s.xH;
  const midX = (w - sw) / 2;
  stem(path, 0, 0, sw, h);
  stem(path, midX, 0, sw, h - sw * 0.3);
  stem(path, w - sw, 0, sw, h);
  // Left arch (taller than n to distinguish rn from m)
  path.moveTo(0, h);
  path.lineTo(sw, h);
  path.bezierCurveTo(sw, h + 40, midX, h + 40, midX, h - sw * 0.3);
  path.lineTo(midX + sw, h - sw * 0.3);
  path.bezierCurveTo(midX + sw, h + 40 + s.thin, -s.thin, h + 40 + s.thin, 0, h);
  path.close();
  // Right arch
  path.moveTo(midX, h - sw * 0.3);
  path.lineTo(midX + sw, h - sw * 0.3);
  path.bezierCurveTo(midX + sw, h + 40, w - sw, h + 40, w - sw, h);
  path.lineTo(w, h);
  path.bezierCurveTo(w, h + 40 + s.thin, midX - s.thin, h + 40 + s.thin, midX, h - sw * 0.3);
  path.close();
  return w;
}

function draw_n(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = s.xH;
  stem(path, 0, 0, sw, h);
  stem(path, w - sw, 0, sw, h);
  // Arch
  path.moveTo(0, h);
  path.lineTo(sw, h);
  path.bezierCurveTo(sw, h + 20, w - sw, h + 20, w - sw, h);
  path.lineTo(w, h);
  path.bezierCurveTo(w, h + 20 + s.thin, 0, h + 20 + s.thin, 0, h);
  path.close();
  return w;
}

function draw_o(path, s) {
  const w = 480;
  const h = s.xH;
  const cx = w / 2;
  const cy = h / 2;
  if (s.concept === 'B') {
    const r = Math.min(cx, cy) - 5;
    circleRing(path, cx, cy, r, s.sw);
  } else {
    ellipseRing(path, cx, cy, cx - 10, cy - 5, s.sw);
  }
  return w;
}

function draw_p(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = s.xH;
  // Left stem (extends to descender)
  stem(path, 0, s.descY, sw, h - s.descY);
  // Bowl
  const cx = w / 2 + sw * 0.2;
  const cy = h / 2;
  const rx = w / 2 - sw * 0.2 - 5;
  const ry = cy - 5;
  ellipseRing(path, cx, cy, rx, ry, sw);
  return w;
}

function draw_q(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = s.xH;
  // Right stem (extends to descender)
  stem(path, w - sw, s.descY, sw, h - s.descY);
  // Bowl
  const cx = w / 2 - sw * 0.2;
  const cy = h / 2;
  const rx = w / 2 - sw * 0.2 - 5;
  const ry = cy - 5;
  ellipseRing(path, cx, cy, rx, ry, sw);
  return w;
}

function draw_r(path, s) {
  const w = 340;
  const sw = s.sw;
  const h = s.xH;
  stem(path, 0, 0, sw, h);
  // Shoulder (no full bowl)
  path.moveTo(sw, h);
  path.bezierCurveTo(sw, h + 15, w, h + 10, w, h * 0.7);
  path.lineTo(w - sw, h * 0.72);
  path.bezierCurveTo(w - sw, h, sw + s.thin, h + s.thin, sw, h);
  path.close();
  return w;
}

function draw_s(path, s) {
  const w = 420;
  const sw = s.sw;
  const h = s.xH;
  const midY = h * 0.52;
  // S using Bezier curves
  path.moveTo(w - 30, h * 0.83);
  path.bezierCurveTo(w * 0.65, h + 10, 15, h + 10, 15, h * 0.68);
  path.bezierCurveTo(15, midY + 15, w - 15, midY + 15, w - 15, h * 0.32);
  path.bezierCurveTo(w - 15, -10, 15 + sw, -10, 35, h * 0.17);
  path.lineTo(35 + sw * 0.6, h * 0.17 + sw * 0.4);
  path.bezierCurveTo(15 + sw * 1.5, sw, w - 15 - sw, sw, w - 15 - sw, h * 0.32);
  path.bezierCurveTo(w - 15 - sw, midY, 15 + sw, midY, 15 + sw, h * 0.68);
  path.bezierCurveTo(15 + sw, h - sw, w * 0.55, h - sw, w - 30 - sw * 0.4, h * 0.83 - sw * 0.4);
  path.close();
  return w;
}

function draw_t(path, s) {
  const w = 320;
  const sw = s.sw;
  const h = s.xH;
  const ascH = s.capH * 0.85;
  stem(path, (w - sw) / 2 - 10, 0, sw, ascH);
  // Crossbar
  bar(path, 0, h - s.thin / 2, w, s.thin);
  // Bottom tail
  path.moveTo((w - sw) / 2 - 10 + sw, 0);
  path.bezierCurveTo((w - sw) / 2 - 10 + sw, -10, w, -10, w, sw * 0.5);
  path.lineTo(w, sw * 0.5 + s.thin);
  path.bezierCurveTo(w - sw * 0.5, sw * 0.3, (w - sw) / 2 - 10 + sw + s.thin, sw * 0.5, (w - sw) / 2 - 10 + sw, sw);
  path.close();
  return w;
}

function draw_u(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = s.xH;
  const hookR = h * 0.35;
  stem(path, 0, hookR, sw, h - hookR);
  stem(path, w - sw, 0, sw, h);
  // Bottom curve
  path.moveTo(0, hookR);
  path.bezierCurveTo(0, -10, w - sw, -10, w - sw, hookR);
  path.lineTo(w - sw, hookR);
  path.bezierCurveTo(w - sw, sw, sw, sw, sw, hookR);
  path.close();
  return w;
}

function draw_v(path, s) {
  const w = 480;
  const sw = s.sw;
  const h = s.xH;
  const mid = w / 2;
  path.moveTo(mid, 0);
  path.lineTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(mid, sw * 1.2);
  path.lineTo(w - sw, h);
  path.lineTo(w, h);
  path.close();
  return w;
}

function draw_w(path, s) {
  const w = 650;
  const sw = s.sw;
  const h = s.xH;
  const q = w / 4;
  path.moveTo(q, 0);
  path.lineTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(q, sw * 1.3);
  path.lineTo(q * 2 - sw / 2, h * 0.6);
  path.lineTo(q * 2 + sw / 2, h * 0.6);
  path.lineTo(q * 3, sw * 1.3);
  path.lineTo(w - sw, h);
  path.lineTo(w, h);
  path.lineTo(q * 3, 0);
  path.lineTo(q * 2 + sw / 2, h * 0.5);
  path.lineTo(q * 2 - sw / 2, h * 0.5);
  path.close();
  return w;
}

function draw_x(path, s) {
  const w = 450;
  const sw = s.sw;
  const h = s.xH;
  const cx = w / 2;
  const cy = h / 2;
  path.moveTo(0, 0);
  path.lineTo(cx - sw / 2, cy - sw * 0.3);
  path.lineTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(cx, cy + sw * 0.3);
  path.lineTo(sw, 0);
  path.close();
  path.moveTo(w, 0);
  path.lineTo(cx + sw / 2, cy - sw * 0.3);
  path.lineTo(w, h);
  path.lineTo(w - sw, h);
  path.lineTo(cx, cy + sw * 0.3);
  path.lineTo(w - sw, 0);
  path.close();
  return w;
}

function draw_y(path, s) {
  const w = 480;
  const sw = s.sw;
  const h = s.xH;
  const cx = w / 2;
  const junctionY = h * 0.3;
  // Stem below junction going to descender
  stem(path, cx - sw / 2, s.descY, sw, junctionY - s.descY);
  // Left arm
  path.moveTo(cx - sw / 2, junctionY);
  path.lineTo(0, h);
  path.lineTo(sw, h);
  path.lineTo(cx, junctionY + sw * 0.4);
  path.close();
  // Right arm
  path.moveTo(cx + sw / 2, junctionY);
  path.lineTo(w, h);
  path.lineTo(w - sw, h);
  path.lineTo(cx, junctionY + sw * 0.4);
  path.close();
  return w;
}

function draw_z(path, s) {
  const w = 430;
  const sw = s.sw;
  const h = s.xH;
  bar(path, 0, h - s.thin, w, s.thin);
  bar(path, 0, 0, w, s.thin);
  path.moveTo(0, 0);
  path.lineTo(0, s.thin + 8);
  path.lineTo(w - sw, h - s.thin);
  path.lineTo(w, h - s.thin);
  path.lineTo(w, h - s.thin - 8);
  path.lineTo(sw, s.thin);
  path.close();
  return w;
}

// ---------------------------------------------------------------------------
// DIGIT DRAWING FUNCTIONS
// ---------------------------------------------------------------------------

function draw0(path, s) {
  // 0 must be distinct from O - diagonal slash
  const w = 520;
  const h = DIGIT_HEIGHT;
  const cx = w / 2;
  const cy = h / 2;
  const rx = cx - 10;
  const ry = cy - 5;
  if (s.concept === 'B') {
    circleRing(path, cx, cy, Math.min(cx, cy) - 5, s.sw);
  } else {
    ellipseRing(path, cx, cy, rx, ry, s.sw);
  }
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

function draw1(path, s) {
  // 1 must be distinct from I and l
  const w = 340;
  const sw = s.sw;
  const h = DIGIT_HEIGHT;
  const sx = w * 0.48;
  stem(path, sx, 0, sw, h);
  bar(path, 20, 0, w - 40, s.thin);
  path.moveTo(sx, h);
  path.lineTo(sx - sw * 2.0, h * 0.77);
  path.lineTo(sx - sw * 2.0, h * 0.77 + s.thin);
  path.lineTo(sx, h - s.thin * 0.5);
  path.close();
  return w;
}

function draw2(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = DIGIT_HEIGHT;
  bar(path, 0, 0, w, s.thin);
  // Top curve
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

function draw3(path, s) {
  const w = 490;
  const sw = s.sw;
  const h = DIGIT_HEIGHT;
  const midY = h * 0.5;
  // Top half
  path.moveTo(30, h * 0.85);
  path.bezierCurveTo(sw * 2, h + 10, w, h + 10, w - 10, h * 0.75);
  path.bezierCurveTo(w, midY + sw, w * 0.5, midY, w * 0.4, midY);
  path.lineTo(w * 0.4, midY + s.thin);
  path.bezierCurveTo(w * 0.5, midY + s.thin, w - sw, midY + sw, w - 10 - sw, h * 0.75);
  path.bezierCurveTo(w - sw, h - sw, sw * 3, h - sw, 30 + sw * 0.5, h * 0.85 - sw * 0.4);
  path.close();
  // Bottom half
  path.moveTo(w * 0.4, midY);
  path.bezierCurveTo(w * 0.55, midY, w + 10, midY - sw, w - 10, h * 0.25);
  path.bezierCurveTo(w, -10, sw * 2, -10, 30, h * 0.15);
  path.lineTo(30 + sw * 0.5, h * 0.15 + sw * 0.4);
  path.bezierCurveTo(sw * 3, sw, w - sw, sw, w - 10 - sw, h * 0.25);
  path.bezierCurveTo(w + 10 - sw, midY - sw * 2, w * 0.55, midY - s.thin, w * 0.4, midY - s.thin);
  path.close();
  return w;
}

function draw4(path, s) {
  const w = 520;
  const sw = s.sw;
  const h = DIGIT_HEIGHT;
  const crossY = h * 0.35;
  // Vertical stem (right)
  stem(path, w - sw - 30, 0, sw, h);
  // Horizontal bar
  bar(path, 0, crossY, w, s.thin);
  // Diagonal
  path.moveTo(0, crossY + s.thin);
  path.lineTo(sw, crossY + s.thin);
  path.lineTo(w - sw - 30, h);
  path.lineTo(w - sw * 2 - 30, h);
  path.close();
  return w;
}

function draw5(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = DIGIT_HEIGHT;
  const midY = h * 0.52;
  // Top bar
  bar(path, 10, h - s.thin, w - 20, s.thin);
  // Left vertical
  stem(path, 10, midY, sw, h - midY - s.thin);
  // Bottom bowl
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

function draw6(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = DIGIT_HEIGHT;
  const bowlCy = h * 0.3;
  const bowlRy = h * 0.28;
  const bowlRx = (w - 20) / 2;
  const cx = w / 2;
  // Bowl
  ellipseRing(path, cx, bowlCy, bowlRx, bowlRy, sw);
  // Tail going up-left
  path.moveTo(15, bowlCy + bowlRy * 0.3);
  path.bezierCurveTo(5, h * 0.7, w * 0.3, h + 10, w - 30, h * 0.82);
  path.lineTo(w - 30 - sw * 0.5, h * 0.82 - sw * 0.5);
  path.bezierCurveTo(w * 0.35, h - sw, 5 + sw, h * 0.65, 15 + sw, bowlCy + bowlRy * 0.3);
  path.close();
  return w;
}

function draw7(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = DIGIT_HEIGHT;
  bar(path, 0, h - s.thin, w, s.thin);
  // Diagonal
  path.moveTo(w - 10, h);
  path.lineTo(w, h);
  path.lineTo(w * 0.35, 0);
  path.lineTo(w * 0.35 - sw, 0);
  path.close();
  return w;
}

function draw8(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = DIGIT_HEIGHT;
  const midY = h * 0.52;
  const cx = w / 2;
  // Top bowl
  const topRy = (h - midY) / 2;
  const topRx = (w - 30) / 2 - 10;
  ellipseRing(path, cx, midY + topRy, topRx, topRy, sw);
  // Bottom bowl (slightly wider)
  const botRy = midY / 2;
  const botRx = (w - 20) / 2;
  ellipseRing(path, cx, botRy, botRx, botRy, sw);
  return w;
}

function draw9(path, s) {
  const w = 500;
  const sw = s.sw;
  const h = DIGIT_HEIGHT;
  const bowlCy = h * 0.7;
  const bowlRy = h * 0.28;
  const bowlRx = (w - 20) / 2;
  const cx = w / 2;
  // Bowl
  ellipseRing(path, cx, bowlCy, bowlRx, bowlRy, sw);
  // Tail going down-right
  path.moveTo(w - 15, bowlCy - bowlRy * 0.3);
  path.bezierCurveTo(w - 5, h * 0.3, w * 0.7, -10, 30, h * 0.18);
  path.lineTo(30 + sw * 0.5, h * 0.18 + sw * 0.5);
  path.bezierCurveTo(w * 0.65, sw, w - 5 - sw, h * 0.35, w - 15 - sw, bowlCy - bowlRy * 0.3);
  path.close();
  return w;
}

// ---------------------------------------------------------------------------
// PUNCTUATION DRAWING FUNCTIONS
// ---------------------------------------------------------------------------

function drawPeriod(path, s) {
  const w = 200;
  const dotR = s.sw * 0.55;
  if (s.concept === 'B') {
    circle(path, w / 2, dotR, dotR);
  } else {
    rect(path, w / 2 - dotR, 0, dotR * 2, dotR * 2);
  }
  return w;
}

function drawComma(path, s) {
  const w = 200;
  const dotR = s.sw * 0.55;
  const cx = w / 2;
  circle(path, cx, dotR + 10, dotR);
  // Tail
  path.moveTo(cx + dotR * 0.3, 10);
  path.lineTo(cx + dotR * 0.6, 10);
  path.lineTo(cx - dotR * 0.5, -dotR * 2.5);
  path.lineTo(cx - dotR * 0.8, -dotR * 2.2);
  path.close();
  return w;
}

function drawExclamation(path, s) {
  const w = 200;
  const sw = s.sw;
  const h = s.capH;
  const cx = w / 2;
  const dotR = sw * 0.55;
  // Dot
  circle(path, cx, dotR, dotR);
  // Stem (tapers slightly)
  path.moveTo(cx - sw / 2, h);
  path.lineTo(cx + sw / 2, h);
  path.lineTo(cx + sw * 0.3, dotR * 2.5);
  path.lineTo(cx - sw * 0.3, dotR * 2.5);
  path.close();
  return w;
}

function drawQuestion(path, s) {
  const w = 450;
  const sw = s.sw;
  const h = s.capH;
  const cx = w / 2;
  const dotR = sw * 0.55;
  // Dot
  circle(path, cx, dotR, dotR);
  // Stem
  stem(path, cx - sw / 2, dotR * 2.5, sw, h * 0.25);
  // Top curve
  path.moveTo(cx - sw / 2, h * 0.25 + dotR * 2.5);
  path.bezierCurveTo(cx * 0.5, h * 0.35, 10, h * 0.55, 10, h * 0.75);
  path.bezierCurveTo(10, h + 10, w - 10, h + 10, w - 10, h * 0.72);
  path.bezierCurveTo(w - 10, h * 0.45, cx + sw, h * 0.35, cx + sw / 2, h * 0.25 + dotR * 2.5);
  path.close();
  // Counter. Wound in the opposite direction to the outer curve above, so the
  // nonzero fill rule cuts it out instead of filling it in (#275).
  path.moveTo(cx + sw * 0.3, h * 0.3 + dotR * 2.5);
  path.bezierCurveTo(cx + sw * 0.5, h * 0.42, w - 10 - sw, h * 0.5, w - 10 - sw, h * 0.72);
  path.bezierCurveTo(w - 10 - sw, h - sw, 10 + sw, h - sw, 10 + sw, h * 0.75);
  path.bezierCurveTo(10 + sw, h * 0.58, cx * 0.6, h * 0.4, cx - sw * 0.3, h * 0.3 + dotR * 2.5);
  path.close();
  return w;
}

function drawColon(path, s) {
  const w = 200;
  const cx = w / 2;
  const dotR = s.sw * 0.55;
  circle(path, cx, s.xH - dotR, dotR);
  circle(path, cx, dotR + 10, dotR);
  return w;
}

function drawSemicolon(path, s) {
  const w = 200;
  const cx = w / 2;
  const dotR = s.sw * 0.55;
  circle(path, cx, s.xH - dotR, dotR);
  // Bottom comma
  circle(path, cx, dotR + 10, dotR);
  path.moveTo(cx + dotR * 0.3, 10);
  path.lineTo(cx + dotR * 0.6, 10);
  path.lineTo(cx - dotR * 0.5, -dotR * 2.5);
  path.lineTo(cx - dotR * 0.8, -dotR * 2.2);
  path.close();
  return w;
}

function drawHyphen(path, s) {
  const w = 350;
  bar(path, 20, s.xH * 0.45, w - 40, s.thin);
  return w;
}

function drawApostrophe(path, s) {
  const w = 180;
  const cx = w / 2;
  const h = s.capH;
  const dotR = s.sw * 0.5;
  // Teardrop shape
  path.moveTo(cx, h);
  path.lineTo(cx + dotR, h - dotR * 2);
  path.lineTo(cx + dotR * 0.3, h - dotR * 4.5);
  path.lineTo(cx - dotR * 0.3, h - dotR * 4.5);
  path.lineTo(cx - dotR, h - dotR * 2);
  path.close();
  return w;
}

function drawQuoteSingle(path, s) {
  return drawApostrophe(path, s);
}

function drawQuoteDouble(path, s) {
  const w = 300;
  const h = s.capH;
  const dotR = s.sw * 0.45;
  const gap = dotR * 3;
  const cx1 = w / 2 - gap / 2;
  const cx2 = w / 2 + gap / 2;
  for (const cx of [cx1, cx2]) {
    path.moveTo(cx, h);
    path.lineTo(cx + dotR, h - dotR * 2);
    path.lineTo(cx + dotR * 0.3, h - dotR * 4);
    path.lineTo(cx - dotR * 0.3, h - dotR * 4);
    path.lineTo(cx - dotR, h - dotR * 2);
    path.close();
  }
  return w;
}

// ---------------------------------------------------------------------------
// Serif helper (used for concept D - Semi-Serif)
// ---------------------------------------------------------------------------
function addSerifs(path, s, positions) {
  if (s.serifLen <= 0) return;
  const sl = s.serifLen;
  const sh = s.thin * 0.4;
  for (const pos of positions) {
    // Small flare at bottom of stems
    // Left flare
    path.moveTo(pos.x, pos.y);
    path.lineTo(pos.x - sl, pos.y);
    path.lineTo(pos.x - sl, pos.y + sh);
    path.lineTo(pos.x, pos.y + sh);
    path.close();
    // Right flare
    path.moveTo(pos.x + s.sw, pos.y);
    path.lineTo(pos.x + s.sw + sl, pos.y);
    path.lineTo(pos.x + s.sw + sl, pos.y + sh);
    path.lineTo(pos.x + s.sw, pos.y + sh);
    path.close();
  }
}

// ---------------------------------------------------------------------------
// Apply concept-specific transformations to a path
// ---------------------------------------------------------------------------
function applyConceptTransform(path, concept) {
  if (concept === 'C') {
    // Game-Tech: round corners by slightly adjusting control points
    // This is a simplified approach - we'll process after path creation
    return path;
  }
  if (concept === 'A') {
    // Humanist: could add slight stroke modulation
    return path;
  }
  return path;
}

// ---------------------------------------------------------------------------
// Master glyph map
// ---------------------------------------------------------------------------

export const UPPERCASE = {
  A: drawA, B: drawB, C: drawC, D: drawD, E: drawE, F: drawF, G: drawG,
  H: drawH, I: drawI, J: drawJ, K: drawK, L: drawL, M: drawM, N: drawN,
  O: drawO, P: drawP, Q: drawQ, R: drawR, S: drawS, T: drawT, U: drawU,
  V: drawV, W: drawW, X: drawX, Y: drawY, Z: drawZ,
};

export const LOWERCASE = {
  a: draw_a, b: draw_b, c: draw_c, d: draw_d, e: draw_e, f: draw_f,
  g: draw_g, h: draw_h, i: draw_i, j: draw_j, k: draw_k, l: draw_l,
  m: draw_m, n: draw_n, o: draw_o, p: draw_p, q: draw_q, r: draw_r,
  s: draw_s, t: draw_t, u: draw_u, v: draw_v, w: draw_w, x: draw_x,
  y: draw_y, z: draw_z,
};

export const DIGITS = {
  '0': draw0, '1': draw1, '2': draw2, '3': draw3, '4': draw4,
  '5': draw5, '6': draw6, '7': draw7, '8': draw8, '9': draw9,
};

export const PUNCTUATION = {
  '.':  { fn: drawPeriod,      unicode: 0x2E },
  ',':  { fn: drawComma,       unicode: 0x2C },
  '!':  { fn: drawExclamation, unicode: 0x21 },
  '?':  { fn: drawQuestion,    unicode: 0x3F },
  ':':  { fn: drawColon,       unicode: 0x3A },
  ';':  { fn: drawSemicolon,   unicode: 0x3B },
  '-':  { fn: drawHyphen,      unicode: 0x2D },
  "'":  { fn: drawApostrophe,  unicode: 0x27 },
  '"':  { fn: drawQuoteDouble, unicode: 0x22 },
};

// ---------------------------------------------------------------------------
// Build a single concept font
// ---------------------------------------------------------------------------

export function buildFont(conceptId, familyName, styleName) {
  const style = defaultStyle(conceptId);
  const glyphs = [];

  // .notdef glyph (required, index 0)
  const notdefPath = new opentype.Path();
  rect(notdefPath, 50, 0, 400, 700);
  // cutout
  notdefPath.moveTo(100, 50);
  notdefPath.lineTo(100, 650);
  notdefPath.lineTo(400, 650);
  notdefPath.lineTo(400, 50);
  notdefPath.close();
  glyphs.push(new opentype.Glyph({
    name: '.notdef',
    unicode: 0,
    advanceWidth: 500,
    path: notdefPath,
  }));

  // Space
  glyphs.push(new opentype.Glyph({
    name: 'space',
    unicode: 32,
    advanceWidth: 250,
    path: new opentype.Path(),
  }));

  // Uppercase A-Z
  for (const [letter, drawFn] of Object.entries(UPPERCASE)) {
    const path = new opentype.Path();
    const advanceWidth = drawFn(path, style);
    applyConceptTransform(path, conceptId);
    glyphs.push(new opentype.Glyph({
      name: letter,
      unicode: letter.charCodeAt(0),
      advanceWidth: advanceWidth + 40, // side bearings
      path,
    }));
  }

  // Lowercase a-z
  for (const [letter, drawFn] of Object.entries(LOWERCASE)) {
    const path = new opentype.Path();
    const advanceWidth = drawFn(path, style);
    applyConceptTransform(path, conceptId);
    glyphs.push(new opentype.Glyph({
      name: letter,
      unicode: letter.charCodeAt(0),
      advanceWidth: advanceWidth + 40,
      path,
    }));
  }

  // Digits 0-9
  for (const [digit, drawFn] of Object.entries(DIGITS)) {
    const path = new opentype.Path();
    const advanceWidth = drawFn(path, style);
    applyConceptTransform(path, conceptId);
    glyphs.push(new opentype.Glyph({
      name: `digit${digit}`,
      unicode: digit.charCodeAt(0),
      advanceWidth: advanceWidth + 40,
      path,
    }));
  }

  // Punctuation
  for (const [char, info] of Object.entries(PUNCTUATION)) {
    const path = new opentype.Path();
    const advanceWidth = info.fn(path, style);
    applyConceptTransform(path, conceptId);
    glyphs.push(new opentype.Glyph({
      name: `uni${info.unicode.toString(16).toUpperCase().padStart(4, '0')}`,
      unicode: info.unicode,
      advanceWidth: advanceWidth + 40,
      path,
    }));
  }

  const font = new opentype.Font({
    familyName,
    styleName,
    unitsPerEm: UPM,
    ascender: ASCENDER,
    descender: DESCENDER,
    glyphs,
  });

  return font;
}

// ---------------------------------------------------------------------------
// Generate all 4 concepts
// ---------------------------------------------------------------------------

const concepts = [
  {
    id: 'A',
    familyName: 'Kognabo Concept A Humanist',
    styleName: 'Regular',
    fileName: 'KognaboConceptA-Humanist-Regular.ttf',
  },
  {
    id: 'B',
    familyName: 'Kognabo Concept B Geometric',
    styleName: 'Regular',
    fileName: 'KognaboConceptB-Geometric-Regular.ttf',
  },
  {
    id: 'C',
    familyName: 'Kognabo Concept C GameTech',
    styleName: 'Regular',
    fileName: 'KognaboConceptC-GameTech-Regular.ttf',
  },
  {
    id: 'D',
    familyName: 'Kognabo Concept D SemiSerif',
    styleName: 'Regular',
    fileName: 'KognaboConceptD-SemiSerif-Regular.ttf',
  },
];

if (isMainModule) {
  mkdirSync(outDir, { recursive: true });
  for (const concept of concepts) {
    console.log(`Generating ${concept.fileName}...`);
    const font = buildFont(concept.id, concept.familyName, concept.styleName);
    correctFontWinding(font);
    const buffer = Buffer.from(toArrayBufferDeterministic(font));
    const outPath = resolve(outDir, concept.fileName);
    writeFileSync(outPath, buffer);
    console.log(`  -> ${outPath} (${buffer.length} bytes)`);
  }

  console.log('\nDone! All 4 concept fonts generated in concepts/');
}
