import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import packageJson from '../package.json' with { type: 'json' };
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  collectFontArtifacts,
  collectPresentCodePoints,
  createFontFaceCss,
  createFontManifest,
  createOpenTypeFeatureManifest,
  createUnicodeCoverageManifest,
  chooseRecommendedPreload,
  deriveNamingMetadata,
  formatWoff2DependencyError,
  inspectArtifactCodePoints,
  inspectVerticalMetrics,
  createVerticalMetricsManifest,
  namingPolicy,
  parseSfntHeader,
  main,
  os2LicensingPolicy,
  parseVersionString,
  preparePackagedArtifacts,
  readFontVersion,
  readNameRecord,
  readNameTable,
  readOs2Licensing,
  requiredCoverageCodePoints,
  inferFontMetadata,
  shouldGenerateWoff2,
  webSubsetProfiles,
} from './build-package.mjs';

function createMinimalTtfWithFormat4Coverage(codePoints) {
  const sortedCodePoints = [...new Set(codePoints)].sort((left, right) => left - right);
  const segments = sortedCodePoints.map((codePoint) => ({ start: codePoint, end: codePoint }));
  segments.push({ start: 0xFFFF, end: 0xFFFF });

  const segCount = segments.length;
  const searchRange = 2 * (2 ** Math.floor(Math.log2(segCount)));
  const entrySelector = Math.floor(Math.log2(segCount));
  const rangeShift = (2 * segCount) - searchRange;
  const length = 16 + (segCount * 8);
  const cmapLength = 4 + 8 + length;
  const totalLength = 12 + 16 + cmapLength;
  const buffer = Buffer.alloc(totalLength);

  buffer.writeUInt32BE(0x00010000, 0);
  buffer.writeUInt16BE(1, 4);
  buffer.writeUInt16BE(16, 6);
  buffer.writeUInt16BE(0, 8);
  buffer.writeUInt16BE(0, 10);
  buffer.write('cmap', 12, 'ascii');
  buffer.writeUInt32BE(0, 16);
  buffer.writeUInt32BE(28, 20);
  buffer.writeUInt32BE(cmapLength, 24);

  const cmapOffset = 28;
  buffer.writeUInt16BE(0, cmapOffset);
  buffer.writeUInt16BE(1, cmapOffset + 2);
  buffer.writeUInt16BE(3, cmapOffset + 4);
  buffer.writeUInt16BE(1, cmapOffset + 6);
  buffer.writeUInt32BE(12, cmapOffset + 8);

  const subtableOffset = cmapOffset + 12;
  buffer.writeUInt16BE(4, subtableOffset);
  buffer.writeUInt16BE(length, subtableOffset + 2);
  buffer.writeUInt16BE(0, subtableOffset + 4);
  buffer.writeUInt16BE(segCount * 2, subtableOffset + 6);
  buffer.writeUInt16BE(searchRange, subtableOffset + 8);
  buffer.writeUInt16BE(entrySelector, subtableOffset + 10);
  buffer.writeUInt16BE(rangeShift, subtableOffset + 12);

  let cursor = subtableOffset + 14;
  for (const { end } of segments) {
    buffer.writeUInt16BE(end, cursor);
    cursor += 2;
  }

  buffer.writeUInt16BE(0, cursor);
  cursor += 2;

  for (const { start } of segments) {
    buffer.writeUInt16BE(start, cursor);
    cursor += 2;
  }

  for (const _segment of segments) {
    buffer.writeInt16BE(0, cursor);
    cursor += 2;
  }

  for (const _segment of segments) {
    buffer.writeUInt16BE(0, cursor);
    cursor += 2;
  }

  return buffer;
}

function createMinimalTtfWithSparseFormat4Coverage(segmentStart, glyphIndexes) {
  const segmentCount = 2;
  const searchRange = 2 * (2 ** Math.floor(Math.log2(segmentCount)));
  const entrySelector = Math.floor(Math.log2(segmentCount));
  const rangeShift = (2 * segmentCount) - searchRange;
  const glyphIdArrayLength = glyphIndexes.length * 2;
  const length = 16 + (segmentCount * 8) + glyphIdArrayLength;
  const cmapLength = 4 + 8 + length;
  const totalLength = 12 + 16 + cmapLength;
  const buffer = Buffer.alloc(totalLength);

  buffer.writeUInt32BE(0x00010000, 0);
  buffer.writeUInt16BE(1, 4);
  buffer.writeUInt16BE(16, 6);
  buffer.writeUInt16BE(0, 8);
  buffer.writeUInt16BE(0, 10);
  buffer.write('cmap', 12, 'ascii');
  buffer.writeUInt32BE(0, 16);
  buffer.writeUInt32BE(28, 20);
  buffer.writeUInt32BE(cmapLength, 24);

  const cmapOffset = 28;
  buffer.writeUInt16BE(0, cmapOffset);
  buffer.writeUInt16BE(1, cmapOffset + 2);
  buffer.writeUInt16BE(3, cmapOffset + 4);
  buffer.writeUInt16BE(1, cmapOffset + 6);
  buffer.writeUInt32BE(12, cmapOffset + 8);

  const subtableOffset = cmapOffset + 12;
  buffer.writeUInt16BE(4, subtableOffset);
  buffer.writeUInt16BE(length, subtableOffset + 2);
  buffer.writeUInt16BE(0, subtableOffset + 4);
  buffer.writeUInt16BE(segmentCount * 2, subtableOffset + 6);
  buffer.writeUInt16BE(searchRange, subtableOffset + 8);
  buffer.writeUInt16BE(entrySelector, subtableOffset + 10);
  buffer.writeUInt16BE(rangeShift, subtableOffset + 12);

  let cursor = subtableOffset + 14;
  buffer.writeUInt16BE(segmentStart + glyphIndexes.length - 1, cursor);
  cursor += 2;
  buffer.writeUInt16BE(0xFFFF, cursor);
  cursor += 2;

  buffer.writeUInt16BE(0, cursor);
  cursor += 2;

  buffer.writeUInt16BE(segmentStart, cursor);
  cursor += 2;
  buffer.writeUInt16BE(0xFFFF, cursor);
  cursor += 2;

  buffer.writeInt16BE(0, cursor);
  cursor += 2;
  buffer.writeInt16BE(1, cursor);
  cursor += 2;

  const glyphArrayOffset = 4;
  buffer.writeUInt16BE(glyphArrayOffset, cursor);
  cursor += 2;
  buffer.writeUInt16BE(0, cursor);
  cursor += 2;

  for (const glyphIndex of glyphIndexes) {
    buffer.writeUInt16BE(glyphIndex, cursor);
    cursor += 2;
  }

  return buffer;
}

