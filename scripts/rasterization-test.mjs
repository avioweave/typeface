/**
 * Run rasterization quality tests against built font files.
 * Delegates to scripts/python/rasterization-test.py.
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DEFAULT_FONT_PATH = resolve(ROOT, 'fonts', 'Kognabo-Regular.ttf');
const SCRIPT_PATH = resolve(__dirname, 'python', 'rasterization-test.py');

export function runRasterizationTests({ json = false, outputDir, fontPath = DEFAULT_FONT_PATH } = {}) {
  if (!existsSync(fontPath)) {
    throw new Error(`Font not found: ${fontPath}`);
  }

  const args = [SCRIPT_PATH, fontPath];
  if (json) args.push('--json');
  if (outputDir) args.push('--output-dir', outputDir);

  const result = execFileSync('python3', args, {
    cwd: ROOT,
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 120_000,
  });

  return json ? JSON.parse(result) : result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const output = runRasterizationTests();
    process.stdout.write(output);
  } catch (err) {
    console.error(err.stderr || err.message);
    process.exit(err.status || 1);
  }
}
