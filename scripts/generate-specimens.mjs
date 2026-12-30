/**
 * generate-specimens.mjs (#3)
 *
 * Generates an HTML specimen comparison page for all concept fonts.
 * Each concept is rendered side-by-side with identical content so
 * they can be judged fairly.
 *
 * Usage: node scripts/generate-specimens.mjs
 * Output: showcase-static/specimens.html
 */

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, basename } from 'node:path';

const repoRoot = resolve(import.meta.dirname, '..');
const conceptsDir = resolve(repoRoot, 'concepts');
const outDir = resolve(repoRoot, 'showcase-static');

export const concepts = readdirSync(conceptsDir)
  .filter((f) => f.endsWith('.ttf'))
  .sort()
  .map((fileName) => {
    const match = fileName.match(/^KognaboConceptt?([A-Z])-(.+)-Regular\.ttf$/);
    const id = match ? match[1] : fileName.replace('.ttf', '');
    const label = match ? `Concept ${match[1]}: ${match[2]}` : fileName;
    const fontFamily = `KognaboSpecimen-${id}`;
    const data = readFileSync(resolve(conceptsDir, fileName));
    const base64 = data.toString('base64');
    return { id, label, fontFamily, fileName, base64 };
  });

export const specimenSections = [
  {
    title: 'Uppercase',
    content: 'A B C D E F G H I J K L M N O P Q R S T U V W X Y Z',
  },
  {
    title: 'Lowercase',
    content: 'a b c d e f g h i j k l m n o p q r s t u v w x y z',
  },
  {
    title: 'Digits',
    content: '0 1 2 3 4 5 6 7 8 9',
  },
  {
    title: 'Common punctuation',
    content: '. , : ; ! ? \' " ( ) [ ] { } / \\ - — … @ # $ % & * + =',
  },
  {
    title: 'Game UI strings',
    content: [
      'Open World Sandbox',
      'Create Character',
      'Inventory',
      'Settings',
      'Quest Complete',
      'Play Minigame',
      'Wood x10',
      'Gold 1050',
    ],
  },
  {
    title: 'Ambiguous glyphs',
    content: [
      'I l 1 |',
      'O 0',
      'rn m',
      'S 5',
      'B 8',
      'L l Ll lL ballot label',
    ],
  },
  {
    title: 'Body text',
    content:
      'The village square was quiet. A faint glow rose from the forge, and the sound of hammering echoed between stone walls. Illia checked her inventory — 12 iron ingots, 3 flasks of oil, and a torn map marked with coordinates (40.7128°N, 74.0060°W). She needed 500 gold before the merchant caravan departed at 06:00. Time was running out.',
  },
];

export const uiSizes = [10, 12, 14, 16, 20, 24, 32, 48];

function renderSection(section, fontFamily) {
  const lines = Array.isArray(section.content)
    ? section.content
    : [section.content];
  return lines
    .map(
      (line) =>
        `<p class="specimen-line" style="font-family:'${fontFamily}',sans-serif">${escapeHtml(line)}</p>`
    )
    .join('\n');
}

function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createSpecimensHtml(conceptList = concepts) {
  const fontFaces = conceptList
    .map(
      (c) =>
        `@font-face { font-family: '${c.fontFamily}'; src: url(data:font/ttf;base64,${c.base64}) format('truetype'); font-display: swap; }`
    )
    .join('\n');

  const sectionBlocks = specimenSections
    .map((section) => {
      const conceptColumns = conceptList
        .map(
          (c) =>
            `<div class="concept-col">
              <h4>${escapeHtml(c.label)}</h4>
              ${renderSection(section, c.fontFamily)}
            </div>`
        )
        .join('\n');
      return `<section class="card">
        <h2>${escapeHtml(section.title)}</h2>
        <div class="concept-grid">${conceptColumns}</div>
      </section>`;
    })
    .join('\n');

  const sizeSections = conceptList
    .map((c) => {
      const sizeChips = uiSizes
        .map(
          (sz) =>
            `<div class="size-chip">
              <span>${sz}px</span>
              <strong style="font-family:'${c.fontFamily}',sans-serif;font-size:${sz}px">
                Gold 1050 · I l 1 | O 0 · Quest Complete
              </strong>
            </div>`
        )
        .join('\n');
      return `<div class="concept-col"><h4>${escapeHtml(c.label)}</h4><div class="size-grid">${sizeChips}</div></div>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Specimen Comparison — @kognabo/font</title>
  <style>
    ${fontFaces}
    :root {
      color-scheme: dark;
      font-family: ui-sans-serif, system-ui, sans-serif;
      background: #020617;
      color: #e2e8f0;
    }
    body { margin: 0; min-height: 100vh; background: radial-gradient(circle at top, #0f766e 0%, #020617 55%); }
    main { width: min(1200px, calc(100% - 48px)); margin: 0 auto; padding: 48px 0 72px; }
    .card {
      background: rgba(15, 23, 42, 0.78);
      border: 1px solid rgba(186, 230, 253, 0.2);
      border-radius: 24px;
      padding: 28px;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(14px);
    }
    section + section { margin-top: 24px; }
    h1 { margin: 0 0 8px; }
    h2 { margin: 0 0 16px; color: #67e8f9; font-size: 1.1rem; text-transform: uppercase; letter-spacing: 0.06em; }
    h4 { margin: 0 0 8px; color: #94a3b8; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.04em; }
    .subtitle { color: #94a3b8; margin: 0 0 32px; }
    .concept-grid {
      display: grid;
      gap: 24px;
      grid-template-columns: repeat(${conceptList.length}, 1fr);
    }
    @media (max-width: 800px) { .concept-grid { grid-template-columns: 1fr; } }
    .concept-col { min-width: 0; }
    .specimen-line {
      font-size: clamp(1rem, 2vw, 1.35rem);
      line-height: 1.6;
      margin: 0 0 6px;
      word-break: break-word;
    }
    .size-grid { display: grid; gap: 8px; }
    .size-chip {
      display: grid; gap: 6px; align-content: start;
      padding: 12px 14px; border-radius: 14px;
      background: rgba(15, 23, 42, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.15);
    }
    .size-chip span { color: #94a3b8; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; }
    .size-chip strong { font-weight: 400; }
  </style>
</head>
<body>
  <main>
    <section class="card">
      <h1>Specimen Comparison</h1>
      <p class="subtitle">Side-by-side rendering of all ${conceptList.length} concept fonts using identical content.</p>
    </section>
    ${sectionBlocks}
    <section class="card">
      <h2>Size samples</h2>
      <div class="concept-grid">${sizeSections}</div>
    </section>
  </main>
</body>
</html>
`;
}

export function main() {
  mkdirSync(outDir, { recursive: true });
  const html = createSpecimensHtml();
  const outPath = resolve(outDir, 'specimens.html');
  writeFileSync(outPath, html);
  console.log(`Specimen sheet written to ${outPath}`);
  console.log(`  ${concepts.length} concepts compared`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
