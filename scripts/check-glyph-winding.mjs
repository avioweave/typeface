/**
 * check-glyph-winding.mjs
 *
 * Ratchet over contours that cross each other while wound opposite ways.
 *
 * Two contours laid across each other — a stem over a bowl, a slash over a
 * ring — are meant to union. Wound against each other, the nonzero fill rule
 * cancels the lens where they overlap and the join renders white. Kognabo-Mono
 * ships that way across its lowercase (#368): `a` `b` `d` `g` `p` `q` are cut at
 * the bowl, `n` reads as `Π`. Nothing else in the repo sees it — the cut leaves
 * enough edge ink that the rasterization and OCR controls both pass the face.
 *
 * This does NOT decide which winding convention wins. That is a call about the
 * drawings and it belongs to @lewismoten (#368). What it does is fix the set in
 * place: the baseline lists every glyph that cancels today, and the check fails
 * if a face gains one — or if a listed one is fixed and left in the file, so the
 * baseline cannot quietly rot into a permanent exemption.
 *
 * Not every baselined glyph is a visible defect. `Æ` `&` `ð` in the superellipse
 * faces are plainly cut at 140px; `8` `Q` `Ø` `@` read solid at the same size,
 * because their lens is a sliver. The baseline is a regression fence, not a
 * defect list, and the entries are what the geometry says rather than what a
 * proof sheet shows.
 *
 * Usage: node scripts/check-glyph-winding.mjs [--update]
 */

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import opentype from 'opentype.js';

import { cancellingOverlaps } from './glyph-counters.mjs';
import { BASELINE_STAGE, readStamp } from './directions-pipeline.mjs';

const repoRoot = resolve(import.meta.dirname, '..');
// Overridable so the test can point the gate at a tampered copy and assert the
// exit code, rather than editing the committed baseline in place.
const baselinePath =
  process.env.GLYPH_WINDING_BASELINE ?? resolve(repoRoot, 'scripts', 'glyph-winding-baseline.json');

/** Every built face this check reads, as repo-relative paths. */
export function fontFiles(root = repoRoot) {
  const files = [];
  for (const dir of ['fonts', 'directions']) {
    const abs = resolve(root, dir);
    if (!existsSync(abs)) continue;
    for (const name of readdirSync(abs).sort()) {
      if (name.endsWith('.ttf')) files.push(`${dir}/${name}`);
    }
  }
  return files;
}

/** Glyph names in `file` with at least one cancelling overlap, sorted. */
export function cancellingGlyphs(file) {
  const bytes = readFileSync(file);
  const font = opentype.parse(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  );
  const names = [];
  for (let i = 0; i < font.glyphs.length; i += 1) {
    const glyph = font.glyphs.get(i);
    if (!cancellingOverlaps(glyph).length) continue;
    // Kognabo-Variable carries no `post` names, and two of its flagged glyphs
    // have no unicode either — so neither is a key. The index is, for a build
    // this repo already pins to be byte-deterministic.
    names.push(glyph.name ?? `index:${i}`);
  }
  return names.sort();
}

/** { "fonts/Kognabo-Mono.ttf": ["A", "B", ...], ... } over every built face. */
export function scan(root = repoRoot) {
  const report = {};
  for (const rel of fontFiles(root)) {
    report[rel] = cancellingGlyphs(resolve(root, rel));
  }
  return report;
}

/** Per-file added/removed against a baseline, as a flat list of lines. */
export function diffAgainst(baseline, report) {
  const problems = [];
  const files = new Set([...Object.keys(baseline), ...Object.keys(report)]);
  for (const file of [...files].sort()) {
    const was = new Set(baseline[file] ?? []);
    const now = new Set(report[file] ?? []);
    if (!(file in baseline)) {
      problems.push(`${file}: not in the baseline (${now.size} cancelling glyph(s))`);
      continue;
    }
    if (!(file in report)) {
      problems.push(`${file}: in the baseline but not built`);
      continue;
    }
    const added = [...now].filter((g) => !was.has(g));
    const removed = [...was].filter((g) => !now.has(g));
    if (added.length) problems.push(`${file}: gained ${added.join(' ')}`);
    if (removed.length) {
      problems.push(`${file}: no longer cancels ${removed.join(' ')} — drop it from the baseline`);
    }
  }
  return problems;
}

