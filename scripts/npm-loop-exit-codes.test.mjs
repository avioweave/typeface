/**
 * npm-loop-exit-codes.test.mjs
 *
 * Four package.json scripts iterate fonts with a shell `for` loop. A `for` loop
 * exits with the status of its last iteration, so a font that fails anywhere but
 * last is reported in the log and then discarded. `test:ocr` is a blocking gate in
 * the `ocr` job, so that hole reads as a green OCR sweep (#338).
 *
 * The scripts are run as shipped: the string is read out of package.json and
 * executed with `sh -c` against a stub `python3` on PATH, so a rewrite that drops
 * the propagation fails here rather than on a runner.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts;

// Alphabetical glob order, which is the order the loops see them.
const FONTS = ['Kognabo-Bold.ttf', 'Kognabo-Mono.ttf', 'Kognabo-Regular.ttf'];
const DIRECTIONS = ['Kognabo-04-mechanical.ttf', 'Kognabo-05-high-contrast.ttf'];

/**
 * A tree with the files the globs expand to, plus a `python3` that exits 1 when
 * any of its arguments contains `failOn` and 0 otherwise. `basename`, `sed` and
 * `tr` stay real - only the font tooling is stubbed.
 */
function sandbox(failOn) {
  const dir = mkdtempSync(join(tmpdir(), 'kognabo-loop-'));
  for (const sub of ['fonts', 'directions', 'proofs', 'bin']) mkdirSync(join(dir, sub));
  for (const f of FONTS) writeFileSync(join(dir, 'fonts', f), '');
  for (const f of DIRECTIONS) writeFileSync(join(dir, 'directions', f), '');

  const stub = join(dir, 'bin', 'python3');
  writeFileSync(
    stub,
    `#!/bin/sh\nfor a in "$@"; do case "$a" in *${failOn}*) exit 1;; esac; done\nexit 0\n`,
  );
  chmodSync(stub, 0o755);
  return dir;
}

function run(script, failOn) {
  const dir = sandbox(failOn);
  const r = spawnSync('sh', ['-c', scripts[script]], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

// `failOn` values that are not the last iteration of the loop, which is the case
// the `for` loop's exit status cannot see.
// `last` is the final iteration each loop reaches - the only one the unfixed
// `for` loop's exit status could ever report.
const CASES = {
  'test:ocr': { notLast: 'Kognabo-Bold', last: 'Kognabo-04-mechanical' },
  'test:raster': { notLast: 'Kognabo-Bold', last: 'Kognabo-04-mechanical' },
  proofs: { notLast: 'Kognabo-Bold', last: 'Kognabo-Regular' },
  'proofs:directions': { notLast: 'Kognabo-04-mechanical', last: 'Kognabo-05-high-contrast' },
};

describe('font loops report a failure that is not the last iteration', () => {
  for (const [script, { notLast: failOn, last }] of Object.entries(CASES)) {
    test(`${script} exits non-zero when ${failOn} fails`, () => {
      const r = run(script, failOn);
      assert.notEqual(
        r.status,
        0,
        `${script} exited 0 with ${failOn} failing; the for loop kept only the last status`,
      );
    });

    test(`${script} exits non-zero when the last font fails`, () => {
      const r = run(script, last);
      assert.notEqual(r.status, 0, `${script} exited 0 with ${last} failing`);
    });

    test(`${script} exits 0 when every font passes`, () => {
      const r = run(script, 'no-font-matches-this');
      assert.equal(r.status, 0, `${script} exited ${r.status} with nothing failing: ${r.stderr}`);
    });
  }
});

describe('a failing font does not stop the ones after it', () => {
  test('test:ocr still names every font when the first one fails', () => {
    const r = run('test:ocr', 'Kognabo-Bold');
    for (const f of [...FONTS, 'Kognabo-04-mechanical.ttf']) {
      assert.match(r.stdout, new RegExp(`OCR: .*${f.replace('.', '\\.')}`), `${f} was not reached`);
    }
  });

  test('proofs still names every font when the first one fails', () => {
    const r = run('proofs', 'Kognabo-Bold');
    for (const f of FONTS) {
      assert.match(r.stdout, new RegExp(`Proof: .*${f.replace('.', '\\.')}`), `${f} was not reached`);
    }
  });
});

describe('the control the stub itself needs', () => {
  test('the stub fails only on the font it is given', () => {
    const dir = sandbox('Kognabo-Bold');
    const bin = join(dir, 'bin', 'python3');
    assert.equal(spawnSync(bin, ['x.py', 'fonts/Kognabo-Bold.ttf']).status, 1);
    assert.equal(spawnSync(bin, ['x.py', 'fonts/Kognabo-Regular.ttf']).status, 0);
  });
});
