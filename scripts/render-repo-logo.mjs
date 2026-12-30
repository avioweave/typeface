import {
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  copyFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';

export const repoRoot = resolve(import.meta.dirname, '..');

export const pythonDir = resolve(import.meta.dirname, 'python');

export const sourceSvg = resolve(repoRoot, 'repo/repo-logo.svg');
export const outputPng = resolve(repoRoot, 'repo/repo-logo.png');
export const outputMaskedPng = resolve(repoRoot, 'repo/repo-logo-masked.png');

export const packageJsonPath = resolve(repoRoot, 'package.json');
export const faviconSvg = resolve(repoRoot, 'dev/favicon.svg');
export const ogImage = resolve(repoRoot, 'dev/public/og-image.png');
export const ogImageRepoReadme = resolve(repoRoot, 'repo/og-image.png');
export const faviconIco = resolve(repoRoot, 'dev/public/favicon.ico');
export const appleTouchIcon = resolve(
  repoRoot,
  'dev/public/apple-touch-icon.png'
);

export const rasterSize = 1024;
// Cropped from each edge of the .ico so the mark reads at 16px.
export const faviconIcoTrim = 0.05;
export const size = 256;

export const ogWidth = 1200;
export const ogHeight = 630;
export const ogRepoReadme = 0.5;

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const runCapture = (command, args, options = {}) => {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    ...options,
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    const details = [result.stdout, result.stderr]
      .filter(Boolean)
      .join('\n')
      .trim();

    throw new Error(
      details || `${command} exited with status ${result.status ?? 'unknown'}`
    );
  }

  return result.stdout.trim();
};

const run = (command, args, options = {}) => {
  runCapture(command, args, options);
};

const exists = (path) => {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
};

export const appendEnvPath = (current, value) => {
  if (!value) return current;
  if (!current) return value;

  const parts = current.split(':');

  return parts.includes(value) ? current : `${value}:${current}`;
};

export function applyBrewPrefixesToEnv(env, cairoPrefix, libffiPrefix) {
  return {
    ...env,

    DYLD_FALLBACK_LIBRARY_PATH: appendEnvPath(
      appendEnvPath(env.DYLD_FALLBACK_LIBRARY_PATH, `${cairoPrefix}/lib`),
      `${libffiPrefix}/lib`
    ),

    PKG_CONFIG_PATH: appendEnvPath(
      appendEnvPath(env.PKG_CONFIG_PATH, `${cairoPrefix}/lib/pkgconfig`),
      `${libffiPrefix}/lib/pkgconfig`
    ),
  };
}

export const buildPythonEnv = () => {
  let env = { ...process.env };

  try {
    const cairoPrefix = runCapture('brew', ['--prefix', 'cairo']);

    const libffiPrefix = runCapture('brew', ['--prefix', 'libffi']);

    env = applyBrewPrefixesToEnv(env, cairoPrefix, libffiPrefix);
  } catch {
    // Keep the existing environment if Homebrew is unavailable.
  }

  return env;
};

export function runPython(script, args = [], pythonEnv = process.env) {
  run('python3', [resolve(pythonDir, script), ...args.map(String)], {
    env: pythonEnv,
  });
}

export function checkPythonDependencies(pythonEnv) {
  runPython('check-dependencies.py', [], pythonEnv);
}

export function checkCairoRuntime(pythonEnv) {
  runPython('check-cairo-runtime.py', [], pythonEnv);
}

export function rasterizeSvg(pythonEnv) {
  runPython(
    'rasterize-svg.py',
    [sourceSvg, outputPng, rasterSize, rasterSize],
    pythonEnv
  );
}

export function normalizeAndMask(pythonEnv) {
  runPython(
    'normalize-and-mask.py',
    [outputPng, outputMaskedPng, rasterSize, size],
    pythonEnv
  );
}
/*
 * Storybook and browsers only render one `<link rel="icon">`, and not every
 * browser draws SVG favicons, so ship raster fallbacks beside the SVG.
 */