function createMinimalTtfWithOs2Table(fsType) {
  const os2TableSize = 78;
  const totalLength = 12 + 16 + os2TableSize;
  const buffer = Buffer.alloc(totalLength);

  buffer.writeUInt32BE(0x00010000, 0);
  buffer.writeUInt16BE(1, 4);
  buffer.writeUInt16BE(16, 6);
  buffer.writeUInt16BE(0, 8);
  buffer.writeUInt16BE(0, 10);

  buffer.write('OS/2', 12, 'ascii');
  buffer.writeUInt32BE(0, 16);
  buffer.writeUInt32BE(28, 20);
  buffer.writeUInt32BE(os2TableSize, 24);

  const os2Offset = 28;
  buffer.writeUInt16BE(4, os2Offset);
  buffer.writeUInt16BE(fsType, os2Offset + 8);

  return buffer;
}

test('collectFontArtifacts finds supported font files in known roots', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  mkdirSync(join(root, 'fonts'), { recursive: true });
  mkdirSync(join(root, 'src/fonts'), { recursive: true });
  writeFileSync(join(root, 'fonts', 'Kognabo-Regular.woff2'), 'font');
  writeFileSync(join(root, 'src/fonts', 'Kognabo-Regular.ttf'), 'font');
  writeFileSync(join(root, 'fonts', 'notes.txt'), 'ignore');

  const artifacts = collectFontArtifacts(root);

  assert.equal(artifacts.length, 2);
  assert.deepEqual(
    artifacts.map(({ fileName }) => fileName),
    ['Kognabo-Regular.ttf', 'Kognabo-Regular.woff2']
  );
  assert.deepEqual(
    artifacts.map(({ sizeBytes }) => sizeBytes),
    [4, 4]
  );
});

test('shouldGenerateWoff2 only targets sfnt artifacts missing a matching webfont', () => {
  assert.equal(
    shouldGenerateWoff2(
      { fileName: 'Kognabo-Regular.ttf' },
      [{ fileName: 'Kognabo-Regular.ttf' }]
    ),
    true
  );
  assert.equal(
    shouldGenerateWoff2(
      { fileName: 'Kognabo-Regular.ttf' },
      [{ fileName: 'Kognabo-Regular.ttf' }, { fileName: 'Kognabo-Regular.woff2' }]
    ),
    false
  );
  assert.equal(
    shouldGenerateWoff2(
      { fileName: 'Kognabo-Regular.woff2' },
      [{ fileName: 'Kognabo-Regular.woff2' }]
    ),
    false
  );
});

test('formatWoff2DependencyError recognizes missing brotli support', () => {
  const message = formatWoff2DependencyError({
    message: 'Command failed',
    stderr: Buffer.from('ImportError: No module named brotli\n'),
  });

  assert.match(message, /Missing Python Brotli support/);
  assert.match(message, /requirements-build\.txt/);
});

test('formatWoff2DependencyError ignores unrelated failures', () => {
  assert.equal(formatWoff2DependencyError({ message: 'different failure' }), null);
});

test('preparePackagedArtifacts copies source fonts and generates missing woff2 artifacts', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  const outputDirectory = join(root, 'dist/fonts');
  mkdirSync(join(root, 'src/fonts'), { recursive: true });
  mkdirSync(outputDirectory, { recursive: true });

  const sourcePath = join(root, 'src/fonts', 'Kognabo-Latin-Regular.ttf');
  writeFileSync(sourcePath, createMinimalTtfWithFormat4Coverage([0x0041, 0x0042]));

  const artifacts = collectFontArtifacts(root);
  const conversions = [];
  const subsetConversions = [];

  const packagedArtifacts = preparePackagedArtifacts({
    artifacts,
    rootDirectory: root,
    outputDirectory,
    generateWoff2(source, output) {
      conversions.push({ source, output });
      writeFileSync(output, 'generated-woff2');
    },
    generateSubset(source, output, unicodeRange) {
      subsetConversions.push({ source, output, unicodeRange });
      writeFileSync(output, 'generated-subset-woff2');
    },
    stampLicensing() {},
    stampNaming() {},
  });

  assert.deepEqual(
    packagedArtifacts.map(({ fileName }) => fileName),
    [
      'Kognabo-Latin-Regular-latin.woff2',
      'Kognabo-Latin-Regular.ttf',
      'Kognabo-Latin-Regular.woff2',
    ]
  );
  assert.equal(conversions.length, 1);
  assert.equal(conversions[0].source, join(outputDirectory, 'Kognabo-Latin-Regular.ttf'));
  assert.equal(conversions[0].output, join(outputDirectory, 'Kognabo-Latin-Regular.woff2'));

  assert.equal(subsetConversions.length, webSubsetProfiles.length);
  for (const { key, unicodeRange } of webSubsetProfiles) {
    const match = subsetConversions.find((entry) => entry.output === join(outputDirectory, `Kognabo-Latin-Regular-${key}.woff2`));
    assert.ok(match, `expected subset conversion for ${key}`);
    assert.equal(match.source, join(outputDirectory, 'Kognabo-Latin-Regular.ttf'));
    assert.equal(match.unicodeRange, unicodeRange);
  }
});

test('main includes generated woff2 artifacts in package outputs', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  mkdirSync(join(root, 'src/fonts'), { recursive: true });
  const sourcePath = join(root, 'src/fonts', 'Kognabo-Latin-Regular.ttf');
  writeFileSync(sourcePath, createMinimalTtfWithFormat4Coverage([0x0041, 0x0042, 0x00E9]));

  main({
    rootDirectory: root,
    packageMetadata: {
      name: '@kognabo/font',
      version: '1.0.0',
      description: 'Custom type family for the Kognabo platform, games, and UI.',
    },
    generateWoff2(source, output) {
      writeFileSync(output, 'generated-woff2');
    },
    generateSubset(source, output) {
      writeFileSync(output, 'generated-subset-woff2');
    },
    stampVersion() {},
    stampLicensing() {},
    stampNaming() {},
  });

  const manifest = JSON.parse(readFileSync(join(root, 'dist', 'font-manifest.json'), 'utf8'));
  assert.deepEqual(
    manifest.artifacts.map(({ fileName }) => fileName),
    [
      'Kognabo-Latin-Regular-latin.woff2',
      'Kognabo-Latin-Regular.ttf',
      'Kognabo-Latin-Regular.woff2',
    ]
  );
  assert.equal(manifest.preload?.fileName, 'Kognabo-Latin-Regular-latin.woff2');
});

