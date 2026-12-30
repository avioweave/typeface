/**
 * The eight concept directions.
 *
 * These are the competing proposals @lewismoten chose *from* in #155. Anything
 * else in `directions/` is a variant of one of them — a weight, a slant — and a
 * variant is not a peer of a losing candidate.
 *
 * The list is deliberately hand-maintained. Deriving it from the directory
 * would put expectation and actual on one source, which is how the previous
 * count check stopped being able to fail (#197).
 *
 * It lives outside `directions/` because `loadDirections` imports every `.mjs`
 * in there and reads a spec off the default export.
 */
export const CONCEPT_DIRECTIONS = [
  '01-neo-grotesque',
  '02-humanist',
  '03-geometric',
  '04-mechanical',
  '05-high-contrast',
  '06-rounded',
  '07-condensed-ui',
  '08-superellipse',
];

/** Is `id` one of the eight? */
export function isConcept(id) {
  return CONCEPT_DIRECTIONS.includes(id);
}

/**
 * The concept `id` is a variant of, or null if it is a variant of none.
 *
 * A prefix match on the filename, so it cannot tell a weight from a proposal:
 * a ninth concept named `08-superellipse-slab` is read as a variant of the
 * eighth and never reaches a decision. The naming convention is load-bearing
 * by design — there is no mechanical way to separate the two.
 */
export function variantOf(id) {
  return CONCEPT_DIRECTIONS.find((c) => id.startsWith(`${c}-`)) ?? null;
}
