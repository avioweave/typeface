/**
 * generate-directions.mjs
 *
 * Builds the type directions in `scripts/type/directions/` into TTFs under
 * `directions/`.
 *
 * Usage:
 *   node scripts/generate-directions.mjs           # all directions
 *   node scripts/generate-directions.mjs 01 03     # by id prefix
 */

import { readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildFont } from './type/skeleton.mjs';
import { toArrayBufferDeterministic } from './deterministic-head.mjs';
import { correctFontWinding } from './correct-winding.mjs';
import { GENERATED, writeStamp } from './directions-pipeline.mjs';

const repoRoot = resolve(import.meta.dirname, '..');
const dirRoot = resolve(repoRoot, 'scripts/type/directions');
const outDir = resolve(repoRoot, 'directions');

export async function loadDirections(filter = []) {
  const files = readdirSync(dirRoot).filter((f) => f.endsWith('.mjs')).sort();
  const specs = [];
  for (const file of files) {
    const mod = await import(pathToFileURL(resolve(dirRoot, file)).href);
    const spec = mod.default;
    if (filter.length && !filter.some((f) => spec.id.startsWith(f))) continue;
    specs.push(spec);
  }
  return specs;
}

export function outputPath(spec) {
  return resolve(outDir, `Kognabo-${spec.id}.ttf`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const specs = await loadDirections(process.argv.slice(2));
  mkdirSync(outDir, { recursive: true });
  for (const spec of specs) {
    const font = buildFont(spec);
    correctFontWinding(font);
    const buffer = Buffer.from(toArrayBufferDeterministic(font));
    const out = outputPath(spec);
    writeFileSync(out, buffer);
    console.log(`${spec.id.padEnd(20)} ${spec.name.padEnd(22)} ${buffer.length} bytes`);
  }
  writeStamp(repoRoot, GENERATED);
}
