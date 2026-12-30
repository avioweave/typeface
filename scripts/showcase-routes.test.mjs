import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import {
  assertRoutesAreWellFormed,
  pageModuleFor,
  renderHtaccess,
  renderRobots,
  renderSitemap,
  resolveOrigin,
  showcaseGroups,
  showcaseRoutes,
  siteOrigin,
  sitemapLocations,
} from './showcase-routes.mjs';

const repoRoot = resolve(import.meta.dirname, '..');
const appSource = readFileSync(resolve(repoRoot, 'dev/src/app.tsx'), 'utf8');

test('route declarations are well formed', () => {
  assert.doesNotThrow(() => assertRoutesAreWellFormed());
  assert.ok(showcaseRoutes.length > 0);
  assert.ok(showcaseGroups.length > 0);
});

test('rejects a path that would leak into the rewrite alternation', () => {
  for (const bad of ['compare|preview', 'compare.html', '/compare', 'Compare', 'compare/sub']) {
    assert.throws(
      () => assertRoutesAreWellFormed([{ path: bad, groupId: showcaseGroups[0].id }]),
      /must be lowercase slug segments/,
      `expected "${bad}" to be rejected`
    );
  }
});

test('rejects duplicate paths and unknown groups', () => {
  const group = showcaseGroups[0].id;
  assert.throws(
    () => assertRoutesAreWellFormed([{ path: 'compare', groupId: group }, { path: 'compare', groupId: group }]),
    /Duplicate route path/
  );
  assert.throws(
    () => assertRoutesAreWellFormed([{ path: 'compare', groupId: 'not-a-group' }]),
    /unknown group/
  );
});

// This is the check #211 was actually about: app.tsx is the one consumer that cannot be
// generated (Vite needs literal import specifiers to split the chunks), so it is the one
// place a route can go missing without anything noticing.
test('every declared route has a page module and a loader in app.tsx', () => {
  for (const route of showcaseRoutes) {
    const modulePath = pageModuleFor(route.path);
    assert.ok(
      existsSync(resolve(repoRoot, 'dev/src', modulePath.replace('./', ''))),
      `route "${route.path}" has no page module at dev/src/${modulePath.replace('./', '')}`
    );
    assert.ok(
      appSource.includes(`import('${modulePath}')`),
      `app.tsx has no PAGE_LOADERS entry importing ${modulePath} for route "${route.path}"`
    );
  }
});

test('app.tsx loads no page that is not a declared route', () => {
  const imported = [...appSource.matchAll(/import\('\.\/pages\/([a-z0-9-]+)-page\.tsx'\)/g)].map(
    ([, name]) => name
  );
  const declared = new Set([...showcaseRoutes.map((route) => route.path), 'home']);
  for (const name of imported) {
    assert.ok(
      declared.has(name),
      `app.tsx loads ./pages/${name}-page.tsx but showcase-routes.json declares no "${name}" route`
    );
  }
});

test('sitemap covers the app root plus every route exactly once', () => {
  const locations = sitemapLocations();
  assert.equal(locations.length, showcaseRoutes.length + 1);
  assert.equal(new Set(locations).size, locations.length);
  assert.equal(locations[0], `${siteOrigin}/`);
  for (const route of showcaseRoutes) {
    assert.ok(locations.includes(`${siteOrigin}/${route.path}`));
  }
});

test('generated .htaccess rewrites every route and guards real files first', () => {
  const htaccess = renderHtaccess();
  const alternation = htaccess.match(/RewriteRule \^\(([^)]+)\)\/\?\$ \/index\.html \[L\]/);
  assert.ok(alternation, '.htaccess has no SPA route rewrite');
  assert.deepEqual(
    alternation[1].split('|'),
    showcaseRoutes.map((route) => route.path)
  );

  const fileGuard = htaccess.indexOf('RewriteCond %{REQUEST_FILENAME} -f');
  const routeRule = htaccess.indexOf('/index.html [L]');
  assert.ok(fileGuard !== -1 && fileGuard < routeRule, 'real-file guard must precede the SPA rewrite');
  assert.ok(htaccess.includes('ErrorDocument 404 /404.html'));
  assert.ok(htaccess.trimEnd().endsWith('</IfModule>'));
});

