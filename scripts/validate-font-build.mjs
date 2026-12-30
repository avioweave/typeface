import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, resolve, isAbsolute } from 'node:path';

import packageJson from '../package.json' with { type: 'json' };
import {
  collectFontArtifacts,
  createFontFaceCss,
  createFontManifest,
  createOpenTypeFeatureManifest,
  createUnicodeCoverageManifest,
  createVerticalMetricsManifest,
  deriveNamingMetadata,
  getPackagePaths,
  namingPolicy,
  os2LicensingPolicy,
  parseVersionString,
  readFontVersion,
  readNameRecord,
  readOs2Licensing,
  repoRoot,
  sfntFormats,
  shouldGenerateWoff2,
  inferFontMetadata,
  fontExtensions,
  webSubsetProfiles,
} from './build-package.mjs';
import { getShowcasePaths } from './showcase-paths.mjs';

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function readText(path) {
  return readFileSync(path, 'utf8');
}

function probeFontTools() {
  try {
    execFileSync('python3', ['-c', 'from fontTools.ttLib import TTFont'], { stdio: 'pipe', timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

export function validateFontBuild({ rootDirectory = repoRoot, packageMetadata = packageJson } = {}) {
  const { distDir, distFontCss, distManifest, distFeatureManifest, distCoverageManifest, distVerticalMetrics } = getPackagePaths(rootDirectory);
  const { showcaseDir, showcaseIndex } = getShowcasePaths(rootDirectory);

  assert.ok(existsSync(distDir), `Expected build output at ${resolve(rootDirectory, 'dist')}`);
  assert.ok(existsSync(showcaseDir), `Expected showcase output at ${resolve(rootDirectory, 'showcase-static')}`);

  const sourceArtifacts = collectFontArtifacts(rootDirectory);
  const { distFontsDir } = getPackagePaths(rootDirectory);
  const artifacts = sourceArtifacts.map(artifact => {
    const distPath = join(distFontsDir, artifact.fileName);
    if (existsSync(distPath)) {
      return { ...artifact, path: distPath, sizeBytes: statSync(distPath).size };
    }
    return artifact;
  });
  for (const artifact of sourceArtifacts) {
    if (shouldGenerateWoff2(artifact, sourceArtifacts)) {
      const baseName = basename(artifact.fileName, extname(artifact.fileName));
      const woff2Name = `${baseName}.woff2`;
      const woff2Path = join(distFontsDir, woff2Name);
      if (existsSync(woff2Path)) {
        artifacts.push({
          path: woff2Path,
          fileName: woff2Name,
          relativePath: woff2Name,
          format: 'woff2',
          sizeBytes: statSync(woff2Path).size,
          ...inferFontMetadata(woff2Name),
        });
      }

      for (const { key } of webSubsetProfiles) {
        const subsetName = `${baseName}-${key}.woff2`;
        const subsetPath = join(distFontsDir, subsetName);
        if (existsSync(subsetPath)) {
          artifacts.push({
            path: subsetPath,
            fileName: subsetName,
            relativePath: subsetName,
            format: 'woff2',
            sizeBytes: statSync(subsetPath).size,
            ...inferFontMetadata(subsetName),
          });
        }
      }
    }
  }
  artifacts.sort((a, b) => a.fileName.localeCompare(b.fileName));
  const expectedCss = createFontFaceCss(artifacts);
  const expectedManifest = createFontManifest(artifacts, packageMetadata);
  const expectedFeatureManifest = createOpenTypeFeatureManifest(packageMetadata);
  const expectedCoverageManifest = createUnicodeCoverageManifest(artifacts, packageMetadata);
  const expectedVerticalMetrics = createVerticalMetricsManifest(artifacts, packageMetadata);
  assert.equal(readText(distFontCss), expectedCss, 'dist/font.css is out of date');
  assert.deepEqual(readJson(distManifest), expectedManifest, 'dist/font-manifest.json is out of date');
  assert.deepEqual(
    readJson(distFeatureManifest),
    expectedFeatureManifest,
    'dist/open-type-features.json is out of date'
  );
  assert.deepEqual(
    readJson(distCoverageManifest),
    expectedCoverageManifest,
    'dist/unicode-coverage.json is out of date'
  );
  assert.deepEqual(
    readJson(distVerticalMetrics),
    expectedVerticalMetrics,
    'dist/vertical-metrics.json is out of date'
  );

  const showcaseHtml = readText(showcaseIndex);
  assert.ok(showcaseHtml.includes('<!doctype html>') || showcaseHtml.includes('<!DOCTYPE html>'), 'showcase index.html missing doctype');
  assert.ok(showcaseHtml.includes('<title>Kognabo Font Lab</title>'), 'showcase index.html missing expected title');
  assert.ok(showcaseHtml.includes('<div id="root">') || showcaseHtml.includes('<main id="root">'), 'showcase index.html missing React root element');

  const showcaseAssetsDir = join(showcaseDir, 'assets');
  assert.ok(existsSync(showcaseAssetsDir), `Expected Vite assets at ${showcaseAssetsDir}`);
  const assetFiles = readdirSync(showcaseAssetsDir);
  assert.ok(assetFiles.some(f => f.endsWith('.js')), 'showcase assets missing JS bundle');
  assert.ok(assetFiles.some(f => f.endsWith('.css')), 'showcase assets missing CSS bundle');

  const cssFiles = assetFiles.filter(f => f.endsWith('.css'));
  const allCss = cssFiles.map(f => readText(join(showcaseAssetsDir, f))).join('\n');

  const fontFaceBlocks = allCss.match(/@font-face\s*\{[^}]+\}/g) ?? [];
  assert.ok(
    fontFaceBlocks.length > 0,
    'showcase CSS contains no @font-face rules — fonts will not load (see #202)'
  );

  const definedFamilies = new Set();
  for (const block of fontFaceBlocks) {
    const familyMatch = block.match(/font-family:\s*["']?([^"';]+)["']?/);
    if (familyMatch) definedFamilies.add(familyMatch[1].trim());

    const urlMatches = [...block.matchAll(/url\(["']?([^"')]+)["']?\)/g)];
    for (const [, rawUrl] of urlMatches) {
      if (rawUrl.startsWith('data:')) continue;
      const resolved = isAbsolute(rawUrl)
        ? join(showcaseDir, rawUrl.slice(1))
        : resolve(showcaseAssetsDir, rawUrl);
      assert.ok(
        existsSync(resolved),
        `@font-face references "${rawUrl}" but the file does not exist at ${resolved}`
      );
    }
  }

  const usedFamilies = new Set();
  const familyUses = [...allCss.matchAll(/font-family:\s*([^;}]+)/g)];
  for (const [, value] of familyUses) {
    const first = value.split(',')[0].trim().replace(/^["']|["']$/g, '');
    if (first && first !== 'inherit' && first !== 'system-ui') {
      usedFamilies.add(first);
    }
  }

  for (const family of usedFamilies) {
    if (family === 'inherit' || family.startsWith('ui-')) continue;
    assert.ok(
      definedFamilies.has(family),
      `CSS uses font-family "${family}" but no @font-face defines it`
    );
  }

  if (existsSync(distFontsDir)) {
    for (const entry of readdirSync(distFontsDir)) {
      if (!sfntFormats.has(extname(entry).toLowerCase())) {
        continue;
      }

      const fontBuffer = readFileSync(join(distFontsDir, entry));
      const fontVersionString = readFontVersion(fontBuffer);
      const fontVersion = parseVersionString(fontVersionString);
      assert.ok(
        fontVersion !== null,
        `${entry}: missing internal version string (nameID 5)`
      );
      assert.equal(
        fontVersion,
        parseVersionString(packageMetadata.version),
        `${entry}: internal version "${fontVersionString}" does not match package version "${packageMetadata.version}"`
      );

      const os2Licensing = readOs2Licensing(fontBuffer);
      assert.ok(
        os2Licensing !== null,
        `${entry}: missing OS/2 table`
      );
      assert.equal(
        os2Licensing.fsType,
        os2LicensingPolicy.fsType,
        `${entry}: OS/2 fsType is ${os2Licensing.fsType}, expected ${os2LicensingPolicy.fsType} (${os2LicensingPolicy.fsTypeLabel})`
      );
    }

    for (const entry of readdirSync(distFontsDir)) {
      if (!sfntFormats.has(extname(entry).toLowerCase())) {
        continue;
      }

      const fontBuffer = readFileSync(join(distFontsDir, entry));
      const expectedNaming = deriveNamingMetadata(entry, packageMetadata, namingPolicy);

      for (const nameId of [1, 2, 4, 6, 8, 9]) {
        const actualValue = readNameRecord(fontBuffer, nameId);
        assert.equal(
          actualValue,
          expectedNaming[nameId],
          `${entry}: nameID ${nameId} "${actualValue}" does not match expected "${expectedNaming[nameId]}"`
        );
      }
    }

    const subsetWoff2s = readdirSync(distFontsDir)
      .filter(entry => extname(entry).toLowerCase() === '.woff2' && inferFontMetadata(entry).subset);

    if (subsetWoff2s.length > 0) {
      const hasFontTools = probeFontTools();
      assert.ok(
        hasFontTools,
        'fontTools is required to validate subset WOFF2 cmaps but python3/fontTools is not available. ' +
        'Install with: apt-get install -y python3-fonttools'
      );

      for (const entry of subsetWoff2s) {
        const fontPath = join(distFontsDir, entry);
        const result = execFileSync('python3', [
          '-c',
          [
            'from fontTools.ttLib import TTFont',
            'import sys',
            'font = TTFont(sys.argv[1])',
            'cmap = font.getBestCmap() or {}',
            'print(len(cmap))',
          ].join('; '),
          fontPath,
        ], { encoding: 'utf8', timeout: 10_000 });
        const cmapCount = parseInt(result.trim(), 10);
        assert.ok(
          cmapCount > 0,
          `${entry}: subset WOFF2 has an empty cmap (0 mapped code points). ` +
          `Remove the subset profile or add coverage for its unicode range.`
        );
      }
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  validateFontBuild();
}
