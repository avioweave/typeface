import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

import packageJson from '../package.json' with { type: 'json' };

export const repoRoot = resolve(import.meta.dirname, '..');

export function formatWoff2DependencyError(error) {
  const message = String(error?.message ?? error ?? '');
  const output = [message, error?.stderr, error?.stdout]
    .filter((chunk) => chunk !== undefined && chunk !== null)
    .map((chunk) => Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk))
    .join('\n');

  if (!/No module named brotli|requires the Brotli Python extension/i.test(output)) {
    return null;
  }

  return [
    'Missing Python Brotli support for WOFF2 generation.',
    'Install the build requirements with `python3 -m pip install -r scripts/python/requirements-build.txt`, then rerun the build.',
  ].join(' ');
}

export function getPackagePaths(rootDirectory = repoRoot) {
  const distDir = resolve(rootDirectory, 'dist');

  return {
    distDir,
    distFontsDir: resolve(distDir, 'fonts'),
    distFontCss: resolve(distDir, 'font.css'),
    distManifest: resolve(distDir, 'font-manifest.json'),
    distFeatureManifest: resolve(distDir, 'open-type-features.json'),
    distCoverageManifest: resolve(distDir, 'unicode-coverage.json'),
    distVerticalMetrics: resolve(distDir, 'vertical-metrics.json'),
  };
}

export const {
  distDir,
  distFontsDir,
  distFontCss,
  distManifest,
  distFeatureManifest,
  distCoverageManifest,
  distVerticalMetrics,
} = getPackagePaths();
export const fontSourceRoots = ['fonts', 'artifacts/fonts', 'src/fonts'];
export const fontExtensions = new Set(['.otf', '.ttf', '.woff', '.woff2']);
export const sfntFormats = new Set(['.otf', '.ttf']);

export const namingPolicy = {
  familyName: 'Kognabo',
  manufacturer: 'Kognabo Contributors',
  designer: 'Kognabo Contributors',
  vendorUrl: 'https://git.lewismoten.com/kognabo/font',
  designerUrl: 'https://git.lewismoten.com/kognabo/font',
  licenseDescription: 'MIT License',
  licenseUrl: 'https://git.lewismoten.com/kognabo/font/src/branch/main/LICENSE',
  copyright: 'Copyright (c) 2026, Kognabo Contributors',
};

const weightToSubfamilyToken = new Map([
  [100, 'Thin'],
  [200, 'ExtraLight'],
  [300, 'Light'],
  [400, 'Regular'],
  [500, 'Medium'],
  [600, 'SemiBold'],
  [700, 'Bold'],
  [800, 'ExtraBold'],
  [900, 'Black'],
]);
export const openTypeFeatureHelpers = [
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
  },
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
  },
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
  },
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
  },
  {
    tag: 'onum',
    friendlyName: 'Old-style figures',
    cssClass: 'kognabo-feature-oldstyle',
    cssDeclaration: 'font-variant-numeric: oldstyle-nums;',
    cssFallback: 'font-feature-settings: "onum" 1;',
    status: 'helper-only',
    defaultState: 'optional',
    purpose: 'Compare text-style numerals for lore, books, and decorative copy without making them default.',
    affectedGlyphs: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
  },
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
  },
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
  },
  {
    tag: 'ordn',
    friendlyName: 'Ordinals',
    cssClass: 'kognabo-feature-ordinals',
    cssDeclaration: 'font-variant-numeric: ordinal;',
    cssFallback: 'font-feature-settings: "ordn" 1;',
    status: 'implemented',
    defaultState: 'optional',
    purpose: 'Substitute feminine/masculine ordinal indicators (a, o) with their superscript forms.',
    affectedGlyphs: ['a', 'o'],
  },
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
  },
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
  },
];

export const missingGlyphSpecimen = {
  glyphName: '.notdef',
  status: 'pending-font-binaries',
  requirement: 'Ship an intentional .notdef glyph instead of a tool-generated fallback.',
  rationale: 'Unsupported-character bugs should fail loudly in UI captures, OCR tests, and specimens.',
  validation: [
    'Render at least one unsupported code point through packaged binaries.',
    'Confirm the same missing-glyph shape appears in app UI, browser CSS, and specimen output.',
    'Keep the shape legible at small UI sizes and high-contrast extremes.',
  ],
  sampleCodePoints: ['U+0378', 'U+0379', 'U+E000'],
};

const subsetUnicodeRanges = new Map([
  ['basic-latin', 'U+0000-007F'],
  ['latin', 'U+0000-00FF'],
  ['latin-1', 'U+0000-00FF'],
  ['latin-ext', 'U+0100-024F'],
]);

// Practical web-delivery subsets generated for every packaged WOFF2. `subsetUnicodeRanges`
// remains the single source of truth for the actual code point ranges.
export const webSubsetProfiles = ['latin'].map((key) => ({
  key,
  unicodeRange: subsetUnicodeRanges.get(key),
}));