test('createFontFaceCss emits placeholder comment when no artifacts exist', () => {
  assert.match(createFontFaceCss([]), /Font artifacts will be added here/);
});

test('inferFontMetadata derives style, weight, and unicode range from file names', () => {
  assert.deepEqual(inferFontMetadata('Kognabo-Latin-BoldItalic.woff2'), {
    fontStyle: 'italic',
    fontWeight: 700,
    subset: 'latin',
    unicodeRange: 'U+0000-00FF',
  });
});

test('inferFontMetadata prefers the longest matching subset token', () => {
  assert.deepEqual(inferFontMetadata('Kognabo-Regular-latin-ext.woff2'), {
    fontStyle: 'normal',
    fontWeight: 400,
    subset: 'latin-ext',
    unicodeRange: 'U+0100-024F',
  });
});

test('chooseRecommendedPreload prefers regular latin woff2 assets', () => {
  const preload = chooseRecommendedPreload([
    { fileName: 'Kognabo-Bold.woff2', format: 'woff2', fontStyle: 'normal', fontWeight: 700, subset: null },
    { fileName: 'Kognabo-Latin-Regular.woff2', format: 'woff2', fontStyle: 'normal', fontWeight: 400, subset: 'latin' },
    { fileName: 'Kognabo-Regular.ttf', format: 'ttf', fontStyle: 'normal', fontWeight: 400, subset: null },
  ]);

  assert.equal(preload?.fileName, 'Kognabo-Latin-Regular.woff2');
});

test('createFontFaceCss includes inferred metadata and preload guidance', () => {
  const css = createFontFaceCss([
    {
      fileName: 'Kognabo-Latin-Regular.woff2',
      format: 'woff2',
      fontStyle: 'normal',
      fontWeight: 400,
      unicodeRange: 'U+0000-00FF',
      subset: 'latin',
    },
  ]);

  assert.match(css, /font-weight: 400;/);
  assert.match(css, /unicode-range: U\+0000-00FF;/);
  assert.match(css, /Preload recommendation:/);
});

test('createFontManifest describes packaged artifacts', () => {
  const manifest = createFontManifest(
    [
      {
        fileName: 'Kognabo-Regular.woff2',
        relativePath: 'Kognabo-Regular.woff2',
        format: 'woff2',
        sizeBytes: 4096,
        fontStyle: 'normal',
        fontWeight: 400,
        unicodeRange: null,
        subset: null,
      },
    ],
    {
      name: '@kognabo/font',
      version: '1.0.0',
      description: 'Custom type family for the Kognabo platform, games, and UI.',
    }
  );

  assert.equal(manifest.artifactCount, 1);
  assert.equal(manifest.totalSizeBytes, 4096);
  assert.equal(manifest.artifacts[0].sizeBytes, 4096);
  assert.equal(manifest.artifacts[0].packagePath, 'dist/fonts/Kognabo-Regular.woff2');
  assert.equal(manifest.preload?.fileName, 'Kognabo-Regular.woff2');
  assert.equal(manifest.artifacts[0].fontStyle, 'normal');
  assert.equal(manifest.artifacts[0].fontWeight, 400);
  assert.equal(manifest.missingGlyph.glyphName, '.notdef');
  assert.equal(manifest.missingGlyph.status, 'pending-font-binaries');
  assert.deepEqual(manifest.missingGlyph.sampleCodePoints, ['U+0378', 'U+0379', 'U+E000']);
});

test('package exports expose the generated feature and coverage manifests', () => {
  assert.equal(packageJson.exports['./open-type-features.json'], './dist/open-type-features.json');
  assert.equal(packageJson.exports['./unicode-coverage.json'], './dist/unicode-coverage.json');
  assert.equal(packageJson.exports['./vertical-metrics.json'], './dist/vertical-metrics.json');
});

