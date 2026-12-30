import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(__dirname, 'python', 'rasterization-test.py');
const FONTS_DIR = resolve(__dirname, '..', 'fonts');
const FONT = resolve(FONTS_DIR, 'Kognabo-Regular.ttf');
const ALL_FONTS = ['Kognabo-Regular.ttf', 'Kognabo-Bold.ttf', 'Kognabo-Italic.ttf', 'Kognabo-BoldItalic.ttf'];

function pillowAvailable() {
  try {
    execFileSync('python3', ['-c', 'from PIL import Image'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

describe('Rasterization tests', () => {
  it('python script exists', () => {
    assert.ok(existsSync(SCRIPT), 'rasterization-test.py must exist');
  });

  for (const fontFile of ALL_FONTS) {
    it(`${fontFile} exists`, () => {
      assert.ok(existsSync(resolve(FONTS_DIR, fontFile)), `${fontFile} must exist`);
    });
  }

  for (const fontFile of ALL_FONTS) {
    it(`${fontFile} runs rasterization tests and produces JSON output`, { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
      const fontPath = resolve(FONTS_DIR, fontFile);
      let result;
      try {
        result = execFileSync('python3', [SCRIPT, fontPath, '--json'], {
          encoding: 'utf-8',
          timeout: 120_000,
        });
      } catch (err) {
        result = err.stdout;
      }
      const data = JSON.parse(result);
      assert.ok('confusable_pairs' in data, 'output must have confusable_pairs');
      assert.ok('empty_glyphs' in data, 'output must have empty_glyphs');
      assert.ok(Array.isArray(data.confusable_pairs), 'confusable_pairs must be an array');
      assert.ok(data.confusable_pairs.length > 0, 'must have at least one pair result');
      for (const entry of data.confusable_pairs) {
        assert.ok('pair' in entry, 'entry must have pair label');
        assert.ok('similarity' in entry, 'entry must have similarity');
        assert.ok(typeof entry.similarity === 'number', 'similarity must be a number');
        assert.ok(entry.similarity >= 0 && entry.similarity <= 1, 'similarity must be 0-1');
        assert.ok('size' in entry, 'entry must have size');
        assert.ok('scale' in entry, 'entry must have scale');
      }
    });
  }

  for (const fontFile of ALL_FONTS) {
    it(`${fontFile} tests all expected game sizes at both DPI scales`, { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
      const fontPath = resolve(FONTS_DIR, fontFile);
      let result;
      try {
        result = execFileSync('python3', [SCRIPT, fontPath, '--json'], {
          encoding: 'utf-8',
          timeout: 120_000,
        });
      } catch (err) {
        result = err.stdout;
      }
      const data = JSON.parse(result);
      const sizesFound = new Set(data.confusable_pairs.map((r) => r.size));
      const scalesFound = new Set(data.confusable_pairs.map((r) => r.scale));
      for (const size of [10, 11, 12, 14, 16, 18, 24, 32]) {
        assert.ok(sizesFound.has(size), `${fontFile} must test size ${size}px`);
      }
      assert.ok(scalesFound.has(1), `${fontFile} must test @1x scale`);
      assert.ok(scalesFound.has(2), `${fontFile} must test @2x scale`);
    });
  }
});

// validate_metric exists so that "results would be meaningless" cannot happen
// quietly, but its only caller was main(). validate-mechanical.py — the one
// path CI runs — imports the module and calls run_tests directly, so in CI the
// guard was switched off. It is also per (size, scale): the metric holds at
// 16px and runs out of resolution on a 1-2px stem at 10px @1x, and 28 of the
// 672 pair results CI reported came from grids the control rejects (#323).
function runTests(fontFile, sizes = null, scales = null) {
  const driver = `
import importlib.util, sys, json
spec = importlib.util.spec_from_file_location('rt', sys.argv[1])
rt = importlib.util.module_from_spec(spec); sys.modules['rt'] = rt
spec.loader.exec_module(rt)
sizes = json.loads(sys.argv[3]) or rt.GAME_SIZES
scales = json.loads(sys.argv[4]) or rt.DPI_SCALES
results = rt.run_tests(sys.argv[2], sizes, scales)
print(json.dumps({'results': results, 'score': rt.score_pairs(results)}))
`;
  const out = execFileSync(
    'python3',
    [
      '-c',
      driver,
      SCRIPT,
      resolve(FONTS_DIR, fontFile),
      JSON.stringify(sizes),
      JSON.stringify(scales),
    ],
    { encoding: 'utf-8', timeout: 300_000, maxBuffer: 64 * 1024 * 1024 },
  );
  return JSON.parse(out);
}

describe('Rasterization metric control', () => {
  // Without this, every assertion below is satisfied by a control that always
  // answers "reliable" — the shape stays consistent and nothing is excluded.
  // 3px cannot hold a distinguishable glyph in any of these fonts, so a live
  // control must reject that grid and score none of its pairs.
  for (const fontFile of ALL_FONTS) {
    it(`${fontFile}: the control rejects a 3px grid and accepts 16px`, { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
      const { results, score } = runTests(fontFile, [3, 16], [1]);
      const byGrid = new Map(results.metric_control.map((c) => [c.size, c]));
      assert.equal(byGrid.get(3).reliable, false, '3px must be rejected by the control');
      assert.ok(byGrid.get(3).failures.length > 0, 'a rejected grid must say why');
      assert.equal(byGrid.get(16).reliable, true, '16px must be accepted by the control');
      assert.equal(score.excluded, 7, 'the seven pairs at 3px must be unscored');
      assert.equal(score.total, 7, 'only the seven pairs at 16px may be scored');
      for (const pair of results.confusable_pairs) {
        assert.equal(pair.metric_reliable, pair.size === 16);
      }
    });
  }

  it('run_tests applies the control, not just main()', { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
    const { results } = runTests(FONT);
    assert.ok(Array.isArray(results.metric_control), 'run_tests must report metric_control');
    assert.equal(
      results.metric_control.length,
      8 * 2,
      'the control must run once per (size, scale) the check scores, not once per font',
    );
    for (const entry of results.metric_control) {
      assert.equal(typeof entry.reliable, 'boolean');
      assert.ok(Array.isArray(entry.failures));
      assert.equal(entry.reliable, entry.failures.length === 0);
    }
  });

  it('every pair result carries the verdict for its grid', { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
    const { results } = runTests(FONT);
    const verdict = new Map(
      results.metric_control.map((c) => [`${c.size}@${c.scale}`, c.reliable]),
    );
    for (const pair of results.confusable_pairs) {
      assert.ok('metric_reliable' in pair, 'pair result must carry metric_reliable');
      assert.equal(
        pair.metric_reliable,
        verdict.get(`${pair.size}@${pair.scale}`),
        `${pair.pair} at ${pair.size}px @${pair.scale}x must match its grid's control verdict`,
      );
    }
  });

  it('score_pairs excludes rejected grids and accounts for every result', { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
    const { results, score } = runTests(FONT);
    const rejected = results.confusable_pairs.filter((p) => !p.metric_reliable);
    assert.equal(
      score.total + score.excluded,
      results.confusable_pairs.length,
      'scored + excluded must account for every pair result',
    );
    assert.equal(score.excluded, rejected.length, 'excluded must be exactly the rejected grids');
    const scoredPasses = results.confusable_pairs.filter((p) => p.metric_reliable && p.pass).length;
    assert.equal(score.passed, scoredPasses, 'a rejected grid must count as neither pass nor fail');
  });
});

// CONFUSABLE_PAIRS answers "are these two too similar". Nothing answered "is
// this glyph the letterform it claims to be", so a `$` drawn as a bar with a
// lobe on each side — 36% narrower than the `S` it is supposed to contain —
// passed every check in the repo, in all fourteen direction fonts (#326).
describe('Derived-pair width control', () => {
  function derived(args, fontFile = 'Kognabo-Regular.ttf') {
    const driver = `
import importlib.util, sys, json
spec = importlib.util.spec_from_file_location('rt', sys.argv[1])
rt = importlib.util.module_from_spec(spec); sys.modules['rt'] = rt
spec.loader.exec_module(rt)
font = sys.argv[2]
calls = json.loads(sys.argv[3])
out = []
for char, base, size, scale in calls:
    out.append(rt.check_derived_pair(char, base, 0.76, f'{char} from {base}', font, size, scale))
print(json.dumps({
    'calls': out,
    'symbols': rt.SYMBOLS,
    'samples': [s['text'] for s in rt.SAMPLE_STRINGS],
    'min_base': rt.MIN_BASE_INK_PX,
    'pairs': rt.DERIVED_PAIRS,
    'width_control_24': rt.validate_width_metric(font, 24, 2),
    'width_control_3': rt.validate_width_metric(font, 3, 1),
}))
`;
    const out = execFileSync(
      'python3',
      ['-c', driver, SCRIPT, resolve(FONTS_DIR, fontFile), JSON.stringify(args)],
      { encoding: 'utf-8', timeout: 300_000, maxBuffer: 64 * 1024 * 1024 },
    );
    return JSON.parse(out);
  }

  for (const fontFile of ALL_FONTS) {
    it(`${fontFile}: $ is measured against S on a grid that resolves it, and passes`, { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
      const { results } = runTests(fontFile);
      assert.ok(Array.isArray(results.derived_pairs), 'run_tests must report derived_pairs');
      const measured = results.derived_pairs.filter((r) => r.measurable);
      // Without this the suite is satisfied by a check that skips every grid.
      assert.ok(measured.length > 0, `${fontFile} must measure $ on at least one grid`);
      for (const r of measured) {
        assert.equal(r.pass, true, `${r.pair} at ${r.size}px @${r.scale}x scored ${r.ratio}`);
      }
    });
  }

  // The one assertion a stub cannot satisfy: `|` is present, is not an S, and
  // must be rejected on the same grid where `$` is accepted.
  it('rejects a bar measured against S on the grid where $ passes', { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
    const { calls } = derived([
      ['|', 'S', 24, 2],
      ['$', 'S', 24, 2],
    ]);
    const [bar, dollar] = calls;
    assert.equal(bar.measurable, true, '| and S are both mapped at 24px @2x');
    assert.equal(bar.pass, false, `| scored ${bar.ratio} against S and was not rejected`);
    assert.equal(dollar.measurable, true);
    assert.equal(dollar.pass, true, `$ scored ${dollar.ratio} against S`);
    assert.ok(dollar.ratio > bar.ratio, '$ must measure wider against S than | does');
  });

  it('an unmapped char is excluded, not passed and not failed', { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
    // An unmapped codepoint still renders ink — .notdef — so "has ink" cannot
    // stand in for "the font draws this".
    const { calls } = derived([['Ж', 'S', 24, 2]]);
    const [r] = calls;
    assert.equal(r.measurable, false, 'an unmapped char must not be measured');
    assert.ok(r.reason.includes('unmapped'), `reason must name it: ${r.reason}`);
    assert.equal('pass' in r, false, 'an excluded result carries no verdict');
  });

  it('a grid too coarse to resolve the base is excluded by name', { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
    const { calls, min_base } = derived([
      ['$', 'S', 12, 1],
      ['$', 'S', 24, 2],
    ]);
    const [coarse, fine] = calls;
    assert.equal(coarse.measurable, false, '12px @1x resolves S to ~6px of ink');
    assert.ok(coarse.reason.includes(`${min_base}px`), `reason must name the gate: ${coarse.reason}`);
    assert.equal(fine.measurable, true, '24px @2x must stay measurable');
  });

  it('the width measure has a control that a constant fails', { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
    const { width_control_24, width_control_3 } = derived([]);
    assert.deepEqual(width_control_24, [], 'W must measure wider than I at 24px @2x');
    // 3px leaves no ink at all, which trips the first branch. The ordering
    // branch needs a measure that answers — and answers the same for every
    // glyph, which is what a stubbed or cached ink_width would do.
    assert.ok(width_control_3.length > 0, '3px @1x cannot hold W and I apart; the control must say so');
    const driver = `
import importlib.util, sys, json
spec = importlib.util.spec_from_file_location('rt', sys.argv[1])
rt = importlib.util.module_from_spec(spec); sys.modules['rt'] = rt
spec.loader.exec_module(rt)
rt.ink_width = lambda char, font_path, size, scale: 7
print(json.dumps(rt.validate_width_metric(sys.argv[2], 24, 2)))
`;
    const constant = JSON.parse(
      execFileSync('python3', ['-c', driver, SCRIPT, FONT], { encoding: 'utf-8', timeout: 60_000 }),
    );
    assert.ok(constant.length > 0, 'a width measure that returns a constant must fail the control');
    assert.ok(constant[0].includes('wider than I'), `the failure must name the ordering: ${constant[0]}`);
  });

  // pair_fail already exits 1 on these fonts, so dropping derived_fail from the
  // same condition changes nothing measurable — unless the confusable column is
  // empty. Then the derived column is the only thing that can set the code.
  it('a failed derived pair alone sets a non-zero exit code', { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
    const driver = `
import importlib.util, sys
spec = importlib.util.spec_from_file_location('rt', sys.argv[1])
rt = importlib.util.module_from_spec(spec); sys.modules['rt'] = rt
spec.loader.exec_module(rt)
rt.CONFUSABLE_PAIRS = []
rt.DERIVED_PAIRS = [('|', 'S', 0.76, 'bar from S')]
sys.argv = ['rasterization-test.py', sys.argv[2], '--sizes', '24', '--scales', '2']
try:
    rt.main()
    code = 0
except SystemExit as e:
    code = e.code or 0
print(code)
`;
    const out = execFileSync('python3', ['-c', driver, SCRIPT, FONT], {
      encoding: 'utf-8',
      timeout: 120_000,
    });
    assert.equal(out.trim().split('\n').pop(), '1', 'a failed derived pair must exit non-zero');
  });

  it('score_derived accounts for every result and scores no excluded one', { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
    const { results } = runTests(FONT);
    const driver = `
import importlib.util, sys, json
spec = importlib.util.spec_from_file_location('rt', sys.argv[1])
rt = importlib.util.module_from_spec(spec); sys.modules['rt'] = rt
spec.loader.exec_module(rt)
print(json.dumps(rt.score_derived(json.loads(sys.argv[2]))))
`;
    const score = JSON.parse(
      execFileSync('python3', ['-c', driver, SCRIPT, JSON.stringify(results)], {
        encoding: 'utf-8',
        timeout: 60_000,
        maxBuffer: 64 * 1024 * 1024,
      }),
    );
    assert.equal(
      score.total + score.excluded,
      results.derived_pairs.length,
      'scored + excluded must account for every derived result',
    );
    assert.equal(score.passed, results.derived_pairs.filter((r) => r.measurable && r.pass).length);
    assert.equal(score.excluded, results.derived_pairs.filter((r) => !r.measurable).length);
  });

  it('the sixteen symbols #307 adds are in a rendered sample string', { skip: !pillowAvailable() && 'Pillow not installed' }, () => {
    const { symbols, samples } = derived([]);
    assert.equal(symbols.length, 16, 'SYMBOLS must hold the sixteen Basic Latin symbols');
    const all = samples.join('');
    for (const ch of symbols) {
      assert.ok(all.includes(ch), `no sample string renders '${ch}'`);
    }
  });
});
