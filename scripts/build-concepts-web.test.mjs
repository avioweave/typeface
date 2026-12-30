import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { collectConceptFonts, main } from './build-concepts-web.mjs';

const fixture = () => mkdtempSync(join(tmpdir(), 'kognabo-concepts-'));

test('collectConceptFonts returns sorted TTF sources and ignores other files', () => {
  const root = fixture();
  try {
    const concepts = join(root, 'concepts');
    mkdirSync(concepts);
    for (const name of ['Zulu.ttf', 'alpha.TTF', 'notes.txt']) {
      writeFileSync(join(concepts, name), 'fixture');
    }
    assert.deepEqual(collectConceptFonts(root), [
      join(concepts, 'Zulu.ttf'),
      join(concepts, 'alpha.TTF'),
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('collectConceptFonts returns no sources when concepts is absent', () => {
  const root = fixture();
  try {
    assert.deepEqual(collectConceptFonts(root), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('main converts each source to web formats and stages its TTF', () => {
  const root = fixture();
  const source = join(root, 'concepts', 'Demo.ttf');
  const commands = [];
  const copies = [];
  const made = [];
  try {
    mkdirSync(join(root, 'concepts'), { recursive: true });
    writeFileSync(source, 'fixture');
    const built = main({
      rootDirectory: root,
      execute: (command, args, options) => commands.push({ command, args, options }),
      copy: (from, to) => copies.push({ from, to }),
      ensureDirectory: (dir, options) => made.push({ dir, options }),
    });
    const out = join(root, 'dist', 'concepts');
    assert.deepEqual(built, [join(out, 'Demo.woff2'), join(out, 'Demo.woff'), join(out, 'Demo.ttf')]);
    assert.deepEqual(made, [{ dir: out, options: { recursive: true } }]);
    assert.deepEqual(commands.map(({ command, args }) => [command, args.at(-1)]), [['python3', 'woff2'], ['python3', 'woff']]);
    assert.deepEqual(copies, [{ from: source, to: join(out, 'Demo.ttf') }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
