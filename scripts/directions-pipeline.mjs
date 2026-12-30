/**
 * directions-pipeline.mjs
 *
 * Records which pipeline produced the TTFs currently in `directions/`.
 *
 * There are two, and they disagree about contours. `build:fonts` runs
 * `generate-directions.mjs` and stops; `build:directions` runs it and then
 * `remove-overlaps.py`, which merges overlapping contours into single outlines.
 * An overlap-free face has no cancelling contours left in it at all, so the
 * #368 winding baseline — recorded against the first tree — reads the second as
 * 41 glyphs that stopped cancelling, and tells you to drop them (#392).
 *
 * Both outputs are gitignored, so the directory alone cannot say which one is
 * on disk. This writes it down. The stamp is a build artifact like the TTFs and
 * is gitignored with them.
 *
 * This does not decide which tree is authoritative — that is a question about
 * what the directions pipeline ships and it belongs to @lewismoten (#392). It
 * only lets a reader tell the two apart.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** The stage that wrote `directions/` last. */
export const GENERATED = 'generate-directions';
export const OVERLAPS_REMOVED = 'remove-overlaps';

/** The tree the winding baseline in `scripts/glyph-winding-baseline.json` describes. */
export const BASELINE_STAGE = GENERATED;

export function stampPath(root) {
  return resolve(root, 'directions', '.pipeline');
}

/** Record `stage` as the producer of the current `directions/`. */
export function writeStamp(root, stage) {
  const dir = resolve(root, 'directions');
  mkdirSync(dir, { recursive: true });
  writeFileSync(stampPath(root), `${stage}\n`);
}

/**
 * The recorded stage, or `null` when `directions/` predates the stamp or was
 * written by something else. `null` is not a failure: it is the state of every
 * tree built before this file existed, and the gate treats it as "unknown" and
 * proceeds, so an old working copy keeps behaving as it did.
 */
export function readStamp(root) {
  const path = stampPath(root);
  if (!existsSync(path)) return null;
  const stage = readFileSync(path, 'utf8').trim();
  return stage === '' ? null : stage;
}
