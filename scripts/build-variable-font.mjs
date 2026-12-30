/**
 * build-variable-font.mjs
 *
 * Node wrapper for scripts/python/build-variable-font.py.
 * Builds fonts/Kognabo-Variable.ttf from the four static masters.
 *
 * Usage: node scripts/build-variable-font.mjs
 */

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const repoRoot = resolve(import.meta.dirname, '..');
const script = resolve(repoRoot, 'scripts', 'python', 'build-variable-font.py');
const output = resolve(repoRoot, 'fonts', 'Kognabo-Variable.ttf');

execFileSync('python3', [script, '--output', output], {
  stdio: 'inherit',
  cwd: repoRoot,
});