test('createOpenTypeFeatureManifest describes implemented and helper-only feature scaffolding', () => {
  const manifest = createOpenTypeFeatureManifest({
    name: '@kognabo/font',
    version: '1.0.0',
  });

  assert.equal(manifest.packageName, '@kognabo/font');
  assert.equal(manifest.packageVersion, '1.0.0');
  assert.equal(manifest.features.length, 10);
  assert.deepEqual(
    manifest.features.find(({ cssClass }) => cssClass === 'kognabo-feature-kerning'),
    {
      tag: 'kern',
      friendlyName: 'Kerning',
      cssClass: 'kognabo-feature-kerning',
      cssDeclaration: 'font-kerning: normal;',
      cssFallback: 'font-feature-settings: "kern" 1;',
      status: 'implemented',
      defaultState: 'default-on',
      purpose: 'Tighten common Latin pairs (AV, To, LT, ry, quotes, punctuation) in headings, body text, and UI labels.',
      affectedGlyphs: ['AV', 'AW', 'AY', 'AT', 'To', 'Tr', 'LT', 'LV', 'Fa', 'Pa', 'ry', 're'],
      advertised: true,
      notes: 'Implemented in font binary.',
    }
  );
  assert.deepEqual(
    manifest.features.find(({ cssClass }) => cssClass === 'kognabo-feature-slashed-zero'),
    {
      tag: 'zero',
      friendlyName: 'Slashed zero',
      cssClass: 'kognabo-feature-slashed-zero',
      cssDeclaration: 'font-variant-numeric: slashed-zero;',
      cssFallback: 'font-feature-settings: "zero" 1;',
      status: 'implemented',
      defaultState: 'optional',
      purpose: 'Separate zero from uppercase O in codes, coordinates, and OCR-sensitive text.',
      affectedGlyphs: ['0'],
      advertised: true,
      notes: 'Implemented in font binary.',
    }
  );
  assert.deepEqual(
    manifest.features.find(({ cssClass }) => cssClass === 'kognabo-feature-fractions'),
    {
      tag: 'frac',
      friendlyName: 'Diagonal fractions',
      cssClass: 'kognabo-feature-fractions',
      cssDeclaration: 'font-variant-numeric: diagonal-fractions;',
      cssFallback: 'font-feature-settings: "frac" 1;',
      status: 'implemented',
      defaultState: 'optional',
      purpose: 'Render common fractions more cleanly in crafting, loot, and stat text.',
      affectedGlyphs: ['1/2', '1/3', '2/3', '1/4', '3/4', '1/5', '2/5', '3/5', '4/5', '1/6', '5/6', '1/8', '3/8', '5/8', '7/8'],
      advertised: true,
      notes: 'Implemented in font binary.',
    }
  );
  assert.deepEqual(
    manifest.features.find(({ cssClass }) => cssClass === 'kognabo-feature-lining'),
    {
      tag: 'lnum',
      friendlyName: 'Lining figures',
      cssClass: 'kognabo-feature-lining',
      cssDeclaration: 'font-variant-numeric: lining-nums;',
      cssFallback: 'font-feature-settings: "lnum" 1;',
      status: 'implemented',
      defaultState: 'optional',
      purpose: 'Compare uppercase-aligned numerals in headings, stats, and technical UI.',
      affectedGlyphs: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
      advertised: true,
      notes: 'Implemented in font binary.',
    }
  );
  assert.deepEqual(
    manifest.features.find(({ cssClass }) => cssClass === 'kognabo-feature-tabular'),
    {
      tag: 'tnum',
      friendlyName: 'Tabular figures',
      cssClass: 'kognabo-feature-tabular',
      cssDeclaration: 'font-variant-numeric: tabular-nums;',
      cssFallback: 'font-feature-settings: "tnum" 1;',
      status: 'implemented',
      defaultState: 'optional',
      purpose: 'Keep changing UI numbers aligned without layout shift.',
      affectedGlyphs: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
      advertised: true,
      notes: 'Implemented in font binary.',
    }
  );
  assert.deepEqual(
    manifest.features.find(({ cssClass }) => cssClass === 'kognabo-feature-proportional'),
    {
      tag: 'pnum',
      friendlyName: 'Proportional figures',
      cssClass: 'kognabo-feature-proportional',
      cssDeclaration: 'font-variant-numeric: proportional-nums;',
      cssFallback: 'font-feature-settings: "pnum" 1;',
      status: 'implemented',
      defaultState: 'optional',
      purpose: 'Use proportionally spaced numerals in prose and mixed-case UI.',
      affectedGlyphs: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
      advertised: true,
      notes: 'Implemented in font binary.',
    }
  );
  assert.deepEqual(
    manifest.features.find(({ cssClass }) => cssClass === 'kognabo-feature-common-ligatures'),
    {
      tag: 'liga',
      friendlyName: 'Common ligatures',
      cssClass: 'kognabo-feature-common-ligatures',
      cssDeclaration: 'font-variant-ligatures: common-ligatures;',
      cssFallback: 'font-feature-settings: "liga" 1;',
      status: 'implemented',
      defaultState: 'default-on',
      helperMode: 'enable',
      comparisonGroup: 'common-ligatures',
      purpose: 'Standard f-ligatures (fi, fl, ff, ffi, ffl) for improved readability.',
      affectedGlyphs: ['ff', 'fi', 'fl', 'ffi', 'ffl'],
      advertised: true,
      notes: 'Implemented in font binary. comparisonGroup links enable/disable showcase helpers for the same OpenType tag.',
    }
  );
  assert.deepEqual(
    manifest.features.find(({ cssClass }) => cssClass === 'kognabo-feature-no-ligatures'),
    {
      tag: 'liga',
      friendlyName: 'Disable common ligatures',
      cssClass: 'kognabo-feature-no-ligatures',
      cssDeclaration: 'font-variant-ligatures: none;',
      cssFallback: 'font-feature-settings: "liga" 0;',
      status: 'implemented',
      defaultState: 'optional',
      helperMode: 'disable',
      comparisonGroup: 'common-ligatures',
      purpose: 'Force ligatures off for OCR and before/after comparison.',
      affectedGlyphs: ['ff', 'fi', 'fl', 'ffi', 'ffl'],
      advertised: true,
      notes: 'Implemented in font binary. comparisonGroup links enable/disable showcase helpers for the same OpenType tag.',
    }
  );
});

test('createUnicodeCoverageManifest summarizes subset-tagged artifacts', () => {
  const manifest = createUnicodeCoverageManifest(
    [
      {
        fileName: 'Kognabo-Latin-Regular.woff2',
        relativePath: 'Kognabo-Latin-Regular.woff2',
        format: 'woff2',
        sizeBytes: 4096,
        fontStyle: 'normal',
        fontWeight: 400,
        unicodeRange: 'U+0000-00FF',
        subset: 'latin',
      },
      {
        fileName: 'Kognabo-Bold.woff2',
        relativePath: 'Kognabo-Bold.woff2',
        format: 'woff2',
        sizeBytes: 4096,
        fontStyle: 'normal',
        fontWeight: 700,
        unicodeRange: null,
        subset: null,
      },
    ],
    {
      name: '@kognabo/font',
      version: '1.0.0',
    }
  );

  assert.equal(manifest.coverageStatus, 'filename-derived');
  assert.deepEqual(collectPresentCodePoints([
    {
      fileName: 'Kognabo-Latin-Regular.woff2',
      relativePath: 'Kognabo-Latin-Regular.woff2',
      format: 'woff2',
      sizeBytes: 4096,
      fontStyle: 'normal',
      fontWeight: 400,
      unicodeRange: 'U+0000-00FF',
      subset: 'latin',
    },
  ]), Array.from({ length: 256 }, (_, index) => index));
  assert.equal(manifest.presentCodePoints[0], 'U+0000');
  assert.equal(manifest.presentCodePoints.at(-1), 'U+00FF');
  assert.ok(manifest.missingRequiredCodePoints.includes('U+2013'));
  assert.equal(manifest.requiredCoverage.totalCodePointCount, requiredCoverageCodePoints.length);
  assert.deepEqual(manifest.subsets, [
    {
      subset: 'latin',
      unicodeRange: 'U+0000-00FF',
      artifactFiles: ['Kognabo-Latin-Regular.woff2'],
    },
  ]);
});

