import { buildExpandedFont } from './expand-latin-set.mjs';
import { buildFont } from './type/skeleton.mjs';
import { shearAbout } from './type/geometry.mjs';

function expansionStyleFromSpec(spec) {
  return {
    sw: spec.weight.stem,
    thin: spec.weight.hairline,
    round: 0,
    serifLen: 0,
    capH: spec.metrics.capHeight,
    xH: spec.metrics.xHeight,
    descY: spec.metrics.descender,
    concept: 'D',
  };
}

function slantExpandedGlyphs(font, baseFont, spec) {
  if (!spec.slant) return;

  const baseUnicodes = new Set();
  for (let i = 0; i < baseFont.glyphs.length; i += 1) {
    const unicode = baseFont.glyphs.get(i).unicode;
    if (unicode != null) baseUnicodes.add(unicode);
  }
  const derivedFromBaseUnicodes = new Set(font.kognaboDerivedFromBaseUnicodes || []);

  const slantAdvance = spec.metrics.ascender * Math.tan((spec.slant * Math.PI) / 180);

  for (let i = 0; i < font.glyphs.length; i += 1) {
    const glyph = font.glyphs.get(i);
    if (glyph.unicode == null || baseUnicodes.has(glyph.unicode) || derivedFromBaseUnicodes.has(glyph.unicode)) continue;
    shearAbout(glyph.path, 0, 0, spec.slant);
    glyph.advanceWidth = Math.round(glyph.advanceWidth + slantAdvance);
  }
}

export function buildExpandedFontFromSpec(spec, familyName, styleName) {
  // Letterforms only: `buildExpandedFont` draws the symbol set itself and skips
  // any codepoint the base already mapped, so a symbol here replaces a finished
  // glyph instead of adding one (#343).
  const baseFont = buildFont(spec, { symbols: false });
  const font = buildExpandedFont({
    style: expansionStyleFromSpec(spec),
    slantDegrees: spec.slant ?? 0,
    slantAdvance: spec.metrics.ascender * Math.tan(((spec.slant ?? 0) * Math.PI) / 180),
    inputFont: baseFont,
    familyName,
    styleName,
  });

  slantExpandedGlyphs(font, baseFont, spec);
  return { baseFont, font };
}

export { expansionStyleFromSpec, slantExpandedGlyphs };
