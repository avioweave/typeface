import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { applyKerning } from './expand-latin-set.mjs';
import { buildExpandedFontFromSpec } from './build-expanded-from-spec.mjs';
import { toArrayBufferDeterministic } from './deterministic-head.mjs';
import spec from './type/directions/08-superellipse-italic.mjs';

const repoRoot = resolve(import.meta.dirname, '..');
const outPath = resolve(repoRoot, 'fonts', 'Kognabo-Italic.ttf');
mkdirSync(resolve(repoRoot, 'fonts'), { recursive: true });

console.log('Generating Kognabo-Italic.ttf base glyph set from the superellipse direction...');
const { baseFont, font } = buildExpandedFontFromSpec(spec, 'Kognabo', 'Italic');
console.log(`  -> ${baseFont.glyphs.length} base glyphs`);

console.log('Expanding Italic character set (Latin-1, symbols, ligatures, fractions)...');

const buffer = Buffer.from(toArrayBufferDeterministic(font));
writeFileSync(outPath, buffer);
console.log(`  -> ${outPath} (${buffer.length} bytes, ${font.glyphs.length} glyphs)`);

console.log('Adding kern (GPOS) feature...');
applyKerning(outPath);
console.log('  -> kern feature added');

console.log('Done!');
