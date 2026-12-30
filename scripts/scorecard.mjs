#!/usr/bin/env node

// Reads evaluation scorecard JSON files and produces a comparison summary.
// Usage: node scripts/scorecard.mjs [file1.json] [file2.json] ...
// Each JSON file: { concept, evaluator, date, scores: { dimension: number } }

import { readFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const DIMENSIONS = [
  { key: 'visual-identity', label: 'Visual identity', weight: 2 },
  { key: 'versatility', label: 'Versatility', weight: 2 },
  { key: 'general-readability', label: 'General readability', weight: 2 },
  { key: 'small-size-readability', label: 'Small-size readability', weight: 2 },
  { key: 'ocr-accuracy', label: 'OCR accuracy', weight: 2 },
  { key: 'ambiguous-glyph-clarity', label: 'Ambiguous glyph clarity', weight: 1 },
  { key: 'numeral-clarity', label: 'Numeral clarity', weight: 1 },
  { key: 'punctuation-clarity', label: 'Punctuation clarity', weight: 1 },
  { key: 'bold-italic-potential', label: 'Bold/Italic potential', weight: 1 },
  { key: 'long-form-suitability', label: 'Long-form suitability', weight: 1 },
];

const MAX_SCORE = DIMENSIONS.reduce((sum, d) => sum + d.weight * 5, 0);
const VIABLE_THRESHOLD = 3;

function loadScorecard(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (!raw.concept || !raw.scores) {
    throw new Error(`${path}: missing "concept" or "scores"`);
  }
  return raw;
}

function validate(card, path) {
  const errors = [];
  for (const dim of DIMENSIONS) {
    const score = card.scores[dim.key];
    if (score == null) {
      errors.push(`missing "${dim.key}"`);
    } else if (typeof score !== 'number' || score < 1 || score > 5) {
      errors.push(`"${dim.key}" must be 1–5, got ${score}`);
    } else if (score % 0.5 !== 0) {
      errors.push(`"${dim.key}" must be in 0.5 increments, got ${score}`);
    }
  }
  if (errors.length) {
    throw new Error(`${path}: ${errors.join('; ')}`);
  }
}

function score(card) {
  let total = 0;
  const rows = [];
  for (const dim of DIMENSIONS) {
    const s = card.scores[dim.key];
    const weighted = dim.weight * s;
    total += weighted;
    rows.push({ ...dim, score: s, weighted });
  }
  const viable = DIMENSIONS
    .filter(d => d.weight === 2)
    .every(d => card.scores[d.key] >= VIABLE_THRESHOLD);
  return { total, rows, viable };
}

function printCard(card, result) {
  console.log(`\nConcept: ${card.concept}`);
  if (card.evaluator) console.log(`Evaluator: ${card.evaluator}`);
  if (card.date) console.log(`Date: ${card.date}`);
  console.log('');
  console.log('  #  Dimension                 Wt  Score  Weighted');
  console.log('  -  ---------                 --  -----  --------');
  result.rows.forEach((r, i) => {
    const num = String(i + 1).padStart(2);
    const label = r.label.padEnd(25);
    const wt = `${r.weight}×`.padEnd(3);
    const sc = String(r.score).padStart(3);
    const ws = String(r.weighted).padStart(5);
    console.log(`  ${num} ${label} ${wt}  ${sc}    ${ws}`);
  });
  console.log(`\n  Total: ${result.total} / ${MAX_SCORE}  ${result.viable ? '✓ Viable' : '✗ Not viable'}`);
  if (card.notes) console.log(`  Notes: ${card.notes}`);
}

function printSummary(cards) {
  if (cards.length < 2) return;
  console.log('\n\n=== Comparison ===\n');
  const ranked = [...cards].sort((a, b) => b.result.total - a.result.total);
  console.log('  Concept'.padEnd(30) + 'Total'.padStart(8) + '  Viable?');
  console.log('  -------'.padEnd(30) + '-----'.padStart(8) + '  -------');
  for (const { card, result } of ranked) {
    const name = `  ${card.concept}`.padEnd(30);
    const total = `${result.total}/${MAX_SCORE}`.padStart(8);
    const viable = result.viable ? '  ✓' : '  ✗';
    console.log(`${name}${total}${viable}`);
  }

  const best = ranked[0];
  const strongest = best.result.rows.reduce((a, b) => a.score > b.score ? a : b);
  const weakest = best.result.rows.reduce((a, b) => a.score < b.score ? a : b);
  console.log(`\n  Top pick: ${best.card.concept}`);
  console.log(`  Strongest: ${strongest.label} (${strongest.score})`);
  console.log(`  Weakest: ${weakest.label} (${weakest.score})`);
}

const files = process.argv.slice(2);
if (!files.length) {
  console.log('Usage: node scripts/scorecard.mjs <scorecard.json> [...]');
  console.log('\nExpected JSON format:');
  console.log(JSON.stringify({
    concept: 'Concept Name',
    evaluator: 'Name',
    date: 'YYYY-MM-DD',
    scores: Object.fromEntries(DIMENSIONS.map(d => [d.key, 0])),
    notes: 'optional notes',
  }, null, 2));
  process.exit(0);
}

const cards = [];
for (const file of files) {
  const card = loadScorecard(file);
  validate(card, file);
  const result = score(card);
  cards.push({ card, result });
  printCard(card, result);
}

printSummary(cards);
