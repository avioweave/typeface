/**
 * Run OCR readability tests against built font files.
 * Delegates to scripts/python/ocr-readability-test.py.
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DEFAULT_FONT_PATH = resolve(ROOT, 'fonts', 'Kognabo-Regular.ttf');
const SCRIPT_PATH = resolve(__dirname, 'python', 'ocr-readability-test.py');

function average(entries) {
  if (!entries.length) return 0;
  return entries.reduce((sum, entry) => sum + entry.accuracy, 0) / entries.length;
}

export function summarizeOcrResults(results, {
  threshold = 0.8,
  excludedLabels = ['punctuation', 'L/l'],
} = {}) {
  const excluded = new Set(excludedLabels);
  const includedResults = results.filter(result => !excluded.has(result.label));
  const excludedResults = results.filter(result => excluded.has(result.label));
  const byLabel = new Map();

  for (const result of results) {
    const bucket = byLabel.get(result.label) || [];
    bucket.push(result);
    byLabel.set(result.label, bucket);
  }

  const labels = [...byLabel.entries()]
    .map(([label, entries]) => ({
      label,
      averageAccuracy: average(entries),
      minAccuracy: Math.min(...entries.map(entry => entry.accuracy)),
      maxAccuracy: Math.max(...entries.map(entry => entry.accuracy)),
      runs: entries.length,
      includedInThreshold: !excluded.has(label),
    }))
    .sort((a, b) => a.averageAccuracy - b.averageAccuracy || a.label.localeCompare(b.label));

  return {
    threshold,
    excludedLabels: [...excluded],
    overallAverageAccuracy: average(results),
    thresholdAverageAccuracy: average(includedResults),
    excludedAverageAccuracy: average(excludedResults),
    totalRuns: results.length,
    thresholdRuns: includedResults.length,
    excludedRuns: excludedResults.length,
    labels,
    weakestLabels: labels.slice(0, 3),
    passesThreshold: average(includedResults) >= threshold,
  };
}

export function formatOcrSummary(summary) {
  const lines = [
    `Overall average: ${(summary.overallAverageAccuracy * 100).toFixed(2)}%`,
    `Threshold average: ${(summary.thresholdAverageAccuracy * 100).toFixed(2)}% (threshold ${(summary.threshold * 100).toFixed(0)}%)`,
  ];

  if (summary.excludedRuns > 0) {
    lines.push(
      `Excluded from threshold: ${summary.excludedLabels.join(', ')} (${summary.excludedRuns} runs, ${(summary.excludedAverageAccuracy * 100).toFixed(2)}%)`,
    );
  }

  if (summary.weakestLabels.length > 0) {
    lines.push('Weakest labels:');
    for (const label of summary.weakestLabels) {
      lines.push(
        `- ${label.label}: ${(label.averageAccuracy * 100).toFixed(2)}% avg (${label.runs} runs${label.includedInThreshold ? '' : ', excluded'})`,
      );
    }
  }

  return `${lines.join('\n')}\n`;
}

export function runOcrTests({ threshold = 0.8, json = false, fontPath = DEFAULT_FONT_PATH } = {}) {
  if (!existsSync(fontPath)) {
    throw new Error(`Font not found: ${fontPath}`);
  }

  const args = [SCRIPT_PATH, fontPath, '--threshold', String(threshold)];
  if (json) args.push('--json');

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
    const results = runOcrTests({ json: true });
    process.stdout.write(formatOcrSummary(summarizeOcrResults(results)));
  } catch (err) {
    if (err.status === 2) {
      console.error('Tesseract is not installed. Install with: apt-get install -y tesseract-ocr');
      process.exit(2);
    }
    console.error(err.stderr || err.message);
    process.exit(err.status || 1);
  }
}
