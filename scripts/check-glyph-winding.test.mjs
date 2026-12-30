import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';

import { cancellingOverlaps } from './glyph-counters.mjs';
import {
  diffAgainst,
  cancellingGlyphs,
  fontFiles,
  pipelineMismatch,
  totalsLine,
  updateSummary,
} from './check-glyph-winding.mjs';
import {
  GENERATED,
  OVERLAPS_REMOVED,
  readStamp,
  stampPath,
  writeStamp,
} from './directions-pipeline.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const script = resolve(__dirname, 'check-glyph-winding.mjs');
const baselinePath = resolve(__dirname, 'glyph-winding-baseline.json');

/** A glyph whose path is the given contours, each `[[x, y], ...]` in order. */
function glyphOf(contours) {
  const path = new opentype.Path();
  for (const points of contours) {
    path.moveTo(points[0][0], points[0][1]);
    for (const [x, y] of points.slice(1)) path.lineTo(x, y);
    path.close();
  }
  return new opentype.Glyph({ name: 'probe', unicode: 0x41, advanceWidth: 600, path });
}

const CCW_SQUARE = [[0, 0], [100, 0], [100, 100], [0, 100]];
const cw = (points) => [...points].reverse();

describe('cancellingOverlaps', () => {
  it('finds a bar laid across a stem the other way round', () => {
    // The #368 shape: two rectangles crossing, wound against each other, so the
    // nonzero rule empties the square where they overlap.
    const stem = [[40, -50], [60, -50], [60, 150], [40, 150]];
    assert.equal(cancellingOverlaps(glyphOf([CCW_SQUARE, cw(stem)])).length, 1);
  });

  it('passes the same two shapes wound the same way', () => {
    const stem = [[40, -50], [60, -50], [60, 150], [40, 150]];
    assert.deepEqual(cancellingOverlaps(glyphOf([CCW_SQUARE, stem])), []);
  });

  it('passes a counter, which is meant to be wound against its bowl', () => {
    // Containment, not crossing. `filledCounters` owns this question; scoring it
    // here would make every `o` in the family a finding.
    const counter = cw([[30, 30], [70, 30], [70, 70], [30, 70]]);
    assert.deepEqual(cancellingOverlaps(glyphOf([CCW_SQUARE, counter])), []);
  });

  it('passes two opposite contours that only share an edge', () => {
    // A cutout drawn flush against a stem is collinear with it, not crossing it.
    const flush = cw([[100, 0], [200, 0], [200, 100], [100, 100]]);
    assert.deepEqual(cancellingOverlaps(glyphOf([CCW_SQUARE, flush])), []);
  });

  it('passes two opposite contours that do not touch', () => {
    const far = cw([[500, 500], [600, 500], [600, 600], [500, 600]]);
    assert.deepEqual(cancellingOverlaps(glyphOf([CCW_SQUARE, far])), []);
  });

  it('passes a zero-area contour that crosses a bar', () => {
    // `Math.sign(0)` is 0, so a degenerate contour is never the *same* sign as
    // anything and the sign guard waves it through. Nothing is enclosed and
    // nothing renders, so scoring it would put a phantom pair in the baseline.
    const degenerate = [[-50, 50], [150, 50]];
    assert.deepEqual(cancellingOverlaps(glyphOf([CCW_SQUARE, degenerate])), []);
  });

  it('reports each crossing pair, not just that the glyph has one', () => {
    // `N` carries two: the diagonal cuts both stems. A boolean would have said
    // the same thing about a glyph with one cut join.
    const left = [[0, 0], [20, 0], [20, 200], [0, 200]];
    const right = [[180, 0], [200, 0], [200, 200], [180, 200]];
    const diagonal = [[0, 200], [40, 200], [200, 0], [160, 0]];
    assert.equal(cancellingOverlaps(glyphOf([left, right, diagonal])).length, 2);
  });
});

describe('the winding baseline', () => {
  it('lists every built face', () => {
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    assert.deepEqual(Object.keys(baseline).sort(), fontFiles(repoRoot).sort());
  });

  it('no longer names Kognabo-Mono lowercase, which is what #368 asked for', () => {
    // This test asserted the opposite until the winding pass landed: `a` `b`
    // `d` `g` `p` `q` and `N` were the face's cut joins, and the baseline was
    // the fence around them. They are the acceptance now — the file may not
    // take them back.
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    const mono = new Set(baseline['fonts/Kognabo-Mono.ttf']);
    for (const glyph of ['a', 'b', 'd', 'g', 'p', 'q', 'N']) {
      assert.ok(!mono.has(glyph), `Mono ${glyph} should no longer cancel`);
    }
  });

  it('matches the built fonts', () => {
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    for (const rel of fontFiles(repoRoot)) {
      assert.deepEqual(cancellingGlyphs(resolve(repoRoot, rel)), baseline[rel] ?? [], rel);
    }
  });
});

