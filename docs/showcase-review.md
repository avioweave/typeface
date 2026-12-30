# Showcase review fixtures

Use the generated showcase as the baseline review surface for issue #22 and issue #23.

## Raster review

Check these fixed text sizes from packaged binaries:

- 10 px
- 11 px
- 12 px
- 14 px
- 16 px
- 18 px
- 24 px
- 32 px

Focus on ambiguous strings such as `I l 1`, `O 0`, `rn m`, `S 5`, `B 8`, and `Gold 1050`.

## Contrast review

Review the same specimens over these showcase surfaces:

- Light UI
- Dark UI
- World Overlay
- Bright FX

These surfaces intentionally cover bright, dark, translucent, and effect-heavy backgrounds.

## Current source of truth

- `contrast-data.json` declares the contrast scenarios and sizes. Nothing else holds a copy;
  `scripts/contrast-data.mjs` re-exports it for `npm run test:contrast`.
- `showcase-routes.json` declares the origin, groups, and routes. `.htaccess`, `sitemap.xml`,
  and `robots.txt` are rendered from it by `scripts/generate-showcase-routing.mjs`.
- `showcase-static/index.html` and its assets are built by Vite from `dev/`, and render the
  human-facing specimen pages.
- `showcase-static/build.json` records which commit the build came from. The `Write build
  manifest` step in `.forgejo/workflows/deploy.yml` writes it after the build, and the
  `Verify deployed build` step fetches it back off the live site to prove the deployed bytes
  match the commit CI built. It is not produced by `npm run build`.

`scripts/build-showcase.mjs` used to generate the review fixtures. It was removed in #207;
none of the above is produced by hand.

When fixtures change, run `npm run build` and keep `npm run verify` green.
