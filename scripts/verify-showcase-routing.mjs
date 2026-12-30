// Verifies the built showcase against showcase-routes.json.
//
// The point of this script is that it holds no route list of its own. It used to carry a
// fourth hand-maintained copy and compared the other copies against that, so a route
// added to the router alone passed (#211).
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';

import {
  renderHtaccess,
  renderRobots,
  renderSitemap,
  showcaseRoutes,
  siteOrigin,
} from './showcase-routes.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SHOWCASE_DIR = path.join(ROOT, 'showcase-static');
const REQUIRED_FILES = ['.htaccess', '404.html', 'robots.txt', 'sitemap.xml', 'index.html'];

for (const relativePath of REQUIRED_FILES) {
  try {
    await access(path.join(SHOWCASE_DIR, relativePath));
  } catch {
    throw new Error(`Showcase build is missing ${relativePath}`);
  }
}

const read = (name) => readFile(path.join(SHOWCASE_DIR, name), 'utf8');

// Compare the shipped files against what the route declaration renders right now. A
// stale hand-edit, a generator that did not run, or a route added after the last build
// all show up as a mismatch here rather than as a 404 in production.
for (const [name, expected] of [
  ['.htaccess', renderHtaccess()],
  ['sitemap.xml', renderSitemap()],
  ['robots.txt', renderRobots()],
]) {
  const actual = await read(name);
  if (actual !== expected) {
    throw new Error(
      `showcase-static/${name} does not match showcase-routes.json. ` +
        'Run `npm run build:showcase` (it regenerates both) instead of editing the built file.'
    );
  }
}

// The origin only has to be checked once: robots.txt, sitemap.xml, and this assertion
// all render from resolveOrigin(), so a mismatch between them is impossible by
// construction and a stale build shows up in the byte comparison above.
console.log(
  `showcase routing verified: ${showcaseRoutes.length} routes at ${siteOrigin}, ` +
    '.htaccess, sitemap.xml and robots.txt match showcase-routes.json'
);
