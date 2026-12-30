// Writes the route-derived routing assets into the built showcase.
//
// These files used to be checked in under dev/public/ with the route list typed out by
// hand. They are emitted here instead so showcase-routes.json is the only place a route
// is declared (#211).
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { renderHtaccess, renderRobots, renderSitemap } from './showcase-routes.mjs';

// Resolved here rather than imported from build-showcase.mjs: #207 deletes that module,
// and this generator has no other reason to depend on it.
export const showcaseDir = resolve(import.meta.dirname, '..', 'showcase-static');

export function generateShowcaseRouting(outputDirectory = showcaseDir) {
  const files = [
    ['.htaccess', renderHtaccess()],
    ['sitemap.xml', renderSitemap()],
    // robots.txt is emitted rather than copied from dev/public/ so it cannot disagree
    // with the sitemap about which origin this build is for (#213).
    ['robots.txt', renderRobots()],
  ];

  for (const [name, contents] of files) {
    writeFileSync(join(outputDirectory, name), contents);
  }

  return files.map(([name]) => name);
}

if (process.argv[1] === import.meta.filename) {
  const written = generateShowcaseRouting();
  console.log(`showcase routing assets generated: ${written.join(', ')}`);
}
