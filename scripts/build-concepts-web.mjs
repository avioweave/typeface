// Build concepts/*.ttf into web fonts under dist/concepts/ so the showcase can load them.
// Input:  concepts/*.ttf
// Output: dist/concepts/<name>.woff2, <name>.woff, <name>.ttf
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const converter = join(repoRoot, 'scripts', 'python', 'ttf-to-web.py');

export function collectConceptFonts(rootDirectory = repoRoot) {
  const conceptsDir = join(rootDirectory, 'concepts');
  if (!existsSync(conceptsDir)) return [];
  return readdirSync(conceptsDir)
    .filter((file) => extname(file).toLowerCase() === '.ttf')
    .sort()
    .map((file) => join(conceptsDir, file));
}

export function main({
  rootDirectory = repoRoot,
  execute = execFileSync,
  copy = copyFileSync,
  ensureDirectory = mkdirSync,
} = {}) {
  const sources = collectConceptFonts(rootDirectory);
  if (sources.length === 0) {
    console.log('no concept fonts found; nothing to build');
    return [];
  }

  const outDir = join(rootDirectory, 'dist', 'concepts');
  ensureDirectory(outDir, { recursive: true });

  const built = [];
  for (const source of sources) {
    const stem = basename(source, extname(source));
    for (const flavor of ['woff2', 'woff']) {
      const output = join(outDir, `${stem}.${flavor}`);
      execute('python3', [converter, source, output, '--format', flavor], { stdio: 'inherit' });
      built.push(output);
    }
    const ttfCopy = join(outDir, `${stem}.ttf`);
    copy(source, ttfCopy);
    built.push(ttfCopy);
  }
  return built;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
