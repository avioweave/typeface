import { contrastReviewScenarios, contrastReviewSizes } from './contrast-data.mjs';

function parseColor(raw) {
  const hex = /^#([0-9a-f]{6})$/i.exec(raw);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [n >> 16, (n >> 8) & 0xff, n & 0xff];
  }
  return null;
}

function relativeLuminance([r, g, b]) {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function wcagLevel(ratio, sizePx, weight) {
  const isLargeText = sizePx >= 24 || (sizePx >= 18.66 && weight >= 700);
  if (isLargeText) {
    if (ratio >= 4.5) return 'AAA';
    if (ratio >= 3.0) return 'AA';
    return 'FAIL';
  }
  if (ratio >= 7.0) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  return 'FAIL';
}

const scenarioColors = {
  'contrast-sample--light': { bg: '#f8fafc', fg: '#0f172a' },
  'contrast-sample--dark': { bg: '#0f1726', fg: '#e2e8f0' },
  'contrast-sample--teal': { bg: '#0d574a', fg: '#ecfeff' },
  'contrast-sample--glow': { bg: '#371c53', fg: '#f8fafc' },
  'contrast-sample--white': { bg: '#ffffff', fg: '#1a1a2e' },
  'contrast-sample--parchment': { bg: '#e8d5a3', fg: '#3d2b1f' },
  'contrast-sample--oled': { bg: '#000000', fg: '#f0f0f0' },
  'contrast-sample--stone': { bg: '#3c3834', fg: '#d6cfc5' },
  'contrast-sample--forest': { bg: '#0e4422', fg: '#d9f99d' },
  'contrast-sample--sunset': { bg: '#7c2d12', fg: '#fef3c7' },
  'contrast-sample--hud': { bg: '#000000', fg: '#e0f2fe' },
  'contrast-sample--snow': { bg: '#cbd5e1', fg: '#1e293b' },
};

let failures = 0;
const rows = [];

for (const scenario of contrastReviewScenarios) {
  const colors = scenarioColors[scenario.className];
  if (!colors) continue;
  const fg = parseColor(colors.fg);
  const bg = parseColor(colors.bg);
  if (!fg || !bg) continue;

  const ratio = contrastRatio(fg, bg);

  for (const size of contrastReviewSizes) {
    const level = wcagLevel(ratio, size.sizePx, size.weight);
    const pass = level !== 'FAIL';
    if (!pass) failures++;
    rows.push({
      scenario: scenario.name,
      size: `${size.label} ${size.sizePx}px`,
      ratio: ratio.toFixed(2),
      level,
      status: pass ? '✓' : '✗',
    });
  }
}

console.log('Contrast ratio report');
console.log('═'.repeat(72));
for (const row of rows) {
  const name = row.scenario.padEnd(16);
  const size = row.size.padEnd(16);
  console.log(`${row.status} ${name} ${size} ratio ${row.ratio}  WCAG ${row.level}`);
}
console.log('═'.repeat(72));
if (failures > 0) {
  console.log(`${failures} combination(s) below WCAG AA.`);
  process.exitCode = 1;
} else {
  console.log('All combinations meet WCAG AA or better.');
}