test('createUnicodeCoverageManifest reports all required code points as missing without artifacts', () => {
  const manifest = createUnicodeCoverageManifest([], {
    name: '@kognabo/font',
    version: '1.0.0',
  });

  assert.equal(manifest.coverageStatus, 'pending-font-binaries');
  assert.deepEqual(manifest.presentCodePoints, []);
  assert.equal(manifest.missingRequiredCodePoints.length, requiredCoverageCodePoints.length);
  assert.equal(manifest.missingRequiredCodePoints[0], 'U+0000');
});

test('inspectArtifactCodePoints reads cmap coverage from sfnt binaries', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  const fontPath = join(root, 'Kognabo-Regular.ttf');
  writeFileSync(fontPath, createMinimalTtfWithFormat4Coverage([0x0041, 0x0042, 0x2013]));

  assert.deepEqual(inspectArtifactCodePoints({ path: fontPath, format: 'ttf' }), [0x0041, 0x0042, 0x2013]);
});

test('inspectArtifactCodePoints ignores unmapped code points inside format 4 segments', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  const fontPath = join(root, 'Kognabo-Regular.ttf');
  writeFileSync(fontPath, createMinimalTtfWithSparseFormat4Coverage(0x0041, [7, 0, 9]));

  assert.deepEqual(inspectArtifactCodePoints({ path: fontPath, format: 'ttf' }), [0x0041, 0x0043]);
});

test('createUnicodeCoverageManifest prefers glyph inspection when sfnt binaries are available', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  const fontPath = join(root, 'Kognabo-Regular.ttf');
  writeFileSync(fontPath, createMinimalTtfWithFormat4Coverage([0x0041, 0x0042, 0x2013]));

  const manifest = createUnicodeCoverageManifest(
    [{
      path: fontPath,
      fileName: 'Kognabo-Regular.ttf',
      relativePath: 'Kognabo-Regular.ttf',
      format: 'ttf',
      sizeBytes: readFileSync(fontPath).length,
      fontStyle: 'normal',
      fontWeight: 400,
      unicodeRange: null,
      subset: null,
    }],
    {
      name: '@kognabo/font',
      version: '1.0.0',
    }
  );

  assert.equal(manifest.coverageStatus, 'glyph-inspected');
  assert.deepEqual(manifest.presentCodePoints, ['U+0041', 'U+0042', 'U+2013']);
  assert.equal(manifest.inspectionSummary.glyphInspectedArtifactCount, 1);
  assert.equal(manifest.inspectionSummary.filenameDerivedArtifactCount, 0);
  assert.ok(!manifest.missingRequiredCodePoints.includes('U+2013'));
});

function createMinimalTtfWithNameTable(versionString) {
  const encoded = Buffer.from(versionString, 'utf16le');
  const swapped = Buffer.alloc(encoded.length);
  for (let i = 0; i < encoded.length; i += 2) {
    swapped[i] = encoded[i + 1];
    swapped[i + 1] = encoded[i];
  }

  const nameRecordSize = 12;
  const nameTableHeader = 6;
  const nameTableSize = nameTableHeader + nameRecordSize + swapped.length;
  const totalLength = 12 + 16 + nameTableSize;
  const buffer = Buffer.alloc(totalLength);

  buffer.writeUInt32BE(0x00010000, 0);
  buffer.writeUInt16BE(1, 4);
  buffer.writeUInt16BE(16, 6);
  buffer.writeUInt16BE(0, 8);
  buffer.writeUInt16BE(0, 10);

  buffer.write('name', 12, 'ascii');
  buffer.writeUInt32BE(0, 16);
  buffer.writeUInt32BE(28, 20);
  buffer.writeUInt32BE(nameTableSize, 24);

  const nameOffset = 28;
  buffer.writeUInt16BE(0, nameOffset);
  buffer.writeUInt16BE(1, nameOffset + 2);
  buffer.writeUInt16BE(nameTableHeader + nameRecordSize, nameOffset + 4);

  const recordStart = nameOffset + nameTableHeader;
  buffer.writeUInt16BE(3, recordStart);
  buffer.writeUInt16BE(1, recordStart + 2);
  buffer.writeUInt16BE(0x0409, recordStart + 4);
  buffer.writeUInt16BE(5, recordStart + 6);
  buffer.writeUInt16BE(swapped.length, recordStart + 8);
  buffer.writeUInt16BE(0, recordStart + 10);

  swapped.copy(buffer, nameOffset + nameTableHeader + nameRecordSize);

  return buffer;
}

function createMinimalTtfWithNameRecords(records) {
  const encodedRecords = records.map(({ nameId, value }) => {
    const encoded = Buffer.from(value, 'utf16le');
    const swapped = Buffer.alloc(encoded.length);
    for (let i = 0; i < encoded.length; i += 2) {
      swapped[i] = encoded[i + 1];
      swapped[i + 1] = encoded[i];
    }
    return { nameId, swapped };
  });

  const nameRecordSize = 12;
  const nameTableHeader = 6;
  const stringStorageSize = encodedRecords.reduce((total, { swapped }) => total + swapped.length, 0);
  const nameTableSize = nameTableHeader + (encodedRecords.length * nameRecordSize) + stringStorageSize;
  const totalLength = 12 + 16 + nameTableSize;
  const buffer = Buffer.alloc(totalLength);

  buffer.writeUInt32BE(0x00010000, 0);
  buffer.writeUInt16BE(1, 4);
  buffer.writeUInt16BE(16, 6);
  buffer.writeUInt16BE(0, 8);
  buffer.writeUInt16BE(0, 10);

  buffer.write('name', 12, 'ascii');
  buffer.writeUInt32BE(0, 16);
  buffer.writeUInt32BE(28, 20);
  buffer.writeUInt32BE(nameTableSize, 24);

  const nameOffset = 28;
  const stringStorageOffset = nameTableHeader + (encodedRecords.length * nameRecordSize);
  buffer.writeUInt16BE(0, nameOffset);
  buffer.writeUInt16BE(encodedRecords.length, nameOffset + 2);
  buffer.writeUInt16BE(stringStorageOffset, nameOffset + 4);

  let stringCursor = 0;
  encodedRecords.forEach(({ nameId, swapped }, index) => {
    const recordStart = nameOffset + nameTableHeader + (index * nameRecordSize);
    buffer.writeUInt16BE(3, recordStart);
    buffer.writeUInt16BE(1, recordStart + 2);
    buffer.writeUInt16BE(0x0409, recordStart + 4);
    buffer.writeUInt16BE(nameId, recordStart + 6);
    buffer.writeUInt16BE(swapped.length, recordStart + 8);
    buffer.writeUInt16BE(stringCursor, recordStart + 10);

    swapped.copy(buffer, nameOffset + stringStorageOffset + stringCursor);
    stringCursor += swapped.length;
  });

  return buffer;
}

