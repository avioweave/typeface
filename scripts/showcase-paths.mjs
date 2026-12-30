import { resolve } from 'node:path';

const repoRoot = resolve(import.meta.dirname, '..');

export function getShowcasePaths(rootDirectory = repoRoot) {
  const showcaseDir = resolve(rootDirectory, 'showcase-static');

  return {
    showcaseDir,
    showcaseIndex: resolve(showcaseDir, 'index.html'),
    showcaseBuildManifest: resolve(showcaseDir, 'build.json'),
    distDir: resolve(rootDirectory, 'dist'),
  };
}
