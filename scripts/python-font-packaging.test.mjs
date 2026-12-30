import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const subsetScript = 'scripts/python/subset-font.py';
const webScript = 'scripts/python/ttf-to-web.py';

function fontToolsAvailable() {
  try {
    execFileSync('python3', ['-c', 'from fontTools.ttLib import TTFont; from fontTools.ttLib import woff2'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function createFixture(directory) {
  const source = join(directory, 'fixture.ttf');
  execFileSync('python3', ['-c', [
    'from fontTools.fontBuilder import FontBuilder',
    'from fontTools.pens.ttGlyphPen import TTGlyphPen',
    'import sys',
    'fb = FontBuilder(1000, isTTF=True)',
    'fb.setupGlyphOrder([".notdef", "A", "B"])',
    'fb.setupCharacterMap({65: "A", 66: "B"})',
    'glyphs = {}',
    'for name in [".notdef", "A", "B"]:',
    '  pen = TTGlyphPen(None)',
    '  pen.moveTo((100, 0)); pen.lineTo((500, 700)); pen.lineTo((900, 0)); pen.closePath()',
    '  glyphs[name] = pen.glyph()',
    'fb.setupGlyf(glyphs)',
    'fb.setupHorizontalMetrics({name: (1000, 0) for name in glyphs})',
    'fb.setupHorizontalHeader(ascent=800, descent=-200)',
    'fb.setupNameTable({"familyName": "Packaging Fixture", "styleName": "Regular"})',
    'fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)',
    'fb.setupPost()',
    'fb.setupHead(unitsPerEm=1000)',
    'fb.save(sys.argv[1])',
  ].join('\n'), source], { stdio: 'pipe' });
  return source;
}

function codePoints(path) {
  const output = execFileSync('python3', ['-c', [
    'from fontTools.ttLib import TTFont',
    'import json, sys',
    'font = TTFont(sys.argv[1])',
    'print(json.dumps(sorted({code for table in font["cmap"].tables for code in table.cmap})))',
  ].join('\n'), path], { encoding: 'utf8' });
  return JSON.parse(output);
}

const skip = !fontToolsAvailable() && 'fontTools with WOFF2 support not installed';

test('Python packaging helpers subset a deterministic fixture and emit web fonts', { skip }, () => {
  const directory = mkdtempSync(join(tmpdir(), 'font-packaging-'));
  const source = createFixture(directory);
  const subset = join(directory, 'subset.woff2');
  const subsetAgain = join(directory, 'subset-again.woff2');
  const web = join(directory, 'web.woff');

  execFileSync('python3', [subsetScript, source, subset, 'U+0041', '--format', 'woff2'], { stdio: 'pipe' });
  execFileSync('python3', [subsetScript, source, subsetAgain, 'U+0041', '--format', 'woff2'], { stdio: 'pipe' });
  execFileSync('python3', [webScript, source, web, '--format', 'woff'], { stdio: 'pipe' });

  assert.ok(existsSync(subset));
  assert.ok(existsSync(web));
  assert.deepEqual(readFileSync(subset), readFileSync(subsetAgain));
  assert.deepEqual(codePoints(subset), [65]);
  assert.deepEqual(codePoints(web), [65, 66]);
});

test('Python packaging helpers reject a missing input path', { skip }, () => {
  const directory = mkdtempSync(join(tmpdir(), 'font-packaging-'));
  const missing = join(directory, 'missing.ttf');
  const result = spawnSync('python3', [webScript, missing, join(directory, 'web.woff2')], { encoding: 'utf8' });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /input not found/);
});