describe('fontFiles', () => {
  it('skips a directory that is not there', () => {
    // The guard is not decoration: `readdirSync` throws ENOENT on a missing
    // directory, so a tree built with only `fonts/` would crash the gate
    // instead of scanning what it has.
    const root = mkdtempSync(join(tmpdir(), 'winding-root-'));
    mkdirSync(join(root, 'fonts'));
    writeFileSync(join(root, 'fonts', 'Kognabo-Probe.ttf'), '');
    assert.deepEqual(fontFiles(root), ['fonts/Kognabo-Probe.ttf']);
  });
});

describe('directions pipeline stamp', () => {
  it('round-trips the stage that wrote directions/', () => {
    const root = mkdtempSync(join(tmpdir(), 'winding-stamp-'));
    writeStamp(root, OVERLAPS_REMOVED);
    assert.equal(readStamp(root), OVERLAPS_REMOVED);
  });

  it('reads an unstamped tree as unknown rather than throwing', () => {
    // Every working copy built before the stamp existed is unstamped.
    const root = mkdtempSync(join(tmpdir(), 'winding-stamp-'));
    assert.equal(readStamp(root), null);
  });

  it('reads an empty stamp as unknown', () => {
    const root = mkdtempSync(join(tmpdir(), 'winding-stamp-'));
    mkdirSync(join(root, 'directions'), { recursive: true });
    writeFileSync(stampPath(root), '\n');
    assert.equal(readStamp(root), null);
  });
});

describe('pipelineMismatch', () => {
  it('refuses a tree remove-overlaps.py wrote', () => {
    const root = mkdtempSync(join(tmpdir(), 'winding-stamp-'));
    writeStamp(root, OVERLAPS_REMOVED);
    const why = pipelineMismatch(root);
    assert.match(String(why), /remove-overlaps/);
    assert.match(String(why), /npm run build:fonts/);
  });

  it('allows the tree the baseline was recorded against', () => {
    const root = mkdtempSync(join(tmpdir(), 'winding-stamp-'));
    writeStamp(root, GENERATED);
    assert.equal(pipelineMismatch(root), null);
  });

  it('allows an unstamped tree, so an old working copy still scores', () => {
    const root = mkdtempSync(join(tmpdir(), 'winding-stamp-'));
    assert.equal(pipelineMismatch(root), null);
  });
});

describe('the gate end to end', () => {
  it('exits 1 without offering --update when directions/ came from the other pipeline', () => {
    // The tree on disk matches the baseline, so the only thing that can fail
    // this run is the stamp. Delete the guard and it exits 0 (#392).
    const stamp = stampPath(repoRoot);
    const had = existsSync(stamp) ? readFileSync(stamp, 'utf8') : null;
    try {
      writeStamp(repoRoot, OVERLAPS_REMOVED);
      assert.throws(
        () => execFileSync(process.execPath, [script], { cwd: repoRoot, stdio: 'pipe' }),
        (error) => {
          assert.equal(error.status, 1);
          assert.match(String(error.stderr), /Not scoring this tree/);
          assert.doesNotMatch(String(error.stderr), /drop it from the baseline/);
          assert.doesNotMatch(String(error.stderr), /Re-record with/);
          return true;
        }
      );
    } finally {
      if (had === null) rmSync(stamp, { force: true });
      else writeFileSync(stamp, had);
    }
  });
});

describe('diffAgainst', () => {
  const base = { 'fonts/A.ttf': ['a', 'b'] };

  it('is quiet when nothing moved', () => {
    assert.deepEqual(diffAgainst(base, { 'fonts/A.ttf': ['a', 'b'] }), []);
  });

  it('reports a face that gained one', () => {
    const problems = diffAgainst(base, { 'fonts/A.ttf': ['a', 'b', 'c'] });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /gained c/);
  });

  it('reports a fixed glyph left behind in the baseline', () => {
    // Without this the file becomes a permanent exemption: the convention could
    // be settled and the baseline would keep asserting the old damage.
    const problems = diffAgainst(base, { 'fonts/A.ttf': ['a'] });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /no longer cancels b/);
  });

  it('reports a built face with no baseline entry', () => {
    const problems = diffAgainst(base, { 'fonts/A.ttf': ['a', 'b'], 'fonts/B.ttf': ['z'] });
    assert.deepEqual(problems.length, 1);
    assert.match(problems[0], /fonts\/B\.ttf: not in the baseline/);
  });

  it('reports a baselined face that was not built', () => {
    const problems = diffAgainst(base, {});
    assert.equal(problems.length, 1);
    assert.match(problems[0], /in the baseline but not built/);
  });
});