test('readNameTable extracts multiple name records from a minimal TTF', () => {
  const buffer = createMinimalTtfWithNameRecords([
    { nameId: 1, value: 'Kognabo' },
    { nameId: 2, value: 'Regular' },
    { nameId: 5, value: 'Version 1.002' },
  ]);

  const records = readNameTable(buffer);

  assert.equal(records.length, 3);
  assert.deepEqual(
    records.map(({ nameId, value }) => ({ nameId, value })),
    [
      { nameId: 1, value: 'Kognabo' },
      { nameId: 2, value: 'Regular' },
      { nameId: 5, value: 'Version 1.002' },
    ]
  );
  assert.equal(records[0].platformId, 3);
  assert.equal(records[0].encodingId, 1);
  assert.equal(records[0].languageId, 0x0409);
});

test('readNameTable returns null for non-font data', () => {
  assert.equal(readNameTable(Buffer.from('not a font')), null);
});

test('readNameRecord returns the matching record value for a specific nameId', () => {
  const buffer = createMinimalTtfWithNameRecords([
    { nameId: 1, value: 'Kognabo' },
    { nameId: 2, value: 'Regular' },
  ]);

  assert.equal(readNameRecord(buffer, 2), 'Regular');
});

test('readNameRecord returns null for a missing nameId', () => {
  const buffer = createMinimalTtfWithNameRecords([
    { nameId: 1, value: 'Kognabo' },
  ]);

  assert.equal(readNameRecord(buffer, 6), null);
});

test('deriveNamingMetadata produces correct records for Kognabo-Regular.ttf', () => {
  const naming = deriveNamingMetadata('Kognabo-Regular.ttf', { name: '@kognabo/font', version: '1.2.3' }, namingPolicy);

  assert.deepEqual(naming, {
    0: namingPolicy.copyright,
    1: 'Kognabo',
    2: 'Regular',
    3: 'Kognabo-Regular;1.2.3',
    4: 'Kognabo Regular',
    6: 'Kognabo-Regular',
    8: namingPolicy.manufacturer,
    9: namingPolicy.designer,
    11: namingPolicy.vendorUrl,
    12: namingPolicy.designerUrl,
    13: namingPolicy.licenseDescription,
    14: namingPolicy.licenseUrl,
  });
});

test('deriveNamingMetadata produces correct records for Kognabo-BoldItalic.ttf', () => {
  const naming = deriveNamingMetadata('Kognabo-BoldItalic.ttf', { name: '@kognabo/font', version: '1.2.3' }, namingPolicy);

  assert.equal(naming[2], 'Bold Italic');
  assert.equal(naming[3], 'Kognabo-Bold Italic;1.2.3');
  assert.equal(naming[4], 'Kognabo Bold Italic');
  assert.equal(naming[6], 'Kognabo-BoldItalic');
});

test('readFontVersion extracts nameID 5 from a minimal TTF', () => {
  const buffer = createMinimalTtfWithNameTable('Version 1.002');
  assert.equal(readFontVersion(buffer), 'Version 1.002');
});

test('readFontVersion returns null for non-font data', () => {
  assert.equal(readFontVersion(Buffer.from('not a font')), null);
});

test('readFontVersion returns null for empty buffer', () => {
  assert.equal(readFontVersion(Buffer.alloc(0)), null);
});

test('parseVersionString extracts semver from font version strings', () => {
  assert.equal(parseVersionString('Version 1.002'), '1.2');
  assert.equal(parseVersionString('Version 0.1.0'), '0.1.0');
  assert.equal(parseVersionString('Version 2.000'), '2.0');
  assert.equal(parseVersionString(null), null);
  assert.equal(parseVersionString('no version here'), null);
});

test('preparePackagedArtifacts stamps version into sfnt files when version is provided', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  const outputDirectory = join(root, 'dist/fonts');
  mkdirSync(join(root, 'src/fonts'), { recursive: true });
  mkdirSync(outputDirectory, { recursive: true });

  const sourcePath = join(root, 'src/fonts', 'Kognabo-Regular.ttf');
  writeFileSync(sourcePath, createMinimalTtfWithFormat4Coverage([0x0041]));

  const artifacts = collectFontArtifacts(root);
  const stampCalls = [];

  preparePackagedArtifacts({
    artifacts,
    outputDirectory,
    version: '1.2.3',
    stampVersion(path, version) { stampCalls.push({ path, version }); },
    stampNaming() {},
    generateWoff2(source, output) { writeFileSync(output, 'generated-woff2'); },
    generateSubset(source, output) { writeFileSync(output, 'generated-subset-woff2'); },
    stampLicensing() {},
  });

  assert.equal(stampCalls.length, 1);
  assert.equal(stampCalls[0].version, '1.2.3');
  assert.match(stampCalls[0].path, /Kognabo-Regular\.ttf$/);
});

test('preparePackagedArtifacts calls stampNaming for sfnt files', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  const outputDirectory = join(root, 'dist/fonts');
  mkdirSync(join(root, 'src/fonts'), { recursive: true });
  mkdirSync(outputDirectory, { recursive: true });

  const sourcePath = join(root, 'src/fonts', 'Kognabo-Bold.ttf');
  writeFileSync(sourcePath, createMinimalTtfWithFormat4Coverage([0x0041]));

  const artifacts = collectFontArtifacts(root);
  const namingCalls = [];

  preparePackagedArtifacts({
    artifacts,
    outputDirectory,
    version: '1.2.3',
    packageMetadata: { name: '@kognabo/font', version: '1.2.3' },
    stampVersion() {},
    stampNaming(path, nameRecords) { namingCalls.push({ path, nameRecords }); },
    generateWoff2(source, output) { writeFileSync(output, 'generated-woff2'); },
    generateSubset(source, output) { writeFileSync(output, 'generated-subset-woff2'); },
    stampLicensing() {},
  });

  assert.equal(namingCalls.length, 1);
  assert.match(namingCalls[0].path, /Kognabo-Bold\.ttf$/);
  assert.deepEqual(
    namingCalls[0].nameRecords,
    deriveNamingMetadata('Kognabo-Bold.ttf', { name: '@kognabo/font', version: '1.2.3' }, namingPolicy)
  );
});

