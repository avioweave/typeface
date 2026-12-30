import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(__dirname, 'python', 'specimen-uppercase-numerals.py');
const FONT = resolve(__dirname, '..', 'directions', 'Kognabo-04-mechanical.ttf');

function dependenciesAvailable() {
  try {
    execFileSync('python3', ['-c', 'from fontTools.ttLib import TTFont; from PIL import Image'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

describe('specimen-uppercase-numerals', () => {
  it('python script exists', () => {
    assert.ok(existsSync(SCRIPT), 'specimen-uppercase-numerals.py must exist');
  });

  it('mechanical direction font exists', () => {
    assert.ok(existsSync(FONT), 'Kognabo-04-mechanical.ttf must exist');
  });

  it('includes the required pangram and lowercase joins', () => {
    const source = readFileSync(SCRIPT, 'utf8');
    assert.match(source, /PANGRAM = 'Sphinx of black quartz, judge my vow\.'/);
    assert.match(source, /LOWERCASE_JOINS = 'a g n r y'/);
  });

  it('renders a PNG specimen sheet', { skip: !dependenciesAvailable() && 'fontTools/Pillow not installed' }, () => {
    const outDir = mkdtempSync(join(tmpdir(), 'specimen-caps-'));
    const outFile = resolve(outDir, 'specimen.png');
    const stdout = execFileSync('python3', [SCRIPT, FONT, '--out', outFile], {
      encoding: 'utf-8',
      timeout: 120_000,
    });
    assert.ok(stdout.includes(`Wrote ${outFile}`), 'script should report the output path');
    assert.ok(existsSync(outFile), 'specimen PNG must be written');
    assert.ok(statSync(outFile).size > 0, 'specimen PNG must be non-empty');
  });

  it('fails when a required glyph is unmapped', { skip: !dependenciesAvailable() && 'fontTools/Pillow not installed' }, () => {
    const outDir = mkdtempSync(join(tmpdir(), 'specimen-caps-stripped-'));
    const stripped = resolve(outDir, 'stripped.ttf');
    const outFile = resolve(outDir, 'specimen.png');
    execFileSync('python3', ['-c', [
      'import sys',
      'from fontTools.ttLib import TTFont',
      'f = TTFont(sys.argv[1])',
      'for t in f["cmap"].tables: t.cmap.pop(0x3F, None)',
      'f.save(sys.argv[2])',
    ].join('\n'), FONT, stripped], { stdio: 'pipe', timeout: 120_000 });
    assert.throws(
      () => execFileSync('python3', [SCRIPT, stripped, '--out', outFile], { stdio: 'pipe', timeout: 120_000 }),
      'script must exit non-zero when required glyphs are missing',
    );
    assert.ok(!existsSync(outFile), 'no sheet should be written for an incomplete font');
  });
});
