import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import packageJson from '../package.json' with { type: 'json' };
import { createBuildManifest, writeBuildManifest } from './write-build-manifest.mjs';

const context = {
  commit: 'a'.repeat(40),
  ref: 'develop',
  runId: '123',
  runNumber: '45',
};

test('build manifest derives its version from package metadata', () => {
  const manifest = createBuildManifest(context, { version: '7.8.9' });
  assert.deepEqual(manifest, { ...context, version: '7.8.9' });
});

test('written build manifest includes the root package version', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'font-build-manifest-'));
  const outputPath = join(directory, 'nested', 'build.json');

  await writeBuildManifest(outputPath, context);

  assert.deepEqual(JSON.parse(await readFile(outputPath, 'utf8')), {
    ...context,
    version: packageJson.version,
  });
});
