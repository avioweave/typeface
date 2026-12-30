/**
 * Direct tests for the concept manifest.
 *
 * `concepts.mjs` is what makes the candidate-set check able to fail (#197), and
 * it landed in #236 imported by one test and asserted by none. Both predicates
 * failed open: `isConcept` hard-wired to `true`, or `variantOf` to its argument,
 * left a genuinely new ninth concept sitting in `directions/` with the whole
 * suite green. That is the defect #197 was filed about, one level down — so the
 * manifest gets its own assertions rather than being exercised only through the
 * checks that depend on it (#237).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CONCEPT_DIRECTIONS, isConcept, variantOf } from './concepts.mjs';

test('the manifest pins exactly the eight concepts', () => {
  // Listed out rather than counted, for the same reason the manifest exists:
  // a length check passes for any eight ids, including eight wrong ones.
  assert.deepEqual(CONCEPT_DIRECTIONS, [
    '01-neo-grotesque',
    '02-humanist',
    '03-geometric',
    '04-mechanical',
    '05-high-contrast',
    '06-rounded',
    '07-condensed-ui',
    '08-superellipse',
  ]);
});

test('isConcept recognises the eight and nothing else', () => {
  for (const id of CONCEPT_DIRECTIONS) {
    assert.ok(isConcept(id), `${id} is in the manifest but isConcept said no`);
  }
  // A ninth proposal, and a variant of an existing one. Neither is a concept
  // until someone adds it to the list on purpose.
  assert.ok(!isConcept('09-slab'));
  assert.ok(!isConcept('04-mechanical-bold'));
  assert.ok(!isConcept(''));
});

test('variantOf names the concept a variant belongs to', () => {
  assert.equal(variantOf('04-mechanical-bold'), '04-mechanical');
  assert.equal(variantOf('04-mechanical-italic'), '04-mechanical');
  assert.equal(variantOf('08-superellipse-bold-italic'), '08-superellipse');
});

test('variantOf returns null for anything that is not a variant', () => {
  // A ninth concept, and each of the eight themselves: a concept is not a
  // variant of itself, or `nothing joins the candidate set` would never fire.
  assert.equal(variantOf('09-slab'), null);
  for (const id of CONCEPT_DIRECTIONS) {
    assert.equal(variantOf(id), null, `${id} reported itself as a variant`);
  }
});

test('variantOf requires the separator, not just the prefix', () => {
  // The match is `${concept}-`. Without the hyphen, `08-superellipsed` would
  // be adopted as a variant of `08-superellipse` and skip the decision.
  assert.equal(variantOf('08-superellipsed'), null);
  assert.equal(variantOf('08-superellipse2'), null);
});
