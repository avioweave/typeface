import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';

import { collectFontArtifacts, repoRoot, sfntFormats } from './build-package.mjs';

export const defaultAtlasConfig = {
  fieldType: 'sdf',
  fontSize: 42,
  textureSize: [2048, 2048],
  padding: 4,
  fieldRange: 4,
};

export function computeAtlasFingerprint(fontPath, config) {
  const hash = createHash('sha256');
  hash.update(readFileSync(fontPath));
  hash.update(JSON.stringify(config));
  return hash.digest('hex');
}

export function generateAtlas(fontPath, outputDir, config = defaultAtlasConfig, { runCommand = execFileSync } = {}) {
  runCommand(
    'python3',
    [
      resolve(repoRoot, 'scripts/python/generate-atlas.py'),
      fontPath,
      '--output', outputDir,
      '--font-size', String(config.fontSize),
      '--texture-size', config.textureSize.join(','),
      '--padding', String(config.padding),
      '--field-range', String(config.fieldRange),
      '--field-type', config.fieldType,
    ],
    { stdio: 'inherit' },
  );

  const face = basename(fontPath, extname(fontPath));
  return readdirSync(outputDir)
    .filter((f) => f.startsWith(face))
    .sort()
    .map((fileName) => ({
      fileName,
      path: join(outputDir, fileName),
      sizeBytes: statSync(join(outputDir, fileName)).size,
    }));
}

export function readAtlasManifest(outputDir) {
  const manifestPath = join(outputDir, 'atlas-manifest.json');
  if (!existsSync(manifestPath)) {
    return null;
  }
  return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

export function main({ rootDirectory = repoRoot, config = defaultAtlasConfig, force = false } = {}) {
  const artifacts = collectFontArtifacts(rootDirectory);
  const sfntArtifacts = artifacts.filter(({ format }) =>
    sfntFormats.has(`.${format}`),
  );

  if (sfntArtifacts.length === 0) {
    console.log('No font binaries found — skipping atlas generation.');
    return;
  }

  const outputDir = resolve(rootDirectory, 'dist/atlas');
  mkdirSync(outputDir, { recursive: true });

  const existingManifest = readAtlasManifest(outputDir);
  const existingFingerprints = new Map();
  if (existingManifest?.atlases) {
    for (const entry of existingManifest.atlases) {
      if (entry.fingerprint) {
        existingFingerprints.set(entry.sourceFont, entry.fingerprint);
      }
    }
  }

  const atlases = [];
  let skipped = 0;

  for (const artifact of sfntArtifacts) {
    const fingerprint = computeAtlasFingerprint(artifact.path, config);

    if (!force && existingFingerprints.get(artifact.fileName) === fingerprint) {
      const existing = existingManifest.atlases.find((a) => a.sourceFont === artifact.fileName);
      if (existing?.files?.length > 0) {
        const allPresent = existing.files.every((f) => existsSync(join(outputDir, f.fileName)));
        if (allPresent) {
          atlases.push(existing);
          skipped++;
          console.log(`${artifact.fileName}: atlas up to date — skipped.`);
          continue;
        }
      }
    }

    const files = generateAtlas(artifact.path, outputDir, config);
    const jsonFile = files.find((f) => f.fileName.endsWith('.json'));
    let glyphCount = null;
    if (jsonFile) {
      try {
        const data = JSON.parse(readFileSync(jsonFile.path, 'utf8'));
        glyphCount = data.chars ? data.chars.length : null;
      } catch {
        // ignore
      }
    }

    atlases.push({
      sourceFont: artifact.fileName,
      fingerprint,
      fieldType: config.fieldType,
      fontSize: config.fontSize,
      textureSize: config.textureSize,
      fieldRange: config.fieldRange,
      glyphCount,
      files: files.map(({ fileName, sizeBytes }) => ({ fileName, sizeBytes })),
    });
  }

  const manifest = {
    purpose: 'SDF font atlas builds for WebGL and Three.js text rendering.',
    note: 'These are separate artifacts from the canonical font. Do not treat them as source-of-truth for font data.',
    atlases,
  };

  writeFileSync(
    join(outputDir, 'atlas-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  if (skipped === sfntArtifacts.length) {
    console.log('All atlases up to date — nothing regenerated.');
  } else {
    console.log(`Atlas manifest written to dist/atlas/atlas-manifest.json (${skipped} cached, ${sfntArtifacts.length - skipped} rebuilt).`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const force = process.argv.includes('--force');
  main({ force });
}
