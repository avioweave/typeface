# AUDIT — avioweave/typeface

Audited 2027-01-01, on top of the existing "Fix GitHub Pages 404: add live font specimen to
docs/" commit. Fresh clone, then walked the real build/test pipeline end to end rather than
trusting the README's prior claims about what had been verified.

## Confirmed broken on every fresh clone (fixed)

1. **`npm install` failed outright.** `package.json`'s `devDependencies` pinned
   `@kognabo/lab-controls` to `git.lewismoten.com`'s private npm registry, which no longer exists
   (`ENOTFOUND`). Since devDependency resolution failures are fatal to the whole install, nobody
   could run `npm test`, `npm run build`, or anything else on a fresh clone. **Fix:** moved it to
   `optionalDependencies` — the rest of the package now installs and tests cleanly, and the
   dependency still resolves automatically if the registry ever comes back.
2. **`npm test` / `npm run verify` failed with 18 real test failures**, every single one tracing
   to `ENOENT: .forgejo/workflows/{build,deploy}.yml`. The README's "What was left behind in the
   port" section already *claimed* the Kognabo-specific Forgejo CI checks
   (`check:forgejo-auth`, `check:workflow-timeouts`) were removed — they weren't. Those two
   scripts, their two test files, and two more orphaned deploy-regression test files
   (`deploy-ssh-diagnostics.test.mjs`, `deploy-smoke-test.test.mjs`, which extract and test real
   shipped step scripts out of `.forgejo/workflows/deploy.yml`) were all still present, still
   wired into `package.json` (`check:forgejo-auth`, `check:workflow-timeouts`, and both inside
   the `verify` chain), and still picked up by `npm test`'s `scripts/**/*.test.mjs` glob. This
   repo has **no** `.forgejo/` directory and **no** `.github/workflows/` directory at all — there
   is no CI workflow of any kind here; GitHub Pages deploys `docs/` automatically with no custom
   workflow file. **Fix:** deleted all six dead files, removed the two dead `package.json`
   scripts and their two references inside `verify`, and removed the one now-orphaned assertion
   inside `ocr-readability.test.mjs` that also read `.forgejo/workflows/build.yml` (kept the
   still-real half of that test, which checks `package.json`'s own `test:ocr-json` script).
   **Verified on a from-scratch rebuild** (`rm -rf node_modules fonts directions validation
   showcase-static dist package-lock.json && npm install && npm run build:fonts && npm run
   build:package && npm test`): 531 tests pass, 0 fail (2 skipped — the tesseract-missing
   fallback cases, correctly inapplicable since tesseract is installed here).
3. **`npm run build:showcase` (and so `npm run build`/`npm run verify`) crashed** on an
   unresolvable import: `dev/src/lab/ui-shell.tsx` imported a logo from
   `../../../repo/repo-logo-masked.png`, a `repo/` directory that was correctly never ported (the
   README already says so) — but the import pointing at it wasn't updated. The actual logo
   already exists at `dev/public/repo-logo-masked.png`. **Fix:** corrected the import path.
   (`build:showcase` still cannot finish beyond this, because `@kognabo/lab-controls` itself is
   now optional and unresolved — see "Needs Lewis's decision" below; the image-path bug was a
   separate, independently real problem that's now fixed regardless.)
4. **Live specimen claimed a feature the font doesn't have.** `docs/index.html`'s numerals table
   had an "Oldstyle:" row using `font-variant-numeric: oldstyle-nums`. Checked with `fontTools`
   across all six shipped fonts (Regular/Bold/Italic/BoldItalic/Mono/Variable): **none has an
   `onum` GSUB feature or any oldstyle-figure glyphs.** The row silently rendered identical to
   "Lining" — not a crash, just quietly wrong, the kind of claim a human glancing at the live page
   would believe. **Fix:** removed the misleading row, added a "Proportional:" row that the font
   does support (`pnum`), and added an honest "not yet built" note instead of removing the
   information entirely. Also corrected the matching README bullet.
5. **README cited a file that doesn't exist.** "What makes it worth a look" claimed `fontTools`
   verified `test/fixtures/showcase-snapshot/package-output/fonts/Kognabo-Regular.ttf` with 386
   glyphs and GPOS/GSUB tables. That directory contains only JSON/CSS snapshot output
   (`font-manifest.json`, `font.css`, `open-type-features.json`, `unicode-coverage.json`,
   `vertical-metrics.json`) — **no font binary exists there at all**, confirmed with `find`.
   **Fix:** replaced the claim with what's actually true and was actually verified in this audit:
   `fonts/Kognabo-Regular.ttf` (generated fresh by `npm run build:fonts`, byte-identical to
   `docs/fonts/Kognabo-Regular.ttf`) has 313 glyphs, `fsType = 0`, GPOS `kern`, and GSUB `liga`/
   `frac`/`lnum`/`ordn`/`pnum`/`tnum`/`zero`.
6. **Resolved a README open question.** The README asked whether the 386-glyph fixture font (see
   #5 — it doesn't exist) was "the expanded build of one of the four concepts." Traced it for
   real: `scripts/generate-regular.mjs` builds the shipping `Kognabo-Regular.ttf` from
   `scripts/type/directions/08-superellipse.mjs` — one of the 14 later "direction" explorations,
   **not** from any of the four named Concept A–D files at all. Recorded this as fact in the
   README instead of an open question.

## Checked and found genuinely solid

- `fonts/*.ttf` and `docs/fonts/*.ttf` are byte-identical (`cmp` on all six files) — the live
  specimen at `https://avioweave.github.io/typeface/` really is serving the current build, not
  stale binaries left over from an earlier commit.
- `npm run check:winding` and `npm run check:coverage-ordering` pass clean on the font-build
  artifacts alone. `npm run validate` and `npm run verify:showcase-routing` both also assert that
  `showcase-static/` exists, which needs `npm run build:showcase` to have run first — currently
  blocked by the `@kognabo/lab-controls` gap below, so those two specific checks fail on a clean
  checkout today (not claimed as passing; this is itself part of why the registry gap matters).
- Bold/Italic/BoldItalic/Mono/Variable all build successfully as part of `npm run build:fonts`;
  the README previously called these "not verified in this port" — they are now, and do work.
- `fsType = 0` (unrestricted embedding) is real, confirmed per-binary with `fontTools`, matching
  the MIT license claim.
- GitHub Pages is live and serving the current build (`gh api repos/avioweave/typeface/pages`:
  `status: built`; latest `pages build and deployment` run: `success`).
- OCR readability tests (`npm run test:ocr`, the actual tesseract-backed regression suite, not
  the mocked unit tests) pass on all four built faces once tesseract is installed.

## Needs Lewis's decision

1. **`@kognabo/lab-controls` / the dev showcase.** `git.lewismoten.com` no longer exists, so this
   devDependency can never resolve again as-is. [`avioweave/ui-controls`](
   https://github.com/avioweave/ui-controls) already has a real, complete port of the same
   library — confirmed its `app` and `layout` export subpaths contain the exact symbols
   `dev/src/lab/` imports (`ReactRouterConfiguredKognaboGroupedLabAppShell`, `LabErrorBoundary`,
   etc.) — but it **is not published to npm yet** (`npm view @avioweave/ui-controls` → 404).
   Until either that registry comes back (it won't) or `ui-controls` gets published and the
   import swapped, the in-browser font lab (`npm run dev` / `npm run build:showcase`) cannot
   build. This doesn't affect the live specimen in `docs/` at all — that's plain HTML/CSS with no
   dependency on this. Decision needed: publish `ui-controls` (unblocks this and any other repo
   with the same pattern), or drop the showcase/dev app from this repo's scope entirely.
2. **No CI workflow exists at all** for this repo (no `.forgejo/`, no `.github/workflows/`).
   GitHub Pages deploys `docs/` automatically on push with zero custom checks — nothing runs
   `npm test` on PRs/pushes, nothing re-validates the font build before it ships. Worth deciding
   whether this repo should get a real `.github/workflows/ci.yml` (run `npm test` + `npm run
   validate` on push) now that the install is fixed and the suite is fast (~2 minutes including
   the tesseract OCR regression tests).
3. **Concept-selection is still genuinely unresolved** (this audit only resolved *which file is
   shipping and what it's built from*, not *which design direction should win*). Kognabo's own
   issues #135/#138 called for replacing the scoring rubric since all four original concepts
   render near-identically — that process never landed. Separately, the shipping font comes from
   the `08-superellipse` direction rather than from any of Concepts A–D, which the README never
   flagged as a real design decision — worth confirming that was deliberate, not an accident of
   which script got run first during the original build-out.
4. **Oldstyle numerals (`onum`) were never built**, despite README/specimen language implying
   they existed ("staged"). Low-priority feature-completeness gap, not a correctness bug — flagged
   honestly in the specimen and README now rather than silently renamed "lining" everywhere.
