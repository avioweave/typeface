/**
 * build-fonts.mjs
 *
 * Generates all font TTFs from source scripts. Run this before build:package
 * so the packaging step has binaries to work with.
 *
 * Order matters:
 *   1. Regular, Bold, Italic, BoldItalic (generated from the superellipse family)
 *   2. Mono (still generated as its own companion build)
 *   3. Variable (combines the above)
 *   4. Directions (independent of the main family)
 */

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

const steps = [
  ['node', [resolve(root, 'scripts/generate-regular.mjs')]],
  ['node', [resolve(root, 'scripts/generate-bold.mjs')]],
  ['node', [resolve(root, 'scripts/generate-italic.mjs')]],
  ['node', [resolve(root, 'scripts/generate-bold-italic.mjs')]],
  ['node', [resolve(root, 'scripts/generate-mono.mjs')]],
  ['node', [resolve(root, 'scripts/build-variable-font.mjs')]],
  ['node', [resolve(root, 'scripts/generate-directions.mjs')]],
];

for (const [cmd, args] of steps) {
  const label = args[0].replace(root + '/', '');
  console.log(`\n=== ${label} ===`);
  execFileSync(cmd, args, { stdio: 'inherit', cwd: root });
}

console.log('\nAll fonts generated.');
