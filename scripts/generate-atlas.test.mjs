import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { computeAtlasFingerprint, defaultAtlasConfig, generateAtlas, main } from './generate-atlas.mjs';
import { repoRoot } from './build-package.mjs';

const fontPath = resolve(repoRoot, 'fonts/Kognabo-Regular.ttf');
const hasFontBinary = existsSync(fontPath);

// One `generateAtlas` call at `defaultAtlasConfig` renders 188 glyphs to an SDF.
// Measured here 2026-09-13, three consecutive calls on one unloaded host: 14493 ms,
// 15926 ms, 10328 ms. The three tests below all inspect the output of one call on
// the same font with the same config; they differ only in what they assert about
// it, and none of them compares two renders. They read one shared render instead
// of paying for three identical ones (#395).
//
// This one stays at `defaultAtlasConfig`: it is the only full-size render left in
// the file, and it is what the shipped atlas actually costs. The manifest and cache
// tests below take `cheapAtlasConfig` instead - see the comment there.
let sharedAtlas;

function renderSharedAtlas() {
  if (!sharedAtlas) {
    const outputDir = mkdtempSync(join(tmpdir(), 'atlas-'));
    const files = generateAtlas(fontPath, outputDir);
    const data = JSON.parse(readFileSync(join(outputDir, 'Kognabo-Regular.json'), 'utf8'));
    sharedAtlas = { files, data };
  }
  return sharedAtlas;
}

// The three `main()` tests below assert manifest shape and cache behaviour - which
// fingerprint is written, when a render is skipped, when a deleted artifact is
// rebuilt. None of them reads a pixel, and the render size is an input to that
// behaviour, not the behaviour. At `defaultAtlasConfig` they pay four full renders
// between them; at this config the same four cost 3726 ms each against 14504 ms
// (measured 2026-09-13, same host, same font, `main()` end to end).
//
// 512x512 is checked, not assumed: `pack_glyphs` prints `Warning: texture too small
// for all glyphs` to stderr when the atlas overflows, and this config produces no
// such line for all 188 glyphs at font size 10.
const cheapAtlasConfig = { ...defaultAtlasConfig, fontSize: 10, textureSize: [512, 512] };

test('generateAtlas produces png and json for a real font', { skip: !hasFontBinary && 'no font binary' }, () => {
  const { files } = renderSharedAtlas();

  const pngFile = files.find((f) => f.fileName.endsWith('.png'));
  const jsonFile = files.find((f) => f.fileName.endsWith('.json'));

  assert.ok(pngFile, 'atlas PNG was generated');
  assert.ok(jsonFile, 'atlas JSON was generated');
  assert.ok(pngFile.sizeBytes > 0, 'PNG is non-empty');
  assert.ok(jsonFile.sizeBytes > 0, 'JSON is non-empty');
});

test('atlas JSON follows BMFont structure', { skip: !hasFontBinary && 'no font binary' }, () => {
  const { data } = renderSharedAtlas();

  assert.ok(Array.isArray(data.pages), 'has pages array');
  assert.ok(Array.isArray(data.chars), 'has chars array');
  assert.ok(data.chars.length > 0, 'has glyphs');
  assert.ok(data.info, 'has info');
  assert.ok(data.common, 'has common');
  assert.ok(data.distanceField, 'has distanceField');
  assert.equal(data.distanceField.fieldType, 'sdf');
  assert.ok(Array.isArray(data.kernings), 'has kernings array');

  const spaceChar = data.chars.find((c) => c.id === 0x20);
  assert.ok(spaceChar, 'includes space character');
  assert.ok(spaceChar.xadvance > 0, 'space has positive advance');
});

test('atlas JSON contains kerning pairs', { skip: !hasFontBinary && 'no font binary' }, () => {
  const { data } = renderSharedAtlas();

  assert.ok(data.kernings.length > 0, 'kerning pairs extracted');
  const pair = data.kernings[0];
  assert.ok('first' in pair, 'kerning has first');
  assert.ok('second' in pair, 'kerning has second');
  assert.ok('amount' in pair, 'kerning has amount');
});

test('main generates atlas-manifest.json', { skip: !hasFontBinary && 'no font binary' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'atlas-main-'));
  mkdirSync(join(root, 'fonts'), { recursive: true });

  cpSync(fontPath, join(root, 'fonts/Kognabo-Regular.ttf'));

  main({ rootDirectory: root, config: cheapAtlasConfig });

  const manifestPath = join(root, 'dist/atlas/atlas-manifest.json');
  assert.ok(existsSync(manifestPath), 'manifest exists');

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.ok(manifest.atlases, 'has atlases');
  assert.ok(manifest.atlases.length > 0, 'has at least one atlas');
  assert.equal(manifest.atlases[0].sourceFont, 'Kognabo-Regular.ttf');
  assert.ok(manifest.atlases[0].glyphCount > 0, 'reports glyph count');
  assert.ok(manifest.atlases[0].fingerprint, 'manifest includes fingerprint');
});

test('fingerprint is stable for identical input', { skip: !hasFontBinary && 'no font binary' }, () => {
  const a = computeAtlasFingerprint(fontPath, defaultAtlasConfig);
  const b = computeAtlasFingerprint(fontPath, defaultAtlasConfig);
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('fingerprint changes when config changes', { skip: !hasFontBinary && 'no font binary' }, () => {
  const a = computeAtlasFingerprint(fontPath, defaultAtlasConfig);
  const b = computeAtlasFingerprint(fontPath, { ...defaultAtlasConfig, fontSize: 64 });
  assert.notEqual(a, b);
});

test('main skips regeneration when font is unchanged', { skip: !hasFontBinary && 'no font binary' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'atlas-cache-'));
  mkdirSync(join(root, 'fonts'), { recursive: true });
  cpSync(fontPath, join(root, 'fonts/Kognabo-Regular.ttf'));

  main({ rootDirectory: root, config: cheapAtlasConfig });

  const manifestPath = join(root, 'dist/atlas/atlas-manifest.json');
  const firstManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.ok(firstManifest.atlases[0].fingerprint, 'first run sets fingerprint');

  const pngBefore = readFileSync(join(root, 'dist/atlas/Kognabo-Regular.png'));

  main({ rootDirectory: root, config: cheapAtlasConfig });

  const secondManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(secondManifest.atlases[0].fingerprint, firstManifest.atlases[0].fingerprint, 'fingerprint unchanged');

  const pngAfter = readFileSync(join(root, 'dist/atlas/Kognabo-Regular.png'));
  assert.deepEqual(pngBefore, pngAfter, 'atlas files unchanged');
});

test('main regenerates when a cached artifact is missing', { skip: !hasFontBinary && 'no font binary' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'atlas-missing-'));
  mkdirSync(join(root, 'fonts'), { recursive: true });
  cpSync(fontPath, join(root, 'fonts/Kognabo-Regular.ttf'));

  main({ rootDirectory: root, config: cheapAtlasConfig });

  const pngPath = join(root, 'dist/atlas/Kognabo-Regular.png');
  assert.ok(existsSync(pngPath), 'PNG exists after first run');
  unlinkSync(pngPath);
  assert.ok(!existsSync(pngPath), 'PNG removed');

  main({ rootDirectory: root, config: cheapAtlasConfig });

  assert.ok(existsSync(pngPath), 'PNG regenerated after deletion');
  assert.ok(readFileSync(pngPath).length > 0, 'regenerated PNG is non-empty');
});