export const requiredCoverageGroups = [
  {
    slug: 'basic-latin',
    label: 'Basic Latin',
    reason: 'Core ASCII letters, digits, whitespace, punctuation, and control code points.',
    codePoints: expandCodePointRange(0x0000, 0x007F),
  },
  {
    slug: 'latin-1-supplement',
    label: 'Latin-1 Supplement',
    reason: 'Accented Latin characters and symbols needed for Western European language coverage.',
    codePoints: expandCodePointRange(0x0080, 0x00FF),
  },
  {
    slug: 'common-typographic-symbols',
    label: 'Common typographic symbols',
    reason: 'Curated punctuation and layout marks used in UI copy, dialog, and branding.',
    codePoints: [0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2032, 0x2033, 0x2122],
  },
  {
    slug: 'common-currency-symbols',
    label: 'Common currency symbols',
    reason: 'Curated currency symbols for prices, rewards, and store UI.',
    codePoints: [0x20A0, 0x20A1, 0x20A3, 0x20A4, 0x20A7, 0x20AA, 0x20AC],
  },
  {
    slug: 'common-mathematical-symbols',
    label: 'Common mathematical symbols',
    reason: 'Curated operators for stats, crafting ratios, and UI math.',
    codePoints: [0x00D7, 0x00F7, 0x2202, 0x2206, 0x220F, 0x2211, 0x221A, 0x221E, 0x2248, 0x2260, 0x2264, 0x2265],
  },
];

export const requiredCoverageCodePoints = [...new Set(
  requiredCoverageGroups.flatMap(({ codePoints }) => codePoints)
)].sort((left, right) => left - right);

const styleWeightTokens = [
  { token: 'thin', weight: 100 },
  { token: 'extralight', weight: 200 },
  { token: 'ultralight', weight: 200 },
  { token: 'light', weight: 300 },
  { token: 'regular', weight: 400 },
  { token: 'text', weight: 400 },
  { token: 'medium', weight: 500 },
  { token: 'semibold', weight: 600 },
  { token: 'demibold', weight: 600 },
  { token: 'bold', weight: 700 },
  { token: 'extrabold', weight: 800 },
  { token: 'ultrabold', weight: 800 },
  { token: 'black', weight: 900 },
  { token: 'heavy', weight: 900 },
];

export function collectFontArtifacts(rootDirectory = repoRoot) {
  const artifacts = [];

  for (const sourceRoot of fontSourceRoots) {
    const absoluteRoot = resolve(rootDirectory, sourceRoot);
    if (!existsSync(absoluteRoot)) {
      continue;
    }
    walkFontArtifacts(absoluteRoot, absoluteRoot, artifacts);
  }

  return artifacts.sort((left, right) =>
    left.relativePath.localeCompare(right.relativePath)
  );
}

export function shouldGenerateWoff2(artifact, artifacts) {
  if (!sfntFormats.has(extname(artifact.fileName).toLowerCase())) {
    return false;
  }

  const targetFileName = `${basename(artifact.fileName, extname(artifact.fileName))}.woff2`;
  return !artifacts.some(({ fileName }) => fileName === targetFileName);
}

export function readFontVersion(buffer) {
  if (buffer.length < 12) {
    return null;
  }

  const tag = buffer.subarray(0, 4).toString('ascii');
  if (!['   ', 'OTTO', 'true'].includes(tag)) {
    return null;
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const numTables = view.getUint16(4);
  let nameOffset = null;
  let nameLength = null;

  for (let index = 0; index < numTables; index += 1) {
    const recordOffset = 12 + (index * 16);
    if ((recordOffset + 16) > buffer.length) {
      return null;
    }

    if (buffer.subarray(recordOffset, recordOffset + 4).toString('ascii') !== 'name') {
      continue;
    }

    nameOffset = view.getUint32(recordOffset + 8);
    nameLength = view.getUint32(recordOffset + 12);
    break;
  }

  if (nameOffset === null || (nameOffset + 6) > buffer.length) {
    return null;
  }

  const count = view.getUint16(nameOffset + 2);
  const stringStorageOffset = nameOffset + view.getUint16(nameOffset + 4);

  for (let index = 0; index < count; index += 1) {
    const recordStart = nameOffset + 6 + (index * 12);
    if ((recordStart + 12) > buffer.length) {
      break;
    }

    const platformId = view.getUint16(recordStart);
    const encodingId = view.getUint16(recordStart + 2);
    const nameId = view.getUint16(recordStart + 6);
    const length = view.getUint16(recordStart + 8);
    const offset = view.getUint16(recordStart + 10);

    if (nameId !== 5) {
      continue;
    }

    const stringStart = stringStorageOffset + offset;
    if ((stringStart + length) > buffer.length) {
      continue;
    }

    const raw = buffer.subarray(stringStart, stringStart + length);
    if (platformId === 3 || (platformId === 0 && encodingId > 0)) {
      const swapped = Buffer.alloc(raw.length);
      for (let byteIndex = 0; byteIndex < raw.length; byteIndex += 2) {
        swapped[byteIndex] = raw[byteIndex + 1];
        swapped[byteIndex + 1] = raw[byteIndex];
      }
      return swapped.toString('utf16le');
    }

    const text = raw.toString('latin1');

    return text;
  }

  return null;
}

export function parseVersionString(versionString) {
  if (!versionString) {
    return null;
  }

  const match = versionString.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!match) {
    return null;
  }

  const major = parseInt(match[1], 10);
  const minor = parseInt(match[2], 10);
  const patch = match[3] !== undefined ? parseInt(match[3], 10) : undefined;
  return `${major}.${minor}${patch !== undefined ? `.${patch}` : ''}`;
}