export function renderFavicons(pythonEnv) {
  runPython(
    'render-favicons.py',
    [sourceSvg, faviconIco, appleTouchIcon, faviconIcoTrim],
    pythonEnv
  );
}

export function copyFavicon({
  copyFile = copyFileSync,
  ensureDirectory = mkdirSync,
} = {}) {
  ensureDirectory(dirname(faviconSvg), {
    recursive: true,
  });

  copyFile(sourceSvg, faviconSvg);
}
export function readPackageMetadata() {
  const json = JSON.parse(readFileSync(packageJsonPath, 'utf8'));

  return {
    name: json.name ?? '',
    description: json.description ?? '',
  };
}

export function generateOgImage(pythonEnv, metadata = readPackageMetadata()) {
  runPython(
    'generate-og-image.py',
    [
      sourceSvg,
      ogImage,
      metadata.name,
      metadata.description,
      ogWidth,
      ogHeight,
    ],
    pythonEnv
  );
}

export function resizeImage(source, output, width, height, pythonEnv) {
  runPython('resize-image.py', [source, output, width, height], pythonEnv);
}

/*
 * Rendered at the full OG size and then scaled down, so the README image keeps
 * the same layout and text proportions as the full-size card instead of
 * re-flowing type at half the canvas size.
 */
export function generateOgImageRepoReadme(
  pythonEnv,
  metadata = readPackageMetadata()
) {
  runPython(
    'generate-og-image.py',
    [
      sourceSvg,
      ogImageRepoReadme,
      metadata.name,
      metadata.description,
      ogWidth,
      ogHeight,
    ],
    pythonEnv
  );

  resizeImage(
    ogImageRepoReadme,
    ogImageRepoReadme,
    Math.round(ogWidth * ogRepoReadme),
    Math.round(ogHeight * ogRepoReadme),
    pythonEnv
  );
}

export function main({
  buildEnv = buildPythonEnv,
  pathExists = exists,
  ensureDirectory = mkdirSync,
  removeFile = rmSync,
  checkDependencies = checkPythonDependencies,
  checkRuntime = checkCairoRuntime,
  rasterize = rasterizeSvg,
  maskImage = normalizeAndMask,
  copyFavIcon = copyFavicon,
  createFavicons = renderFavicons,
  createOgImage = generateOgImage,
  createOgImageRepoReadme = generateOgImageRepoReadme,
  readMetadata = readPackageMetadata,
  log = console.log,
} = {}) {
  const pythonEnv = buildEnv();

  if (!pathExists(sourceSvg)) {
    fail(`Missing source logo: ${sourceSvg}`);
  }

  if (!pathExists(packageJsonPath)) {
    fail(`Missing package.json: ${packageJsonPath}`);
  }

  checkDependencies(pythonEnv);
  checkRuntime(pythonEnv);

  ensureDirectory(dirname(outputPng), {
    recursive: true,
  });

  ensureDirectory(dirname(faviconSvg), {
    recursive: true,
  });

  ensureDirectory(dirname(ogImage), {
    recursive: true,
  });

  removeFile(outputPng, {
    force: true,
  });

  removeFile(outputMaskedPng, {
    force: true,
  });

  removeFile(ogImage, {
    force: true,
  });

  removeFile(ogImageRepoReadme, {
    force: true,
  });

  rasterize(pythonEnv);
  log(`Wrote ${outputPng}`);

  maskImage(pythonEnv);
  log(`Wrote ${outputMaskedPng}`);

  copyFavIcon();
  log(`Wrote ${faviconSvg}`);

  createFavicons(pythonEnv);
  log(`Wrote ${faviconIco}`);
  log(`Wrote ${appleTouchIcon}`);

  const metadata = readMetadata();

  createOgImage(pythonEnv, metadata);
  log(`Wrote ${ogImage}`);

  createOgImageRepoReadme(pythonEnv, metadata);
  log(`Wrote ${ogImageRepoReadme}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    main();
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
