import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';

const repoRoot = resolve(import.meta.dirname, '..');
const variableFontPath = resolve(repoRoot, 'fonts', 'Kognabo-Variable.ttf');

describe('Kognabo-Variable.ttf', () => {
  it('exists and is non-empty', () => {
    assert.ok(existsSync(variableFontPath), 'Kognabo-Variable.ttf must exist');
    const stats = statSync(variableFontPath);
    assert.ok(stats.size > 10_000, `Expected >10 KB, got ${stats.size} bytes`);
  });

  it('has a valid sfnt header', () => {
    const buffer = readFileSync(variableFontPath);
    const tag = buffer.subarray(0, 4).toString('ascii');
    assert.ok(
      ['\x00\x01\x00\x00', 'true'].includes(tag),
      `Expected TrueType sfnt tag, got ${JSON.stringify(tag)}`,
    );
  });

  it('pins timestamps to the Unix epoch in OpenType time', () => {
    const output = execFileSync(
      'python3',
      ['-c', 'import json, sys; from fontTools.ttLib import TTFont; head = TTFont(sys.argv[1])["head"]; print(json.dumps([head.created, head.modified]))', variableFontPath],
      { encoding: 'utf-8' },
    );
    assert.deepEqual(JSON.parse(output), [2_082_844_800, 2_082_844_800]);
  });

  it('contains fvar table', () => {
    const buffer = readFileSync(variableFontPath);
    assert.ok(findTable(buffer, 'fvar'), 'fvar table must be present');
  });

  it('contains gvar table', () => {
    const buffer = readFileSync(variableFontPath);
    assert.ok(findTable(buffer, 'gvar'), 'gvar table must be present');
  });

  it('contains STAT table', () => {
    const buffer = readFileSync(variableFontPath);
    assert.ok(findTable(buffer, 'STAT'), 'STAT table must be present');
  });

  it('contains glyf table (TrueType outlines, not CFF)', () => {
    const buffer = readFileSync(variableFontPath);
    assert.ok(findTable(buffer, 'glyf'), 'glyf table must be present');
    assert.ok(!findTable(buffer, 'CFF '), 'CFF table must not be present');
  });

  it('has wght and ital axes in fvar', () => {
    const buffer = readFileSync(variableFontPath);
    const fvar = findTable(buffer, 'fvar');
    assert.ok(fvar, 'fvar must exist');

    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const axisCount = view.getUint16(fvar.offset + 8);
    assert.ok(axisCount >= 2, `Expected at least 2 axes, got ${axisCount}`);

    const axisSize = view.getUint16(fvar.offset + 10);
    const tags = [];
    for (let i = 0; i < axisCount; i++) {
      const axisOffset = fvar.offset + 16 + (i * axisSize);
      tags.push(buffer.subarray(axisOffset, axisOffset + 4).toString('ascii'));
    }

    assert.ok(tags.includes('wght'), `Expected wght axis, found: ${tags}`);
    assert.ok(tags.includes('ital'), `Expected ital axis, found: ${tags}`);
  });

  it('has 4 named instances in fvar', () => {
    const buffer = readFileSync(variableFontPath);
    const fvar = findTable(buffer, 'fvar');
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

    const axisCount = view.getUint16(fvar.offset + 8);
    const axisSize = view.getUint16(fvar.offset + 10);
    const instanceCount = view.getUint16(fvar.offset + 12);

    assert.equal(instanceCount, 4, 'Expected 4 named instances');
  });

  it('writes an auditable report for reviewed incompatible masters', { timeout: 60_000 }, () => {
    const script = resolve(repoRoot, 'scripts', 'python', 'build-variable-font.py');
    const tmp = mkdtempSync(join(tmpdir(), 'vf-compatibility-'));
    const report = join(tmp, 'compatibility.json');

    try {
      assert.doesNotThrow(() => {
        execFileSync(
          'python3',
          [script, '--check-masters', '--report', report],
          { cwd: repoRoot, stdio: 'pipe' },
        );
      });
      const result = JSON.parse(readFileSync(report, 'utf-8'));
      assert.equal(result.status, 'pass');
      assert.deepEqual(result.unreviewed, []);
      assert.deepEqual(result.stale, []);
      assert.deepEqual(result.observed, result.expected);
    } finally {
      try { unlinkSync(report); } catch {}
      try { rmdirSync(tmp); } catch {}
    }
  });

  it('produces identical output across two builds', { timeout: 120_000 }, () => {
    const script = resolve(repoRoot, 'scripts', 'python', 'build-variable-font.py');
    const tmp = mkdtempSync(join(tmpdir(), 'vf-determinism-'));
    const out1 = join(tmp, 'run1.ttf');
    const out2 = join(tmp, 'run2.ttf');

    try {
      execFileSync('python3', [script, '--output', out1], { cwd: repoRoot, stdio: 'pipe' });
      execFileSync('python3', [script, '--output', out2], { cwd: repoRoot, stdio: 'pipe' });

      const hash1 = createHash('sha256').update(readFileSync(out1)).digest('hex');
      const hash2 = createHash('sha256').update(readFileSync(out2)).digest('hex');

      assert.equal(hash1, hash2, 'Variable font build must be deterministic');
    } finally {
      try { unlinkSync(out1); } catch {}
      try { unlinkSync(out2); } catch {}
      try { rmdirSync(tmp); } catch {}
    }
  });
});

function findTable(buffer, tag) {
  if (buffer.length < 12) return null;
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const numTables = view.getUint16(4);

  for (let i = 0; i < numTables; i++) {
    const recordOffset = 12 + (i * 16);
    if (recordOffset + 16 > buffer.length) return null;
    const tableTag = buffer.subarray(recordOffset, recordOffset + 4).toString('ascii');
    if (tableTag === tag) {
      return {
        offset: view.getUint32(recordOffset + 8),
        length: view.getUint32(recordOffset + 12),
      };
    }
  }
  return null;
}
