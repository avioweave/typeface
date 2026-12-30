import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import packageJson from '../package.json' with { type: 'json' };

const rootDirectory = resolve(import.meta.dirname, '..');

export function createBuildManifest({ commit, ref, runId, runNumber }, packageMetadata = packageJson) {
  return {
    commit,
    ref,
    runId,
    runNumber,
    version: packageMetadata.version,
  };
}

export async function writeBuildManifest(outputPath, context, packageMetadata = packageJson) {
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(
    outputPath,
    `${JSON.stringify(createBuildManifest(context, packageMetadata), null, 2)}\n`
  );
}

export async function main(env = process.env) {
  const outputPath = resolve(rootDirectory, env.DEPLOY_BUILD_PATH || 'showcase-static', 'build.json');
  await writeBuildManifest(outputPath, {
    commit: env.GITHUB_SHA || '',
    ref: env.GITHUB_REF_NAME || '',
    runId: env.GITHUB_RUN_ID || '',
    runNumber: env.GITHUB_RUN_NUMBER || '',
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
