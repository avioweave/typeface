import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const script = 'scripts/python/check-coverage-ordering.py';
const fonts = ['Kognabo-Regular.ttf', 'Kognabo-Bold.ttf', 'Kognabo-Italic.ttf', 'Kognabo-BoldItalic.ttf', 'Kognabo-Mono.ttf', 'Kognabo-Variable.ttf'];
const clean = "import subprocess; subprocess.run = lambda *args, **kwargs: type('Result', (), {'returncode': 0, 'stderr': ''})()";
const warning = "import subprocess; subprocess.run = lambda *args, **kwargs: type('Result', (), {'returncode': 0, 'stderr': 'GSUB/GPOS Coverage is not sorted by glyph ids.'})()";
const failed = "import subprocess; subprocess.run = lambda *args, **kwargs: type('Result', (), {'returncode': 1, 'stderr': 'fontTools failed'})()";

function run(directory, setup) {
  const code = [setup, 'import runpy, sys', 'sys.argv = [sys.argv[0], sys.argv[1]]', 'runpy.run_path(' + JSON.stringify(script) + ', run_name=\"__main__\")'].join('\n');
  return spawnSync('python3', ['-c', code, directory], { encoding: 'utf8' });
}
function fixture(complete = true) {
  const directory = mkdtempSync(join(tmpdir(), 'coverage-ordering-'));
  mkdirSync(join(directory, 'fonts'));
  for (const name of complete ? fonts : fonts.slice(0, 1)) writeFileSync(join(directory, 'fonts', name), 'fixture');
  return join(directory, 'fonts');
}

test('coverage-ordering accepts six warning-free generated fonts', () => {
  const result = run(fixture(), clean);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Coverage-order warnings: 0 across 6 generated fonts/);
});
test('coverage-ordering reports every missing font', () => {
  const result = run(fixture(false), clean);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /missing .*Kognabo-Bold.ttf/);
  assert.match(result.stderr, /missing .*Kognabo-Variable.ttf/);
});
test('coverage-ordering reports a warning-count mismatch', () => {
  const result = run(fixture(), warning);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /expected 0 coverage-order warning\(s\), got 1/);
});
test('coverage-ordering reports ttx invocation failures', () => {
  const result = run(fixture(), failed);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /could not inspect Kognabo-Regular.ttf: fontTools failed/);
});
