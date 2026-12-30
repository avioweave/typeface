/**
 * Deterministic font serialization.
 *
 * opentype.js treats `createdTimestamp: 0` as falsy (unset) and falls back to
 * Date.now(). It always stamps `modified` from Date.now() with no override.
 *
 * This wrapper freezes Date during toArrayBuffer() so both timestamps land on
 * Unix epoch 0 (1904-01-01 in OpenType terms), keeping builds byte-identical.
 */

export function toArrayBufferDeterministic(font) {
  const RealDate = globalThis.Date;
  const epoch = new RealDate(0);
  globalThis.Date = function (...args) {
    if (args.length === 0) return epoch;
    return new RealDate(...args);
  };
  globalThis.Date.now = () => 0;
  globalThis.Date.parse = RealDate.parse;
  globalThis.Date.UTC = RealDate.UTC;
  globalThis.Date.prototype = RealDate.prototype;
  try {
    return font.toArrayBuffer();
  } finally {
    globalThis.Date = RealDate;
  }
}