describe('the gate as CI runs it', () => {
  // Asserting on `diffAgainst` alone leaves the exit code unheld: the whole
  // control is the `process.exitCode = 1` line, and only a subprocess reaches it.
  it('exits 0 against the committed baseline', () => {
    execFileSync(process.execPath, [script], { cwd: repoRoot, stdio: 'pipe' });
  });

  it('exits non-zero when a face gains a cancelling glyph', () => {
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    const tampered = { ...baseline };
    // `Oslash`, because it is one that still cancels by construction: the slash
    // crosses the counter it is drawn over and has to be wound against it.
    tampered['fonts/Kognabo-Mono.ttf'] = tampered['fonts/Kognabo-Mono.ttf'].filter((g) => g !== 'Oslash');
    const copy = join(mkdtempSync(join(tmpdir(), 'winding-')), 'baseline.json');
    writeFileSync(copy, `${JSON.stringify(tampered, null, 2)}\n`);

    assert.throws(
      () =>
        execFileSync(process.execPath, [script], {
          cwd: repoRoot,
          stdio: 'pipe',
          env: { ...process.env, GLYPH_WINDING_BASELINE: copy },
        }),
      (error) => {
        assert.equal(error.status, 1);
        assert.match(String(error.stderr), /gained Oslash/);
        return true;
      }
    );
  });
});

describe('updateSummary', () => {
  const base = { 'fonts/A.ttf': ['a', 'b'] };

  it('is empty when --update would record the same set', () => {
    assert.deepEqual(updateSummary(base, { 'fonts/A.ttf': ['a', 'b'] }), []);
  });

  it('names both directions on one line per face', () => {
    const lines = updateSummary(base, { 'fonts/A.ttf': ['a', 'c'] });
    assert.deepEqual(lines, ['fonts/A.ttf: +c -b']);
  });

  it('names a face the baseline did not have', () => {
    const lines = updateSummary(base, { 'fonts/A.ttf': ['a', 'b'], 'fonts/B.ttf': ['z'] });
    assert.deepEqual(lines, ['fonts/B.ttf: +z']);
  });
});

describe('totalsLine', () => {
  it('says so when the count did not move', () => {
    const report = { 'fonts/A.ttf': ['a', 'b'] };
    assert.equal(totalsLine(report, report), '2 cancelling glyph(s), unmoved');
  });

  it('shows the widening as an arrow and a signed delta', () => {
    // The case this exists for: #344 records 249 -> 255, and the number alone
    // printed the same shape either way.
    const line = totalsLine({ 'fonts/A.ttf': ['a'] }, { 'fonts/A.ttf': ['a', 'b', 'c'] });
    assert.equal(line, '1 → 3 cancelling glyph(s) (+2)');
  });

  it('shows a drain with a negative delta', () => {
    const line = totalsLine({ 'fonts/A.ttf': ['a', 'b'] }, { 'fonts/A.ttf': ['a'] });
    assert.equal(line, '2 → 1 cancelling glyph(s) (-1)');
  });
});

describe('--update as an author runs it', () => {
  // Asserting on `updateSummary` alone leaves the printing unheld, and the
  // printing is the whole point: the widening has to reach a terminal.
  it('prints the face and the glyph it is about to add to the exemption', () => {
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    const narrowed = { ...baseline };
    const glyph = narrowed['fonts/Kognabo-Mono.ttf'][0];
    narrowed['fonts/Kognabo-Mono.ttf'] = narrowed['fonts/Kognabo-Mono.ttf'].filter((g) => g !== glyph);
    const copy = join(mkdtempSync(join(tmpdir(), 'winding-update-')), 'baseline.json');
    writeFileSync(copy, `${JSON.stringify(narrowed, null, 2)}\n`);

    const out = String(
      execFileSync(process.execPath, [script, '--update'], {
        cwd: repoRoot,
        stdio: 'pipe',
        env: { ...process.env, GLYPH_WINDING_BASELINE: copy },
      })
    );

    assert.match(out, /cancelling glyph\(s\) \(\+1\)/);
    assert.match(out, new RegExp(`fonts/Kognabo-Mono\\.ttf: \\+${glyph}$`, 'm'));
    // And it really wrote the widened set, not just described it.
    assert.ok(JSON.parse(readFileSync(copy, 'utf8'))['fonts/Kognabo-Mono.ttf'].includes(glyph));
  });

  it('records an unmoved baseline without inventing movement', () => {
    const copy = join(mkdtempSync(join(tmpdir(), 'winding-update-')), 'baseline.json');
    writeFileSync(copy, readFileSync(baselinePath));

    const out = String(
      execFileSync(process.execPath, [script, '--update'], {
        cwd: repoRoot,
        stdio: 'pipe',
        env: { ...process.env, GLYPH_WINDING_BASELINE: copy },
      })
    );

    assert.match(out, /cancelling glyph\(s\), unmoved$/m);
    assert.equal(readFileSync(copy, 'utf8'), readFileSync(baselinePath, 'utf8'));
  });
});