test('preparePackagedArtifacts skips stamping when version is null', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  const outputDirectory = join(root, 'dist/fonts');
  mkdirSync(join(root, 'src/fonts'), { recursive: true });
  mkdirSync(outputDirectory, { recursive: true });

  const sourcePath = join(root, 'src/fonts', 'Kognabo-Regular.ttf');
  writeFileSync(sourcePath, createMinimalTtfWithFormat4Coverage([0x0041]));

  const artifacts = collectFontArtifacts(root);
  const stampCalls = [];

  preparePackagedArtifacts({
    artifacts,
    outputDirectory,
    version: null,
    stampVersion(path, version) { stampCalls.push({ path, version }); },
    generateWoff2(source, output) { writeFileSync(output, 'generated-woff2'); },
    generateSubset(source, output) { writeFileSync(output, 'generated-subset-woff2'); },
    stampLicensing() {},
    stampNaming() {},
  });

  assert.equal(stampCalls.length, 0);
});

function createMinimalTtfWithMetrics({ unitsPerEm = 1000, sTypoAscender = 800, sTypoDescender = -200, sTypoLineGap = 0, usWinAscent = 1000, usWinDescent = 200, hheaAscender = 800, hheaDescender = -200, hheaLineGap = 0, sxHeight = 500, sCapHeight = 700, os2Version = 4 } = {}) {
  const tableCount = 3;
  const headerSize = 12 + (tableCount * 16);
  const headSize = 54;
  const os2Size = 96;
  const hheaSize = 36;
  const totalSize = headerSize + headSize + os2Size + hheaSize;
  const buffer = Buffer.alloc(totalSize);

  buffer.writeUInt32BE(0x00010000, 0);
  buffer.writeUInt16BE(tableCount, 4);
  buffer.writeUInt16BE(32, 6);
  buffer.writeUInt16BE(1, 8);
  buffer.writeUInt16BE(16, 10);

  let tableOffset = headerSize;

  buffer.write('head', 12, 'ascii');
  buffer.writeUInt32BE(0, 16);
  buffer.writeUInt32BE(tableOffset, 20);
  buffer.writeUInt32BE(headSize, 24);
  const headOff = tableOffset;
  buffer.writeUInt16BE(unitsPerEm, headOff + 18);
  tableOffset += headSize;

  buffer.write('OS/2', 28, 'ascii');
  buffer.writeUInt32BE(0, 32);
  buffer.writeUInt32BE(tableOffset, 36);
  buffer.writeUInt32BE(os2Size, 40);
  const os2Off = tableOffset;
  buffer.writeUInt16BE(os2Version, os2Off);
  buffer.writeInt16BE(sTypoAscender, os2Off + 68);
  buffer.writeInt16BE(sTypoDescender, os2Off + 70);
  buffer.writeInt16BE(sTypoLineGap, os2Off + 72);
  buffer.writeUInt16BE(usWinAscent, os2Off + 74);
  buffer.writeUInt16BE(usWinDescent, os2Off + 76);
  buffer.writeInt16BE(sxHeight, os2Off + 86);
  buffer.writeInt16BE(sCapHeight, os2Off + 88);
  tableOffset += os2Size;

  buffer.write('hhea', 44, 'ascii');
  buffer.writeUInt32BE(0, 48);
  buffer.writeUInt32BE(tableOffset, 52);
  buffer.writeUInt32BE(hheaSize, 56);
  const hheaOff = tableOffset;
  buffer.writeInt16BE(hheaAscender, hheaOff + 4);
  buffer.writeInt16BE(hheaDescender, hheaOff + 6);
  buffer.writeInt16BE(hheaLineGap, hheaOff + 8);

  return buffer;
}

test('parseSfntHeader returns null for buffers too small to be fonts', () => {
  assert.equal(parseSfntHeader(Buffer.from('tiny')), null);
});

test('parseSfntHeader parses table directory from a valid sfnt binary', () => {
  const buffer = createMinimalTtfWithMetrics();
  const header = parseSfntHeader(buffer);

  assert.ok(header);
  assert.ok(header.tables.has('head'));
  assert.ok(header.tables.has('OS/2'));
  assert.ok(header.tables.has('hhea'));
  assert.equal(header.tables.size, 3);
});

test('inspectVerticalMetrics returns null for non-sfnt artifacts', () => {
  assert.equal(inspectVerticalMetrics({ path: '/nonexistent', format: 'woff2' }), null);
});

test('inspectVerticalMetrics reads OS/2, hhea, and head metrics from sfnt binaries', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-metrics-'));
  const fontPath = join(root, 'Kognabo-Regular.ttf');
  writeFileSync(fontPath, createMinimalTtfWithMetrics({
    unitsPerEm: 1000,
    sTypoAscender: 800,
    sTypoDescender: -200,
    sTypoLineGap: 0,
    usWinAscent: 1000,
    usWinDescent: 200,
    hheaAscender: 800,
    hheaDescender: -200,
    hheaLineGap: 0,
    sxHeight: 500,
    sCapHeight: 700,
  }));

  const metrics = inspectVerticalMetrics({ path: fontPath, format: 'ttf' });

  assert.deepEqual(metrics, {
    os2Version: 4,
    unitsPerEm: 1000,
    sTypoAscender: 800,
    sTypoDescender: -200,
    sTypoLineGap: 0,
    usWinAscent: 1000,
    usWinDescent: 200,
    hheaAscender: 800,
    hheaDescender: -200,
    hheaLineGap: 0,
    sxHeight: 500,
    sCapHeight: 700,
  });
});

test('inspectVerticalMetrics omits sxHeight and sCapHeight for OS/2 version < 2', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-metrics-'));
  const fontPath = join(root, 'Kognabo-Regular.ttf');
  writeFileSync(fontPath, createMinimalTtfWithMetrics({ os2Version: 1 }));

  const metrics = inspectVerticalMetrics({ path: fontPath, format: 'ttf' });

  assert.equal(metrics.os2Version, 1);
  assert.ok(!('sxHeight' in metrics));
  assert.ok(!('sCapHeight' in metrics));
});