export const os2LicensingPolicy = {
  fsType: 0,
  fsTypeLabel: 'Installable embedding',
  rationale: 'MIT license permits unrestricted use, modification, and redistribution.',
};

export function readOs2Licensing(buffer) {
  if (buffer.length < 12) {
    return null;
  }

  const tag = buffer.subarray(0, 4).toString('ascii');
  if (!['\x00\x01\x00\x00', 'OTTO', 'true'].includes(tag)) {
    return null;
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const numTables = view.getUint16(4);
  let os2Offset = null;
  let os2Length = null;

  for (let index = 0; index < numTables; index += 1) {
    const recordOffset = 12 + (index * 16);
    if ((recordOffset + 16) > buffer.length) {
      return null;
    }

    if (buffer.subarray(recordOffset, recordOffset + 4).toString('ascii') !== 'OS/2') {
      continue;
    }

    os2Offset = view.getUint32(recordOffset + 8);
    os2Length = view.getUint32(recordOffset + 12);
    break;
  }

  if (os2Offset === null || (os2Offset + 10) > buffer.length) {
    return null;
  }

  const version = view.getUint16(os2Offset);
  const fsType = view.getUint16(os2Offset + 8);

  return { version, fsType };
}

export function stampOs2Licensing(sourcePath, fsType, { runCommand = execFileSync } = {}) {
  runCommand(
    'python3',
    [
      '-c',
      [
        'from fontTools.ttLib import TTFont',
        'import sys',
        'font = TTFont(sys.argv[1])',
        'font["OS/2"].fsType = int(sys.argv[2])',
        'font.save(sys.argv[1])',
      ].join('\n'),
      sourcePath,
      String(fsType),
    ],
    { stdio: 'inherit' }
  );
}

export function stampFontVersion(sourcePath, version, { runCommand = execFileSync } = {}) {
  runCommand(
    'python3',
    [
      '-c',
      [
        'from fontTools.ttLib import TTFont',
        'import sys',
        'font = TTFont(sys.argv[1])',
        'v = sys.argv[2]',
        'parts = v.split(".")',
        'major = int(parts[0])',
        'minor = int(parts[1]) if len(parts) > 1 else 0',
        'patch = int(parts[2]) if len(parts) > 2 else 0',
        'font["head"].fontRevision = float(f"{major}.{minor:03d}")',
        'vs = f"Version {major}.{minor:03d}.{patch}"',
        '[setattr(rec, "string", vs) for rec in font["name"].names if rec.nameID == 5]',
        'font.save(sys.argv[1])',
      ].join('\n'),
      sourcePath,
      version,
    ],
    { stdio: 'inherit' }
  );
}

export function readNameTable(buffer) {
  const header = parseSfntHeader(buffer);
  if (!header) {
    return null;
  }

  const { view, tables } = header;
  const nameTable = tables.get('name');
  if (!nameTable || (nameTable.offset + 6) > buffer.length) {
    return null;
  }

  const nameOffset = nameTable.offset;
  const count = view.getUint16(nameOffset + 2);
  const stringStorageOffset = nameOffset + view.getUint16(nameOffset + 4);
  const records = [];

  for (let index = 0; index < count; index += 1) {
    const recordStart = nameOffset + 6 + (index * 12);
    if ((recordStart + 12) > buffer.length) {
      break;
    }

    const platformId = view.getUint16(recordStart);
    const encodingId = view.getUint16(recordStart + 2);
    const languageId = view.getUint16(recordStart + 4);
    const nameId = view.getUint16(recordStart + 6);
    const length = view.getUint16(recordStart + 8);
    const offset = view.getUint16(recordStart + 10);

    const stringStart = stringStorageOffset + offset;
    if ((stringStart + length) > buffer.length) {
      continue;
    }

    const raw = buffer.subarray(stringStart, stringStart + length);
    let value;
    if (platformId === 3 || (platformId === 0 && encodingId > 0)) {
      const swapped = Buffer.alloc(raw.length);
      for (let byteIndex = 0; byteIndex < raw.length; byteIndex += 2) {
        swapped[byteIndex] = raw[byteIndex + 1];
        swapped[byteIndex + 1] = raw[byteIndex];
      }
      value = swapped.toString('utf16le');
    } else {
      value = raw.toString('latin1');
    }

    records.push({ platformId, encodingId, languageId, nameId, value });
  }

  return records;
}

export function readNameRecord(buffer, nameId) {
  const records = readNameTable(buffer);
  if (!records) {
    return null;
  }

  const match = records.find(
    (record) => record.nameId === nameId && record.platformId === 3
  ) ?? records.find(
    (record) => record.nameId === nameId && record.platformId === 0
  );

  return match ? match.value : null;
}

export function deriveSubfamilyName(fontWeight, fontStyle) {
  const weightToken = weightToSubfamilyToken.get(fontWeight) ?? 'Regular';
  if (fontStyle !== 'italic') {
    return weightToken;
  }

  return weightToken === 'Regular' ? 'Italic' : `${weightToken} Italic`;
}

export function deriveNamingMetadata(fileName, packageMetadata, policy = namingPolicy) {
  const { fontStyle, fontWeight } = inferFontMetadata(fileName);
  const subfamily = deriveSubfamilyName(fontWeight, fontStyle);
  const postScriptName = `${policy.familyName}-${subfamily.replace(/\s+/g, '')}`;

  return {
    0: policy.copyright,
    1: policy.familyName,
    2: subfamily,
    3: `${policy.familyName}-${subfamily};${packageMetadata.version}`,
    4: `${policy.familyName} ${subfamily}`,
    6: postScriptName,
    8: policy.manufacturer,
    9: policy.designer,
    11: policy.vendorUrl,
    12: policy.designerUrl,
    13: policy.licenseDescription,
    14: policy.licenseUrl,
  };
}

export function stampNamingMetadata(sourcePath, nameRecords, { runCommand = execFileSync } = {}) {
  runCommand(
    'python3',
    [
      '-c',
      [
        'from fontTools.ttLib import TTFont',
        'import sys, json',
        'font = TTFont(sys.argv[1])',
        'records = json.loads(sys.argv[2])',
        'for name_id, value in records.items():',
        '    font["name"].setName(value, int(name_id), 3, 1, 0x0409)',
        'font.save(sys.argv[1])',
      ].join('\n'),
      sourcePath,
      JSON.stringify(nameRecords),
    ],
    { stdio: 'inherit' }
  );
}

export function createGeneratedArtifactRecord(generatedPath) {
  const fileName = basename(generatedPath);

  return {
    path: generatedPath,
    fileName,
    relativePath: fileName,
    format: 'woff2',
    sizeBytes: statSync(generatedPath).size,
    ...inferFontMetadata(fileName),
  };
}

export function generateWoff2FromSfnt(sourcePath, outputPath, { runCommand = execFileSync } = {}) {
  try {
    runCommand(
      'python3',
      [
        '-c',
        [
          'from fontTools.ttLib import TTFont',
          'import sys',
          'font = TTFont(sys.argv[1])',
          'font.flavor = "woff2"',
          'font.save(sys.argv[2])',
        ].join('; '),
        sourcePath,
        outputPath,
      ],
      { stdio: 'inherit' }
    );
  } catch (error) {
    const dependencyError = formatWoff2DependencyError(error);
    if (dependencyError) {
      throw new Error(dependencyError, { cause: error });
    }

    throw error;
  }
}

export function subsetFontFromSfnt(sourcePath, outputPath, unicodeRange, { runCommand = execFileSync } = {}) {
  runCommand(
    'python3',
    [
      resolve(repoRoot, 'scripts/python/subset-font.py'),
      sourcePath,
      outputPath,
      unicodeRange,
      '--format',
      'woff2',
    ],
    { stdio: 'inherit' }
  );
}

export function preparePackagedArtifacts({
  artifacts,
  outputDirectory,
  copyPath = cpSync,
  generateWoff2 = generateWoff2FromSfnt,
  generateSubset = subsetFontFromSfnt,
  subsetProfiles = webSubsetProfiles,
  version = null,
  stampVersion = stampFontVersion,
  stampLicensing = stampOs2Licensing,
  licensingPolicy = os2LicensingPolicy,
  packageMetadata = packageJson,
  stampNaming = stampNamingMetadata,
  naming = namingPolicy,
} = {}) {
  const packagedArtifacts = [];

  for (const artifact of artifacts) {
    const copiedPath = join(outputDirectory, artifact.fileName);
    copyPath(artifact.path, copiedPath);

    if (sfntFormats.has(extname(artifact.fileName).toLowerCase())) {
      stampNaming(copiedPath, deriveNamingMetadata(artifact.fileName, packageMetadata, naming));
      if (version) {
        stampVersion(copiedPath, version);
      }
      stampLicensing(copiedPath, licensingPolicy.fsType);
    }

    packagedArtifacts.push({
      ...artifact,
      path: copiedPath,
      sizeBytes: statSync(copiedPath).size,
    });

    if (!shouldGenerateWoff2(artifact, artifacts)) {
      continue;
    }

    const baseName = basename(artifact.fileName, extname(artifact.fileName));
    const generatedPath = join(outputDirectory, `${baseName}.woff2`);
    generateWoff2(copiedPath, generatedPath);
    packagedArtifacts.push(createGeneratedArtifactRecord(generatedPath));

    for (const { key, unicodeRange } of subsetProfiles) {
      const subsetPath = join(outputDirectory, `${baseName}-${key}.woff2`);
      generateSubset(copiedPath, subsetPath, unicodeRange);
      packagedArtifacts.push(createGeneratedArtifactRecord(subsetPath));
    }
  }

  return packagedArtifacts.sort((left, right) => left.fileName.localeCompare(right.fileName));
}

function walkFontArtifacts(root, current, artifacts) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const entryPath = join(current, entry.name);
    if (entry.isDirectory()) {
      walkFontArtifacts(root, entryPath, artifacts);
      continue;
    }

    if (!fontExtensions.has(extname(entry.name).toLowerCase())) {
      continue;
    }

    artifacts.push({
      path: entryPath,
      fileName: basename(entry.name),
      relativePath: relative(root, entryPath),
      format: extname(entry.name).slice(1).toLowerCase(),
      sizeBytes: statSync(entryPath).size,
      ...inferFontMetadata(entry.name),
    });
  }
}