/**
 * Why this tree cannot be scored against the baseline, or `null` when it can.
 *
 * The baseline describes the `directions/` that `generate-directions.mjs`
 * writes. `build:directions` runs `remove-overlaps.py` over the same directory,
 * and an overlap-free face has no cancelling contours left, so every baselined
 * `directions/` entry reads as a glyph that was fixed and never removed from
 * the file. That is the one branch of `diffAgainst` whose remediation —
 * "drop it from the baseline" — is actively wrong here: following it deletes 41
 * correct entries and retires the fence for `directions/` (#392).
 *
 * An unstamped tree returns `null`. Every working copy built before the stamp
 * existed is unstamped, and refusing those would fail closed on trees that are
 * fine.
 */
export function pipelineMismatch(root = repoRoot) {
  const stage = readStamp(root);
  if (stage === null || stage === BASELINE_STAGE) return null;
  return (
    `directions/ was built by ${stage}, and the baseline describes ${BASELINE_STAGE}.\n` +
    `  Those two pipelines disagree about contours, so this tree cannot be scored\n` +
    `  against the baseline and --update would record the wrong one (#392).\n` +
    `  Rebuild with: npm run build:fonts`
  );
}

/**
 * What `--update` is about to record, as lines, against the baseline it replaces.
 *
 * `--update` rewrites the file wholesale and printed one number: `255 cancelling
 * glyph(s)`. A number with nothing to compare it to reads as invariant — 255 and
 * 249 print the same shape — so an author can widen the exemption by six glyphs,
 * see a line that looks like every other run of the command, and commit it. The
 * next reader gets `✅ 255 cancelling glyph(s), all baselined`, which is also true
 * of 249. Measured on `feature/343-symbol-shadowing` (#344): 249 → 255, and the
 * six are `at` and `dollar` entering Regular, Italic and Variable.
 *
 * This does not decide anything — growth is legitimate whenever a PR swaps a
 * drawing for one that cancels. It only makes the growth impossible to record
 * without reading it.
 */
export function updateSummary(before, after) {
  const lines = [];
  for (const file of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const was = new Set(before[file] ?? []);
    const now = new Set(after[file] ?? []);
    const added = [...now].filter((g) => !was.has(g)).map((g) => `+${g}`);
    const removed = [...was].filter((g) => !now.has(g)).map((g) => `-${g}`);
    if (added.length || removed.length) lines.push(`${file}: ${[...added, ...removed].join(' ')}`);
  }
  return lines;
}

/** `249 → 255 cancelling glyph(s) (+6)`, or `255 cancelling glyph(s), unmoved`. */
export function totalsLine(before, after) {
  const sum = (report) => Object.values(report).reduce((n, g) => n + g.length, 0);
  const [was, now] = [sum(before), sum(after)];
  if (was === now) return `${now} cancelling glyph(s), unmoved`;
  return `${was} → ${now} cancelling glyph(s) (${now > was ? '+' : ''}${now - was})`;
}

function main() {
  const mismatch = pipelineMismatch();
  if (mismatch) {
    console.error(`\n⛔ Not scoring this tree:\n  ${mismatch}`);
    process.exitCode = 1;
    return;
  }

  const report = scan();
  const total = Object.values(report).reduce((n, g) => n + g.length, 0);

  if (process.argv.includes('--update')) {
    const before = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : {};
    const moved = updateSummary(before, report);
    writeFileSync(baselinePath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Wrote ${basename(baselinePath)}: ${totalsLine(before, report)}`);
    for (const line of moved) console.log(`  ${line}`);
    return;
  }

  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const problems = diffAgainst(baseline, report);

  for (const rel of Object.keys(report)) {
    console.log(`  ${String(report[rel].length).padStart(3)}  ${rel}`);
  }

  if (!problems.length) {
    console.log(`✅ ${total} cancelling glyph(s), all baselined (#368)`);
    return;
  }

  console.error('\n❌ Contour winding moved against the baseline:');
  for (const line of problems) console.error(`  ${line}`);
  console.error('\nRe-record with: node scripts/check-glyph-winding.mjs --update');
  process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) main();