test('a new route flows into both generated assets without touching them', () => {
  const grown = [
    ...showcaseRoutes,
    { path: 'kerning-pairs', groupId: showcaseGroups[0].id, title: 'Kerning Pairs' },
  ];
  assert.ok(renderHtaccess(grown).includes('|kerning-pairs)/?$'));
  assert.ok(renderSitemap(grown).includes(`${siteOrigin}/kerning-pairs</loc>`));
});

test('robots.txt advertises the same origin the sitemap uses, at any origin', () => {
  for (const origin of [siteOrigin, 'https://staging.example.test', 'http://localhost:4173']) {
    assert.ok(renderRobots(origin).includes(`Sitemap: ${origin}/sitemap.xml`));
    assert.ok(renderSitemap(showcaseRoutes, origin).includes(`<loc>${origin}/</loc>`));
  }
});

// robots.txt is no longer checked in — dev/public/ holding a copy would put the origin
// back in two places, which is the whole of #213.
test('robots.txt is not checked in under dev/public', () => {
  assert.equal(existsSync(resolve(repoRoot, 'dev/public/robots.txt')), false);
});

test('origin defaults to showcase-routes.json and deploy env overrides it', () => {
  const declared = JSON.parse(
    readFileSync(resolve(repoRoot, 'showcase-routes.json'), 'utf8')
  ).origin;

  assert.equal(resolveOrigin({}), declared);
  // deploy.yml computes DEPLOY_URL as `vars.SHOWCASE_DEPLOY_URL || vars.DEPLOY_URL`,
  // which is the empty string when neither repo variable is set. That has to fall back
  // to the declared origin, not fail the build.
  assert.equal(resolveOrigin({ SHOWCASE_DEPLOY_URL: '', DEPLOY_URL: '' }), declared);
  assert.equal(resolveOrigin({ DEPLOY_URL: 'https://staging.example.test' }), 'https://staging.example.test');
  // deploy.yml sets DEPLOY_URL from vars.SHOWCASE_DEPLOY_URL || vars.DEPLOY_URL, but a
  // direct SHOWCASE_DEPLOY_URL in the environment has to win the same way.
  assert.equal(
    resolveOrigin({ SHOWCASE_DEPLOY_URL: 'https://a.example.test', DEPLOY_URL: 'https://b.example.test' }),
    'https://a.example.test'
  );
});

test('origin is normalised so callers can concatenate "/path" unconditionally', () => {
  assert.equal(resolveOrigin({ DEPLOY_URL: 'https://example.test/' }), 'https://example.test');
  assert.equal(resolveOrigin({ DEPLOY_URL: 'https://example.test///' }), 'https://example.test');
  assert.equal(resolveOrigin({ DEPLOY_URL: 'https://example.test/preview/' }), 'https://example.test/preview');
  assert.equal(resolveOrigin({ DEPLOY_URL: 'https://example.test:8443' }), 'https://example.test:8443');
  // No double slash, and the sitemap still leads with the app root.
  const locations = sitemapLocations(showcaseRoutes, resolveOrigin({ DEPLOY_URL: 'https://example.test/' }));
  assert.equal(locations[0], 'https://example.test/');
  assert.ok(!locations.slice(1).some((location) => location.includes('//', 'https://'.length)));
});

test('rejects an origin that would corrupt the sitemap or robots.txt', () => {
  for (const [bad, pattern] of [
    ['font.kognabo.com', /is not a URL/],
    ['ftp://font.kognabo.com', /must be http or https/],
    ['https://font.kognabo.com/?preview=1', /query or fragment/],
    ['https://font.kognabo.com/#top', /query or fragment/],
    ['https://font.kognabo.com/a&b', /need escaping/],
  ]) {
    assert.throws(() => resolveOrigin({ DEPLOY_URL: bad }), pattern, `expected "${bad}" to be rejected`);
  }
});

test('names the variable that carried a bad origin', () => {
  assert.throws(() => resolveOrigin({ SHOWCASE_DEPLOY_URL: 'nope' }), /SHOWCASE_DEPLOY_URL/);
  assert.throws(() => resolveOrigin({ DEPLOY_URL: 'nope' }), /DEPLOY_URL/);
});
