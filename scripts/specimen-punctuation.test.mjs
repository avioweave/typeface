import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(__dirname, 'python', 'specimen-punctuation.py');
const FONT = resolve(__dirname, '..', 'fonts', 'Kognabo-Regular.ttf');
const BOLD = resolve(__dirname, '..', 'fonts', 'Kognabo-Bold.ttf');

function dependenciesAvailable() {
  try {
    execFileSync('python3', ['-c', 'from fontTools.ttLib import TTFont; from PIL import Image'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

const skip = !dependenciesAvailable() && 'fontTools/Pillow not installed';

describe('specimen-punctuation', () => {
  it('python script exists', () => {
    assert.ok(existsSync(SCRIPT), 'specimen-punctuation.py must exist');
  });

  it('includes the dollar sign in its review specimen', () => {
    const source = readFileSync(SCRIPT, 'utf-8');
    assert.match(source, /PUNCTUATION = ".*\$.*"/);
    assert.match(source, /\$1,234\.56 78¢ 9,50€ 5£ 6¥ 7₿/);
  });

  it('renders a PNG specimen sheet', { skip }, () => {
    const outFile = resolve(mkdtempSync(join(tmpdir(), 'punct-')), 'sheet.png');
    const stdout = execFileSync('python3', [SCRIPT, FONT, '--out', outFile], {
      encoding: 'utf-8',
      timeout: 120_000,
    });
    assert.ok(stdout.includes(`Wrote ${outFile}`), 'script should report the output path');
    assert.ok(statSync(outFile).size > 0, 'specimen PNG must be non-empty');
  });

  it('renders a taller sheet when comparing two fonts', { skip }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'punct-'));
    const one = resolve(dir, 'one.png');
    const two = resolve(dir, 'two.png');
    execFileSync('python3', [SCRIPT, FONT, '--out', one], { timeout: 120_000 });
    execFileSync('python3', [SCRIPT, FONT, '--out', two, '--compare', BOLD], { timeout: 120_000 });
    assert.ok(statSync(two).size > statSync(one).size, 'comparison sheet must render both fonts');
  });

  it('fails on a missing comparison font', { skip }, () => {
    const outFile = resolve(mkdtempSync(join(tmpdir(), 'punct-')), 'sheet.png');
    assert.throws(() => execFileSync('python3', [SCRIPT, FONT, '--out', outFile, '--compare', 'nope.ttf'], {
      stdio: 'pipe',
      timeout: 120_000,
    }));
  });
});
