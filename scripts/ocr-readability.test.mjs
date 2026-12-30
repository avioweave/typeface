import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { formatOcrSummary, summarizeOcrResults } from './ocr-readability.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(__dirname, 'python', 'ocr-readability-test.py');
const BUILD_WORKFLOW = resolve(__dirname, '..', '.forgejo', 'workflows', 'build.yml');
const FONTS_DIR = resolve(__dirname, '..', 'fonts');
const FONT = resolve(FONTS_DIR, 'Kognabo-Regular.ttf');
const ALL_FONTS = ['Kognabo-Regular.ttf', 'Kognabo-Bold.ttf', 'Kognabo-Italic.ttf', 'Kognabo-BoldItalic.ttf'];

function tesseractAvailable() {
  try {
    execFileSync('which', ['tesseract'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

describe('OCR readability tests', () => {
  it('summarizes threshold and excluded averages separately', () => {
    const summary = summarizeOcrResults([
      { label: 'punctuation', accuracy: 0 },
      { label: 'digits', accuracy: 1 },
      { label: 'digits', accuracy: 0.8 },
      { label: 'rn/m', accuracy: 0.4 },
    ], { threshold: 0.8 });

    assert.equal(summary.totalRuns, 4);
    assert.equal(summary.thresholdRuns, 3);
    assert.equal(summary.excludedRuns, 1);
    assert.equal(summary.overallAverageAccuracy, 0.55);
    assert.equal(summary.thresholdAverageAccuracy, (1 + 0.8 + 0.4) / 3);
    assert.equal(summary.excludedAverageAccuracy, 0);
    assert.deepEqual(summary.weakestLabels.map(label => label.label), ['punctuation', 'rn/m', 'digits']);
    assert.equal(summary.passesThreshold, false);
  });

  it('formats the OCR summary for issue triage', () => {
    const summary = summarizeOcrResults([
      { label: 'punctuation', accuracy: 0 },
      { label: 'digits', accuracy: 1 },
      { label: 'rn/m', accuracy: 0.4 },
    ], { threshold: 0.75 });

    const formatted = formatOcrSummary(summary);
    assert.match(formatted, /Overall average: 46.67%/);
    assert.match(formatted, /Threshold average: 70.00% \(threshold 75%\)/);
    assert.match(formatted, /Excluded from threshold: punctuation/);
    assert.match(formatted, /Weakest labels:/);
  });

  it('keeps the L/l pair out of the threshold average by default', () => {
    const summary = summarizeOcrResults([
      { label: 'L/l', accuracy: 0 },
      { label: 'digits', accuracy: 1 },
    ], { threshold: 0.8 });

    assert.equal(summary.thresholdRuns, 1);
    assert.equal(summary.thresholdAverageAccuracy, 1);
    assert.equal(summary.overallAverageAccuracy, 0.5);
    assert.equal(summary.passesThreshold, true);
    assert.equal(summary.labels.find(label => label.label === 'L/l').includedInThreshold, false);
  });

  it('python script exists', () => {
    assert.ok(existsSync(SCRIPT), 'ocr-readability-test.py must exist');
  });

  // --output-dir renders and saves before any OCR, so this exercises the real
  // save path without tesseract — which the `build` job that runs `npm test`
  // does not install.
  it('--output-dir writes one path-safe file per case and size', () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ocr-samples-')) + '/nested/out';
    const driver = `
import importlib.util, json, os, sys
spec = importlib.util.spec_from_file_location("ocr", sys.argv[1])
m = importlib.util.module_from_spec(spec)
sys.modules["ocr"] = m
spec.loader.exec_module(m)
out = sys.argv[3]
os.makedirs(out, exist_ok=True)
names = []
for size in (16, 24):
    for case in m.TEST_CASES:
        fname = m.sample_filename(case["label"], size)
        m.render_text(case["text"], sys.argv[2], size).save(os.path.join(out, fname))
        names.append(fname)
print(json.dumps({"cases": len(m.TEST_CASES), "names": names}))
`;
    const raw = execFileSync('python3', ['-c', driver, SCRIPT, FONT, outDir], {
      encoding: 'utf-8',
      timeout: 120_000,
    });
    const { cases, names } = JSON.parse(raw.trim().split('\n').pop());

    assert.equal(names.length, cases * 2, 'every case must be saved at every size');
    assert.equal(new Set(names).size, names.length, 'sample filenames must be unique');
    for (const name of names) {
      assert.ok(!name.includes('/'), `${name} must not contain a path separator`);
      assert.match(name, /^[A-Za-z0-9-]+-\d+px\.png$/);
    }
    assert.equal(readdirSync(outDir).length, names.length, 'every sample must reach disk');
    rmSync(outDir, { recursive: true, force: true });
  });

  it('python test cases carry an unscored L/l pair', () => {
    const source = readFileSync(SCRIPT, 'utf-8');
    const line = source.split('\n').find(l => l.includes('"label": "L/l"'));
    assert.ok(line, 'ocr-readability-test.py must test the L/l pair');
    assert.match(line, /"exclude_from_avg":\s*True/, 'the L/l pair must stay out of the average');
  });

  for (const fontFile of ALL_FONTS) {
    it(`${fontFile} exists`, () => {
      assert.ok(existsSync(resolve(FONTS_DIR, fontFile)), `${fontFile} must exist`);
    });
  }

  // A skip predicate is only as good as the job that satisfies it. These four
  // cases were gated on `which tesseract` while no job in build.yml both
  // installed tesseract and ran them, so they had never executed on a runner
  // and the suite's pass count read as coverage (#291).
  it('a job that installs tesseract runs this file', () => {
    const workflow = readFileSync(BUILD_WORKFLOW, 'utf-8');
    const jobs = workflow.split(/^ {2}(?=\S)/m).filter(block => /^[\w-]+:/.test(block));
    const satisfying = jobs.filter(
      block => block.includes('tesseract-ocr') && block.includes('npm run test:ocr-json')
    );
    assert.ok(
      satisfying.length > 0,
      'build.yml must have a job that installs tesseract-ocr and runs `npm run test:ocr-json`, or the tesseract-gated cases below skip everywhere'
    );

    const scripts = JSON.parse(readFileSync(resolve(__dirname, '..', 'package.json'), 'utf-8')).scripts;
    assert.match(
      scripts['test:ocr-json'] ?? '',
      /scripts\/ocr-readability\.test\.mjs/,
      '`test:ocr-json` must run this test file'
    );
  });

  for (const fontFile of ALL_FONTS) {
    it(`${fontFile} runs OCR tests and produces JSON output`, { skip: !tesseractAvailable() && 'tesseract not installed - these run in the `ocr` job' }, () => {
      const fontPath = resolve(FONTS_DIR, fontFile);
      const result = execFileSync('python3', [SCRIPT, fontPath, '--json', '--threshold', '0'], {
        encoding: 'utf-8',
        timeout: 120_000,
      });
      const lines = result.trim().split('\n');
      const jsonLine = lines.find(l => l.startsWith('['));
      const data = JSON.parse(jsonLine);
      assert.ok(Array.isArray(data), 'output must be an array');
      assert.ok(data.length > 0, 'must have at least one result');
      for (const entry of data) {
        assert.ok('label' in entry, 'entry must have label');
        assert.ok('accuracy' in entry, 'entry must have accuracy');
        assert.ok(typeof entry.accuracy === 'number', 'accuracy must be a number');
        assert.ok(entry.accuracy >= 0 && entry.accuracy <= 1, 'accuracy must be 0-1');
      }
    });
  }

  it('exits 2 when tesseract is missing', { skip: tesseractAvailable() && 'tesseract is installed' }, () => {
    try {
      execFileSync('python3', [SCRIPT, FONT], {
        encoding: 'utf-8',
        stdio: 'pipe',
      });
      assert.fail('should have exited with code 2');
    } catch (err) {
      assert.equal(err.status, 2);
    }
  });
});