export function inferFontMetadata(fileName) {
  const normalized = basename(fileName, extname(fileName)).toLowerCase();
  const tokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  const hasToken = (token) => tokens.includes(token) || normalized.includes(token);
  const fontStyle = hasToken('italic') ? 'italic' : 'normal';
  const fontWeight = styleWeightTokens.find(({ token }) => hasToken(token))?.weight ?? 400;
  const subset = [...subsetUnicodeRanges.keys()]
    .sort((left, right) => right.length - left.length)
    .find((token) => normalized.includes(token)) ?? null;
  const unicodeRange = subset ? subsetUnicodeRanges.get(subset) : null;

  return {
    fontStyle,
    fontWeight,
    subset,
    unicodeRange,
  };
}

export function expandCodePointRange(start, end) {
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

export function formatCodePoint(codePoint) {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function toCodePointRangeSummary(codePoints) {
  if (codePoints.length === 0) {
    return [];
  }

  const ranges = [];
  let rangeStart = codePoints[0];
  let previous = codePoints[0];

  for (const codePoint of codePoints.slice(1)) {
    if (codePoint === previous + 1) {
      previous = codePoint;
      continue;
    }

    ranges.push(rangeStart === previous ? formatCodePoint(rangeStart) : `${formatCodePoint(rangeStart)}-${formatCodePoint(previous)}`);
    rangeStart = codePoint;
    previous = codePoint;
  }

  ranges.push(rangeStart === previous ? formatCodePoint(rangeStart) : `${formatCodePoint(rangeStart)}-${formatCodePoint(previous)}`);
  return ranges;
}

export function collectPresentCodePoints(artifacts) {
  return [...new Set(
    artifacts.flatMap(({ subset }) => {
      switch (subset) {
        case 'basic-latin':
          return expandCodePointRange(0x0000, 0x007F);
        case 'latin':
        case 'latin-1':
          return expandCodePointRange(0x0000, 0x00FF);
        case 'latin-ext':
          return expandCodePointRange(0x0100, 0x024F);
        default:
          return [];
      }
    })
  )].sort((left, right) => left - right);
}

const sfntSignatures = ['\x00\x01\x00\x00', 'OTTO', 'true'];

export function parseSfntHeader(buffer) {
  if (buffer.length < 12) {
    return null;
  }

  const tag = buffer.subarray(0, 4).toString('ascii');
  if (!sfntSignatures.includes(tag)) {
    return null;
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const numTables = view.getUint16(4);
  const tables = new Map();

  for (let index = 0; index < numTables; index += 1) {
    const recordOffset = 12 + (index * 16);
    if ((recordOffset + 16) > buffer.length) {
      return null;
    }

    const tableTag = buffer.subarray(recordOffset, recordOffset + 4).toString('ascii');
    tables.set(tableTag, {
      offset: view.getUint32(recordOffset + 8),
      length: view.getUint32(recordOffset + 12),
    });
  }

  return { view, tables };
}

export function inspectVerticalMetrics(artifact) {
  if (!artifact.path || !['ttf', 'otf'].includes(artifact.format)) {
    return null;
  }

  const buffer = readFileSync(artifact.path);
  const header = parseSfntHeader(buffer);
  if (!header) {
    return null;
  }

  const { view, tables } = header;
  const metrics = {};

  const os2 = tables.get('OS/2');
  if (os2 && (os2.offset + 72) <= buffer.length) {
    const off = os2.offset;
    const version = view.getUint16(off);
    metrics.os2Version = version;
    metrics.sTypoAscender = view.getInt16(off + 68);
    metrics.sTypoDescender = view.getInt16(off + 70);
    metrics.sTypoLineGap = view.getInt16(off + 72);
    if ((off + 78) <= buffer.length) {
      metrics.usWinAscent = view.getUint16(off + 74);
      metrics.usWinDescent = view.getUint16(off + 76);
    }
    if (version >= 2 && (off + 90) <= buffer.length) {
      metrics.sxHeight = view.getInt16(off + 86);
      metrics.sCapHeight = view.getInt16(off + 88);
    }
  }

  const hhea = tables.get('hhea');
  if (hhea && (hhea.offset + 10) <= buffer.length) {
    const off = hhea.offset;
    metrics.hheaAscender = view.getInt16(off + 4);
    metrics.hheaDescender = view.getInt16(off + 6);
    metrics.hheaLineGap = view.getInt16(off + 8);
  }

  const head = tables.get('head');
  if (head && (head.offset + 20) <= buffer.length) {
    metrics.unitsPerEm = view.getUint16(head.offset + 18);
  }

  return Object.keys(metrics).length > 0 ? metrics : null;
}

export function inspectArtifactCodePoints(artifact) {
  if (!artifact.path || !['ttf', 'otf'].includes(artifact.format)) {
    return null;
  }

  const buffer = readFileSync(artifact.path);

  if (buffer.length < 12) {
    return null;
  }

  const tag = buffer.subarray(0, 4).toString('ascii');
  if (!['   ', 'OTTO', 'true'].includes(tag)) {
    return null;
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const numTables = view.getUint16(4);
  let cmapOffset = null;

  for (let index = 0; index < numTables; index += 1) {
    const recordOffset = 12 + (index * 16);
    if ((recordOffset + 16) > buffer.length) {
      return null;
    }

    if (buffer.subarray(recordOffset, recordOffset + 4).toString('ascii') !== 'cmap') {
      continue;
    }

    cmapOffset = view.getUint32(recordOffset + 8);
    break;
  }

  if (cmapOffset === null || (cmapOffset + 4) > buffer.length) {
    return null;
  }

  const subtableCount = view.getUint16(cmapOffset + 2);
  const candidates = [];

  for (let index = 0; index < subtableCount; index += 1) {
    const encodingRecordOffset = cmapOffset + 4 + (index * 8);
    if ((encodingRecordOffset + 8) > buffer.length) {
      return null;
    }

    const platformId = view.getUint16(encodingRecordOffset);
    const encodingId = view.getUint16(encodingRecordOffset + 2);
    const subtableOffset = cmapOffset + view.getUint32(encodingRecordOffset + 4);
    if ((subtableOffset + 2) > buffer.length) {
      continue;
    }

    const format = view.getUint16(subtableOffset);
    const priority = getUnicodeCmapPriority(platformId, encodingId, format);
    if (priority === null) {
      continue;
    }

    candidates.push({ priority, subtableOffset, format });
  }

  const selected = candidates.sort((left, right) => left.priority - right.priority)[0];
  if (!selected) {
    return null;
  }

  try {
    switch (selected.format) {
      case 4:
        return parseFormat4CodePoints(view, selected.subtableOffset).sort((left, right) => left - right);
      case 12:
        return parseFormat12CodePoints(view, selected.subtableOffset).sort((left, right) => left - right);
      default:
        return null;
    }
  } catch {
    return null;
  }
}

function getUnicodeCmapPriority(platformId, encodingId, format) {
  if (format === 12) {
    if (platformId === 3 && encodingId === 10) {
      return 0;
    }

    if (platformId === 0) {
      return 1;
    }
  }

  if (format === 4) {
    if (platformId === 3 && encodingId === 1) {
      return 2;
    }

    if (platformId === 0) {
      return 3;
    }
  }

  return null;
}

function parseFormat4CodePoints(view, offset) {
  const length = view.getUint16(offset + 2);
  const segmentCount = view.getUint16(offset + 6) / 2;
  const endCodesOffset = offset + 14;
  const startCodesOffset = endCodesOffset + (segmentCount * 2) + 2;
  const idDeltasOffset = startCodesOffset + (segmentCount * 2);
  const idRangeOffsetsOffset = idDeltasOffset + (segmentCount * 2);

  if ((offset + length) > view.byteLength) {
    throw new Error('Invalid cmap format 4 length');
  }

  const codePoints = [];
  for (let index = 0; index < segmentCount; index += 1) {
    const startCode = view.getUint16(startCodesOffset + (index * 2));
    const endCode = view.getUint16(endCodesOffset + (index * 2));
    const idDelta = view.getInt16(idDeltasOffset + (index * 2));
    const idRangeOffsetAddress = idRangeOffsetsOffset + (index * 2);
    const idRangeOffset = view.getUint16(idRangeOffsetAddress);

    if (startCode === 0xFFFF && endCode === 0xFFFF) {
      continue;
    }

    for (let codePoint = startCode; codePoint <= endCode; codePoint += 1) {
      if (idRangeOffset === 0) {
        if (((codePoint + idDelta) & 0xFFFF) !== 0) {
          codePoints.push(codePoint);
        }

        continue;
      }

      const glyphIndexAddress = idRangeOffsetAddress + idRangeOffset + ((codePoint - startCode) * 2);
      if ((glyphIndexAddress + 2) > (offset + length)) {
        throw new Error('Invalid cmap format 4 glyph index address');
      }

      const glyphIndex = view.getUint16(glyphIndexAddress);
      if (glyphIndex === 0) {
        continue;
      }

      if (((glyphIndex + idDelta) & 0xFFFF) !== 0) {
        codePoints.push(codePoint);
      }
    }
  }

  return [...new Set(codePoints)];
}

function parseFormat12CodePoints(view, offset) {
  const length = view.getUint32(offset + 4);
  const groupCount = view.getUint32(offset + 12);
  const groupsOffset = offset + 16;

  if ((offset + length) > view.byteLength) {
    throw new Error('Invalid cmap format 12 length');
  }

  const codePoints = [];
  for (let index = 0; index < groupCount; index += 1) {
    const groupOffset = groupsOffset + (index * 12);
    const startCode = view.getUint32(groupOffset);
    const endCode = view.getUint32(groupOffset + 4);
    for (let codePoint = startCode; codePoint <= endCode; codePoint += 1) {
      codePoints.push(codePoint);
    }
  }

  return [...new Set(codePoints)];
}

export function chooseRecommendedPreload(artifacts) {
  return artifacts
    .filter(({ format }) => format === 'woff2')
    .sort((left, right) => {
      const score = (artifact) => [
        artifact.fontStyle === 'normal' ? 0 : 1,
        artifact.fontWeight === 400 ? 0 : 1,
        artifact.subset === 'latin' || artifact.subset === 'basic-latin' ? 0 : 1,
        artifact.fileName,
      ];

      return score(left).join(':').localeCompare(score(right).join(':'));
    })[0] ?? null;
}

export function createFontFaceCss(artifacts) {
  const helperCss = [
    '.kognabo-font {',
    '  font-family: "Kognabo Font", ui-sans-serif, system-ui, sans-serif;',
    '}',
    ...openTypeFeatureHelpers.flatMap(({ cssClass, cssDeclaration, cssFallback }) => [
      `.${cssClass} {`,
      `  ${cssDeclaration}`,
      `  ${cssFallback}`,
      '}',
    ]),
  ].join('\n');

  if (artifacts.length === 0) {
    return `/* Font artifacts will be added here once generated. */\n\n${helperCss}\n`;
  }

  const recommendedPreload = chooseRecommendedPreload(artifacts);
  const fontFaceCss = artifacts
    .map(
      ({ fileName, format, fontStyle, fontWeight, unicodeRange }) => `@font-face {\n  font-family: "Kognabo Font";\n  src: url("./fonts/${fileName}") format("${toCssFormat(format)}");\n  font-style: ${fontStyle};\n  font-weight: ${fontWeight};\n  font-display: swap;${unicodeRange ? `\n  unicode-range: ${unicodeRange};` : ''}\n}\n${recommendedPreload?.fileName === fileName ? `/* Preload recommendation: preload ./fonts/${fileName} first; defer other faces until needed. */` : ''}`
    )
    .join('\n\n');

  return `${fontFaceCss}\n\n${helperCss}\n`;
}

export function toCssFormat(format) {
  switch (format) {
    case 'woff2':
      return 'woff2';
    case 'woff':
      return 'woff';
    case 'otf':
      return 'opentype';
    case 'ttf':
      return 'truetype';
    default:
      return format;
  }
}

export function createFontManifest(artifacts, packageMetadata = packageJson) {
  const recommendedPreload = chooseRecommendedPreload(artifacts);

  return {
    name: packageMetadata.name,
    version: packageMetadata.version,
    description: packageMetadata.description,
    artifactCount: artifacts.length,
    totalSizeBytes: artifacts.reduce((total, artifact) => total + artifact.sizeBytes, 0),
    preload: recommendedPreload
      ? {
          fileName: recommendedPreload.fileName,
          packagePath: `dist/fonts/${recommendedPreload.fileName}`,
          reason: 'Preload the regular WOFF2 web face first and lazy-load the rest.',
        }
      : null,
    missingGlyph: missingGlyphSpecimen,
    artifacts: artifacts.map(({ fileName, relativePath, format, sizeBytes }) => ({
      fileName,
      relativePath,
      format,
      sizeBytes,
      packagePath: `dist/fonts/${fileName}`,
      fontStyle: inferFontMetadata(fileName).fontStyle,
      fontWeight: inferFontMetadata(fileName).fontWeight,
      unicodeRange: inferFontMetadata(fileName).unicodeRange,
    })),
  };
}

export function createVerticalMetricsManifest(artifacts, packageMetadata = packageJson) {
  const inspected = artifacts
    .map((artifact) => ({ artifact, metrics: inspectVerticalMetrics(artifact) }))
    .filter(({ metrics }) => metrics !== null);

  if (inspected.length === 0) {
    return {
      packageName: packageMetadata.name,
      packageVersion: packageMetadata.version,
      status: 'pending-font-binaries',
      notes: 'No inspectable sfnt binaries found. Vertical metrics will be reported once font binaries are available.',
      artifacts: [],
      consistency: null,
    };
  }

  const referenceMetrics = inspected[0].metrics;
  const sharedKeys = ['unitsPerEm', 'sTypoAscender', 'sTypoDescender', 'sTypoLineGap', 'usWinAscent', 'usWinDescent', 'hheaAscender', 'hheaDescender', 'hheaLineGap', 'sxHeight', 'sCapHeight'];
  const mismatches = [];

  for (const key of sharedKeys) {
    if (!(key in referenceMetrics)) {
      continue;
    }

    for (const { artifact, metrics } of inspected.slice(1)) {
      if (metrics[key] !== referenceMetrics[key]) {
        mismatches.push({
          field: key,
          expected: referenceMetrics[key],
          actual: metrics[key],
          referenceFile: inspected[0].artifact.fileName,
          mismatchFile: artifact.fileName,
        });
      }
    }
  }

  return {
    packageName: packageMetadata.name,
    packageVersion: packageMetadata.version,
    status: mismatches.length === 0 ? 'consistent' : 'mismatched',
    notes: mismatches.length === 0
      ? 'All inspectable font artifacts share identical vertical metrics.'
      : `${mismatches.length} vertical metric mismatch(es) found across font styles.`,
    artifacts: inspected.map(({ artifact, metrics }) => ({
      fileName: artifact.fileName,
      ...metrics,
    })),
    consistency: {
      referenceFile: inspected[0].artifact.fileName,
      mismatches,
    },
  };
}

export function createOpenTypeFeatureManifest(packageMetadata = packageJson) {
  return {
    packageName: packageMetadata.name,
    packageVersion: packageMetadata.version,
    generatedAtPurpose: 'Machine-readable helper manifest for OpenType feature evaluation.',
    features: openTypeFeatureHelpers.map((feature) => ({
      ...feature,
      advertised: feature.status === 'implemented',
      notes: feature.status === 'implemented'
        ? (feature.comparisonGroup
          ? `Implemented in font binary. comparisonGroup links enable/disable showcase helpers for the same OpenType tag.`
          : 'Implemented in font binary.')
        : (feature.comparisonGroup
          ? 'Helper scaffold only. Validate generated binaries before claiming support. comparisonGroup links enable/disable showcase helpers for the same OpenType tag.'
          : 'Helper scaffold only. Validate generated binaries before claiming support.'),
    })),
  };
}

export function createUnicodeCoverageManifest(artifacts, packageMetadata = packageJson) {
  const inspectedArtifacts = artifacts
    .map((artifact) => ({ artifact, codePoints: inspectArtifactCodePoints(artifact) }))
    .filter(({ codePoints }) => codePoints !== null);
  const inferredArtifacts = artifacts.filter((artifact) => !inspectedArtifacts.some(({ artifact: inspected }) => inspected.path === artifact.path));
  const presentCodePoints = [...new Set([
    ...inspectedArtifacts.flatMap(({ codePoints }) => codePoints),
    ...collectPresentCodePoints(inferredArtifacts),
  ])].sort((left, right) => left - right);
  const missingRequiredCodePoints = requiredCoverageCodePoints.filter((codePoint) => !presentCodePoints.includes(codePoint));
  const subsets = [...new Map(
    artifacts
      .filter(({ subset, unicodeRange }) => subset && unicodeRange)
      .map((artifact) => [artifact.subset, {
        subset: artifact.subset,
        unicodeRange: artifact.unicodeRange,
        artifactFiles: [],
      }])
  ).values()].map((entry) => ({
    ...entry,
    artifactFiles: artifacts
      .filter(({ subset, unicodeRange }) => subset === entry.subset && unicodeRange === entry.unicodeRange)
      .map(({ fileName }) => fileName),
  }));

  return {
    packageName: packageMetadata.name,
    packageVersion: packageMetadata.version,
    generatedAtPurpose: inspectedArtifacts.length > 0
      ? 'Unicode coverage report for packaged font artifacts using glyph inspection when possible.'
      : 'Filename-derived Unicode coverage report for packaged font artifacts.',
    coverageStatus: inspectedArtifacts.length > 0
      ? inferredArtifacts.length > 0 ? 'mixed-source' : 'glyph-inspected'
      : subsets.length > 0 ? 'filename-derived' : 'pending-font-binaries',
    notes: inspectedArtifacts.length > 0
      ? inferredArtifacts.length > 0
        ? 'Coverage combines glyph inspection from inspectable sfnt binaries and filename-derived fallback for remaining artifacts.'
        : 'Coverage is derived from glyph inspection of packaged sfnt binaries.'
      : subsets.length > 0
        ? 'Coverage is inferred from artifact naming until glyph-level inspection is available.'
        : 'No subset-tagged font artifacts are packaged yet, so glyph presence remains pending.',
    requiredCoverage: {
      totalCodePointCount: requiredCoverageCodePoints.length,
      groups: requiredCoverageGroups.map(({ slug, label, reason, codePoints }) => ({
        slug,
        label,
        reason,
        codePointCount: codePoints.length,
        ranges: toCodePointRangeSummary(codePoints),
      })),
    },
    inspectionSummary: {
      glyphInspectedArtifactCount: inspectedArtifacts.length,
      filenameDerivedArtifactCount: inferredArtifacts.length,
      glyphInspectedArtifacts: inspectedArtifacts.map(({ artifact }) => artifact.fileName),
      filenameDerivedArtifacts: inferredArtifacts.map(({ fileName }) => fileName),
    },
    presentCodePoints: presentCodePoints.map(formatCodePoint),
    missingRequiredCodePoints: missingRequiredCodePoints.map(formatCodePoint),
    subsets,
  };
}

export function main({
  rootDirectory = repoRoot,
  packageMetadata = packageJson,
  writeFile = writeFileSync,
  removePath = rmSync,
  ensureDirectory = mkdirSync,
  copyPath = cpSync,
  generateWoff2 = generateWoff2FromSfnt,
  generateSubset = subsetFontFromSfnt,
  stampVersion = stampFontVersion,
  stampLicensing = stampOs2Licensing,
  licensingPolicy = os2LicensingPolicy,
  stampNaming = stampNamingMetadata,
  naming = namingPolicy,
} = {}) {
  const artifacts = collectFontArtifacts(rootDirectory);
  const {
    distDir,
    distFontsDir,
    distFontCss,
    distManifest,
    distFeatureManifest,
    distCoverageManifest,
    distVerticalMetrics,
  } = getPackagePaths(rootDirectory);

  removePath(distDir, { recursive: true, force: true });
  ensureDirectory(distFontsDir, { recursive: true });

  const packagedArtifacts = preparePackagedArtifacts({
    artifacts,
    outputDirectory: distFontsDir,
    copyPath,
    generateWoff2,
    generateSubset,
    version: packageMetadata.version,
    stampVersion,
    stampLicensing,
    licensingPolicy,
    packageMetadata,
    stampNaming,
    naming,
  });

  writeFile(distFontCss, createFontFaceCss(packagedArtifacts));
  writeFile(
    distManifest,
    `${JSON.stringify(createFontManifest(packagedArtifacts, packageMetadata), null, 2)}\n`
  );
  writeFile(
    distFeatureManifest,
    `${JSON.stringify(createOpenTypeFeatureManifest(packageMetadata), null, 2)}\n`
  );
  writeFile(
    distCoverageManifest,
    `${JSON.stringify(createUnicodeCoverageManifest(packagedArtifacts, packageMetadata), null, 2)}\n`
  );
  writeFile(
    distVerticalMetrics,
    `${JSON.stringify(createVerticalMetricsManifest(packagedArtifacts, packageMetadata), null, 2)}\n`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
