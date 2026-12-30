import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const SCRIPT = join(import.meta.dirname, 'scorecard.mjs');

function run(...args) {
  return execFileSync('node', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'development' } });
}

function writeCard(path, card) {
  writeFileSync(path, JSON.stringify(card));
}

function makeCard(overrides = {}) {
  return {
    concept: 'Test Concept',
    evaluator: 'Tester',
    date: '2026-01-01',
    scores: {
      'visual-identity': 4,
      'versatility': 3,
      'general-readability': 5,
      'small-size-readability': 4,
      'ocr-accuracy': 3,
      'ambiguous-glyph-clarity': 4,
      'numeral-clarity': 4,
      'punctuation-clarity': 3,
      'bold-italic-potential': 3,
      'long-form-suitability': 4,
    },
    ...overrides,
  };
}

describe('scorecard', () => {
  it('prints usage with no arguments', () => {
    const out = run();
    assert.ok(out.includes('Usage:'));
    assert.ok(out.includes('concept'));
  });

  it('scores a single card correctly', () => {
    const tmp = join(tmpdir(), `scorecard-test-${Date.now()}.json`);
    try {
      const card = makeCard();
      writeCard(tmp, card);
      const out = run(tmp);
      assert.ok(out.includes('Concept: Test Concept'));
      assert.ok(out.includes('✓ Viable'));
      // weighted total: (4+3+5+4+3)*2 + (4+4+3+3+4)*1 = 38+18 = 56
      assert.ok(out.includes('56 / 75'));
    } finally {
      unlinkSync(tmp);
    }
  });

  it('marks a card not viable when a 2× dimension is below 3', () => {
    const tmp = join(tmpdir(), `scorecard-test-${Date.now()}.json`);
    try {
      const card = makeCard();
      card.scores['ocr-accuracy'] = 2;
      writeCard(tmp, card);
      const out = run(tmp);
      assert.ok(out.includes('✗ Not viable'));
    } finally {
      unlinkSync(tmp);
    }
  });

  it('accepts half-point scores', () => {
    const tmp = join(tmpdir(), `scorecard-test-${Date.now()}.json`);
    try {
      const card = makeCard();
      card.scores['visual-identity'] = 3.5;
      writeCard(tmp, card);
      const out = run(tmp);
      assert.ok(out.includes('Concept: Test Concept'));
    } finally {
      unlinkSync(tmp);
    }
  });

  it('rejects invalid scores', () => {
    const tmp = join(tmpdir(), `scorecard-test-${Date.now()}.json`);
    try {
      const card = makeCard();
      card.scores['visual-identity'] = 6;
      writeCard(tmp, card);
      assert.throws(() => run(tmp), /must be 1–5/);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('rejects missing dimensions', () => {
    const tmp = join(tmpdir(), `scorecard-test-${Date.now()}.json`);
    try {
      const card = makeCard();
      delete card.scores['numeral-clarity'];
      writeCard(tmp, card);
      assert.throws(() => run(tmp), /missing/);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('compares two cards and ranks them', () => {
    const tmp1 = join(tmpdir(), `scorecard-test-a-${Date.now()}.json`);
    const tmp2 = join(tmpdir(), `scorecard-test-b-${Date.now()}.json`);
    try {
      writeCard(tmp1, makeCard({ concept: 'Alpha' }));
      const beta = makeCard({ concept: 'Beta' });
      beta.scores['visual-identity'] = 5;
      beta.scores['versatility'] = 5;
      writeCard(tmp2, beta);
      const out = run(tmp1, tmp2);
      assert.ok(out.includes('=== Comparison ==='));
      assert.ok(out.includes('Top pick: Beta'));
    } finally {
      unlinkSync(tmp1);
      unlinkSync(tmp2);
    }
  });
});