test('createVerticalMetricsManifest reports pending status without sfnt binaries', () => {
  const manifest = createVerticalMetricsManifest([], {
    name: '@kognabo/font',
    version: '1.0.0',
  });

  assert.equal(manifest.status, 'pending-font-binaries');
  assert.deepEqual(manifest.artifacts, []);
  assert.equal(manifest.consistency, null);
});

test('createVerticalMetricsManifest reports consistent metrics across matching styles', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-metrics-'));
  const regularPath = join(root, 'Kognabo-Regular.ttf');
  const boldPath = join(root, 'Kognabo-Bold.ttf');
  const sharedMetrics = { unitsPerEm: 1000, sTypoAscender: 800, sTypoDescender: -200 };
  writeFileSync(regularPath, createMinimalTtfWithMetrics(sharedMetrics));
  writeFileSync(boldPath, createMinimalTtfWithMetrics(sharedMetrics));

  const manifest = createVerticalMetricsManifest(
    [
      { path: regularPath, fileName: 'Kognabo-Regular.ttf', format: 'ttf', sizeBytes: 100 },
      { path: boldPath, fileName: 'Kognabo-Bold.ttf', format: 'ttf', sizeBytes: 100 },
    ],
    { name: '@kognabo/font', version: '1.0.0' },
  );

  assert.equal(manifest.status, 'consistent');
  assert.equal(manifest.artifacts.length, 2);
  assert.equal(manifest.consistency.mismatches.length, 0);
});

test('createVerticalMetricsManifest detects mismatched metrics across styles', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-metrics-'));
  const regularPath = join(root, 'Kognabo-Regular.ttf');
  const boldPath = join(root, 'Kognabo-Bold.ttf');
  writeFileSync(regularPath, createMinimalTtfWithMetrics({ sTypoAscender: 800 }));
  writeFileSync(boldPath, createMinimalTtfWithMetrics({ sTypoAscender: 850 }));

  const manifest = createVerticalMetricsManifest(
    [
      { path: regularPath, fileName: 'Kognabo-Regular.ttf', format: 'ttf', sizeBytes: 100 },
      { path: boldPath, fileName: 'Kognabo-Bold.ttf', format: 'ttf', sizeBytes: 100 },
    ],
    { name: '@kognabo/font', version: '1.0.0' },
  );

  assert.equal(manifest.status, 'mismatched');
  assert.ok(manifest.consistency.mismatches.length > 0);
  const mismatch = manifest.consistency.mismatches.find(({ field }) => field === 'sTypoAscender');
  assert.ok(mismatch);
  assert.equal(mismatch.expected, 800);
  assert.equal(mismatch.actual, 850);
});

test('preparePackagedArtifacts does not stamp woff2 files', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  const outputDirectory = join(root, 'dist/fonts');
  mkdirSync(join(root, 'fonts'), { recursive: true });
  mkdirSync(outputDirectory, { recursive: true });

  writeFileSync(join(root, 'fonts', 'Kognabo-Regular.woff2'), 'webfont');

  const artifacts = collectFontArtifacts(root);
  const stampCalls = [];

  preparePackagedArtifacts({
    artifacts,
    outputDirectory,
    version: '1.0.0',
    stampVersion(path, version) { stampCalls.push({ path, version }); },
    stampLicensing() {},
    stampNaming() {},
  });

  assert.equal(stampCalls.length, 0);
});

test('os2LicensingPolicy declares installable embedding for MIT license', () => {
  assert.equal(os2LicensingPolicy.fsType, 0);
  assert.equal(os2LicensingPolicy.fsTypeLabel, 'Installable embedding');
});

test('readOs2Licensing extracts fsType from a minimal OS/2 table', () => {
  const buffer = createMinimalTtfWithOs2Table(0);
  const result = readOs2Licensing(buffer);
  assert.ok(result !== null);
  assert.equal(result.fsType, 0);
  assert.equal(result.version, 4);
});

test('readOs2Licensing reads non-zero fsType values', () => {
  const buffer = createMinimalTtfWithOs2Table(8);
  const result = readOs2Licensing(buffer);
  assert.equal(result.fsType, 8);
});

test('readOs2Licensing returns null for non-font data', () => {
  assert.equal(readOs2Licensing(Buffer.from('not a font')), null);
});

test('readOs2Licensing returns null for empty buffer', () => {
  assert.equal(readOs2Licensing(Buffer.alloc(0)), null);
});

test('preparePackagedArtifacts stamps OS/2 licensing into sfnt files', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  const outputDirectory = join(root, 'dist/fonts');
  mkdirSync(join(root, 'src/fonts'), { recursive: true });
  mkdirSync(outputDirectory, { recursive: true });

  const sourcePath = join(root, 'src/fonts', 'Kognabo-Regular.ttf');
  writeFileSync(sourcePath, createMinimalTtfWithFormat4Coverage([0x0041]));

  const artifacts = collectFontArtifacts(root);
  const licensingCalls = [];

  preparePackagedArtifacts({
    artifacts,
    outputDirectory,
    stampVersion() {},
    stampLicensing(path, fsType) { licensingCalls.push({ path, fsType }); },
    generateWoff2(source, output) { writeFileSync(output, 'generated-woff2'); },
    generateSubset(source, output) { writeFileSync(output, 'generated-subset-woff2'); },
    stampNaming() {},
  });

  assert.equal(licensingCalls.length, 1);
  assert.equal(licensingCalls[0].fsType, 0);
  assert.match(licensingCalls[0].path, /Kognabo-Regular\.ttf$/);
});

test('preparePackagedArtifacts does not stamp OS/2 licensing on woff2 files', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-build-'));
  const outputDirectory = join(root, 'dist/fonts');
  mkdirSync(join(root, 'fonts'), { recursive: true });
  mkdirSync(outputDirectory, { recursive: true });

  writeFileSync(join(root, 'fonts', 'Kognabo-Regular.woff2'), 'webfont');

  const artifacts = collectFontArtifacts(root);
  const licensingCalls = [];

  preparePackagedArtifacts({
    artifacts,
    outputDirectory,
    stampVersion() {},
    stampLicensing(path, fsType) { licensingCalls.push({ path, fsType }); },
    stampNaming() {},
  });

  assert.equal(licensingCalls.length, 0);
});
