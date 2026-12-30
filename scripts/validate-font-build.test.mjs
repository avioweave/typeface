import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { main as buildPackage } from './build-package.mjs';
import { validateFontBuild } from './validate-font-build.mjs';

function fontToolsAvailable() {
  try {
    execFileSync('python3', ['-c', 'from fontTools.ttLib import TTFont'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function writeViteShowcase(root) {
  const showcaseDir = join(root, 'showcase-static');
  const assetsDir = join(showcaseDir, 'assets');
  mkdirSync(assetsDir, { recursive: true });
  writeFileSync(join(showcaseDir, 'index.html'), [
    '<!doctype html>',
    '<html lang="en"><head>',
    '<title>Kognabo Font Lab</title>',
    '</head><body>',
    '<main id="root"></main>',
    '<script type="module" src="/assets/index-abc123.js"></script>',
    '</body></html>',
  ].join('\n'));
  writeFileSync(join(assetsDir, 'index-abc123.js'), '// bundle');
  writeFileSync(join(assetsDir, 'Kognabo-Regular.woff2'), 'font');
  writeFileSync(join(assetsDir, 'index-abc123.css'), [
    '@font-face { font-family: "Kognabo Font Preview"; src: url("Kognabo-Regular.woff2") format("woff2"); }',
    '.font-preview { font-family: "Kognabo Font Preview", system-ui, sans-serif; }',
  ].join('\n'));
}

test('validateFontBuild passes when package and showcase artifacts are current', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-validate-'));
  mkdirSync(join(root, 'fonts'), { recursive: true });
  writeFileSync(join(root, 'fonts', 'Kognabo-Regular.woff2'), 'font');

  buildPackage({ rootDirectory: root });
  writeViteShowcase(root);

  assert.doesNotThrow(() => validateFontBuild({ rootDirectory: root }));
});

test('validateFontBuild fails when generated css drifts from source artifacts', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-validate-'));
  mkdirSync(join(root, 'fonts'), { recursive: true });
  writeFileSync(join(root, 'fonts', 'Kognabo-Regular.woff2'), 'font');

  buildPackage({ rootDirectory: root });
  writeViteShowcase(root);
  writeFileSync(join(root, 'dist', 'font.css'), '/* stale */\n');

  assert.throws(() => validateFontBuild({ rootDirectory: root }), /font\.css is out of date/);
});

test('validateFontBuild fails when fontTools is unavailable and subset WOFF2s exist', () => {
  const root = mkdtempSync(join(tmpdir(), 'font-validate-'));
  mkdirSync(join(root, 'fonts'), { recursive: true });
  writeFileSync(join(root, 'fonts', 'Kognabo-Regular.woff2'), 'font');

  buildPackage({ rootDirectory: root });
  writeViteShowcase(root);

  // Place a dummy subset WOFF2 so the cmap check loop runs.
  const distFontsDir = join(root, 'dist', 'fonts');
  writeFileSync(join(distFontsDir, 'Kognabo-Regular-latin.woff2'), 'dummy');

  // Shadow python3 with a script that always fails.
  const fakeBin = mkdtempSync(join(tmpdir(), 'fake-bin-'));
  writeFileSync(join(fakeBin, 'python3'), '#!/bin/sh\nexit 127\n');
  chmodSync(join(fakeBin, 'python3'), 0o755);
  const origPath = process.env.PATH;
  process.env.PATH = `${fakeBin}:${origPath}`;
  try {
    assert.throws(
      () => validateFontBuild({ rootDirectory: root }),
      /fontTools is required/
    );
  } finally {
    process.env.PATH = origPath;
  }
});

test('validateFontBuild rejects subset WOFF2 with empty cmap', {
  skip: !fontToolsAvailable() && 'fontTools not installed',
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'font-validate-'));
  mkdirSync(join(root, 'fonts'), { recursive: true });
  writeFileSync(join(root, 'fonts', 'Kognabo-Regular.woff2'), 'font');

  // Build normally first so all manifests are consistent.
  buildPackage({ rootDirectory: root });
  writeViteShowcase(root);
  assert.doesNotThrow(() => validateFontBuild({ rootDirectory: root }));

  // Place a subset WOFF2 with an empty cmap into dist/fonts. This file won't
  // be part of the manifest, but the cmap check iterates over every WOFF2 in
  // the directory whose filename matches a subset key.
  const distFontsDir = join(root, 'dist', 'fonts');
  const badSubsetPath = join(distFontsDir, 'Kognabo-Regular-latin.woff2');
  execFileSync('python3', ['-c', [
    'from fontTools.fontBuilder import FontBuilder',
    'from fontTools.ttLib.tables._g_l_y_f import Glyph as GlyfGlyph',
    'import sys',
    'fb = FontBuilder(1000, isTTF=True)',
    'fb.setupGlyphOrder([".notdef"])',
    'fb.setupCharacterMap({})',
    'fb.setupGlyf({})',
    'g = GlyfGlyph(); g.numberOfContours = 0; fb.font["glyf"][".notdef"] = g',
    'fb.setupHorizontalMetrics({".notdef": (500, 0)})',
    'fb.setupHorizontalHeader()',
    'fb.setupNameTable({"familyName": "Test", "styleName": "Regular"})',
    'fb.setupOS2()',
    'fb.setupPost()',
    'fb.setupHead(unitsPerEm=1000)',
    'fb.font.flavor = "woff2"',
    'fb.font.save(sys.argv[1])',
  ].join('\n'), badSubsetPath], { stdio: 'pipe' });

  assert.throws(
    () => validateFontBuild({ rootDirectory: root }),
    /empty cmap/
  );
});
