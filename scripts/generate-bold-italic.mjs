import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { applyKerning } from './expand-latin-set.mjs';
import { buildExpandedFontFromSpec } from './build-expanded-from-spec.mjs';
import { toArrayBufferDeterministic } from './deterministic-head.mjs';
import spec from './type/directions/08-superellipse-bold-italic.mjs';

const repoRoot = resolve(import.meta.dirname, '..');
const outPath = resolve(repoRoot, 'fonts', 'Kognabo-BoldItalic.ttf');
mkdirSync(resolve(repoRoot, 'fonts'), { recursive: true });

console.log('Generating Kognabo-BoldItalic.ttf base glyph set from the superellipse direction...');
const { baseFont, font } = buildExpandedFontFromSpec(spec, 'Kognabo', 'Bold Italic');
console.log(`  -> ${baseFont.glyphs.length} base glyphs`);

console.log('Expanding Bold Italic character set (Latin-1, symbols, ligatures, fractions)...');

const buffer = Buffer.from(toArrayBufferDeterministic(font));
writeFileSync(outPath, buffer);
console.log(`  -> ${outPath} (${buffer.length} bytes, ${font.glyphs.length} glyphs)`);

console.log('Adding kern (GPOS) feature...');
applyKerning(outPath);
console.log('  -> kern feature added');

console.log('Done!');
