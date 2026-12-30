import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { contrastReviewScenarios, contrastReviewSizes } from './contrast-data.mjs';

describe('contrast-check', () => {
  it('exports at least 8 contrast scenarios', () => {
    assert.ok(contrastReviewScenarios.length >= 8, `expected ≥8, got ${contrastReviewScenarios.length}`);
  });

  it('every scenario has required fields', () => {
    for (const s of contrastReviewScenarios) {
      assert.ok(s.name, 'missing name');
      assert.ok(s.className, 'missing className');
      assert.ok(s.sample, 'missing sample');
      assert.ok(Array.isArray(s.surfaces) && s.surfaces.length > 0, 'missing surfaces');
    }
  });

  it('exports at least 3 contrast review sizes', () => {
    assert.ok(contrastReviewSizes.length >= 3, `expected ≥3, got ${contrastReviewSizes.length}`);
  });

  it('every size has label, sizePx, and weight', () => {
    for (const s of contrastReviewSizes) {
      assert.ok(s.label, 'missing label');
      assert.ok(typeof s.sizePx === 'number' && s.sizePx > 0, 'bad sizePx');
      assert.ok(typeof s.weight === 'number' && s.weight > 0, 'bad weight');
    }
  });

  it('scenario classNames are unique', () => {
    const names = contrastReviewScenarios.map((s) => s.className);
    assert.equal(new Set(names).size, names.length, 'duplicate classNames');
  });

  it('every scenario sample contains ambiguous characters', () => {
    const ambiguousPattern = /[IlO01S5B8]/;
    for (const s of contrastReviewScenarios) {
      assert.ok(ambiguousPattern.test(s.sample), `${s.name}: sample should contain ambiguous glyphs`);
    }
  });
});
