import { test } from 'node:test';
import assert from 'node:assert/strict';

import { toArrayBufferDeterministic } from './deterministic-head.mjs';

test('serializes with a fixed clock and restores Date', () => {
  const originalDate = globalThis.Date;
  const originalParse = originalDate.parse;
  const originalUTC = originalDate.UTC;
  const originalInstance = new originalDate(2026, 9, 6);
  const result = toArrayBufferDeterministic({
    toArrayBuffer() {
      assert.equal(Date.now(), 0);
      assert.equal(new Date().getTime(), 0);
      return 'serialized';
    },
  });

  assert.equal(result, 'serialized');
  assert.equal(globalThis.Date, originalDate);
  assert.equal(Date.parse, originalParse);
  assert.equal(Date.UTC, originalUTC);
  assert.equal(Date.parse('2026-10-06T00:00:00Z'), originalParse('2026-10-06T00:00:00Z'));
  assert.equal(Date.UTC(2026, 9, 6), originalUTC(2026, 9, 6));
  assert.equal(new Date(originalInstance).getTime(), originalInstance.getTime());
  assert.notEqual(Date.now(), 0);
});

test('restores Date when serialization throws', () => {
  const originalDate = globalThis.Date;
  const originalParse = originalDate.parse;
  const originalUTC = originalDate.UTC;
  const originalInstance = new originalDate(2026, 9, 6);
  const error = new Error('serialization failed');

  assert.throws(
    () => toArrayBufferDeterministic({ toArrayBuffer: () => { throw error; } }),
    error
  );

  assert.equal(globalThis.Date, originalDate);
  assert.equal(Date.parse, originalParse);
  assert.equal(Date.UTC, originalUTC);
  assert.equal(Date.parse('2026-10-06T00:00:00Z'), originalParse('2026-10-06T00:00:00Z'));
  assert.equal(Date.UTC(2026, 9, 6), originalUTC(2026, 9, 6));
  assert.equal(new Date(originalInstance).getTime(), originalInstance.getTime());
});
