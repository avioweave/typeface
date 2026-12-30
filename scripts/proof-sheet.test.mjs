import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(__dirname, 'python', 'proof-sheet.py');
const FONT = resolve(__dirname, '..', 'fonts', 'Kognabo-Regular.ttf');

function dependenciesAvailable() {
  try {
    execFileSync('python3', ['-c', 'from fontTools.ttLib import TTFont; from PIL import Image'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

describe('proof-sheet', () => {
  it('python script exists', () => {
    assert.ok(existsSync(SCRIPT), 'proof-sheet.py must exist');
  });

  it('regular font exists', () => {
    assert.ok(existsSync(FONT), 'Kognabo-Regular.ttf must exist');
  });

  it('renders a PNG proof sheet', { skip: !dependenciesAvailable() && 'fontTools/Pillow not installed' }, () => {
    const outDir = mkdtempSync(join(tmpdir(), 'proof-sheet-'));
    const outFile = resolve(outDir, 'Kognabo-Regular-proof.png');
    const stdout = execFileSync('python3', [SCRIPT, FONT, '--out', outFile], {
      encoding: 'utf-8',
      timeout: 120_000,
    });
    assert.ok(stdout.includes(`Wrote ${outFile}`), 'script should report the output path');
    assert.ok(existsSync(outFile), 'proof sheet PNG must be written');
    assert.ok(statSync(outFile).size > 0, 'proof sheet PNG must be non-empty');
  });
});
