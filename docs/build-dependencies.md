# Build dependencies

The Node package alone is not enough to build every font artifact.

## Node requirements

Install the repository's Node build tooling before running a build:

```bash
npm ci --include=dev
```

The font generators and the Vite showcase use packages recorded as development
dependencies. In an environment that omits development dependencies by default,
plain `npm ci` can complete without installing them; use `--include=dev` for
builds and verification.

## Python requirements

- `fontTools` for naming metadata, packaging, subsetting, variable-font assembly, and proof-sheet instance discovery
- `brotli` so `fontTools` can encode WOFF2 files

Install the Python build requirements before `npm run build`:

```bash
python3 -m pip install -r scripts/python/requirements-build.txt
```

OCR and raster checks need extra Python packages:

```bash
python3 -m pip install -r scripts/python/requirements-ocr.txt
```

Design proof sheets need Pillow in addition to the build requirements:

```bash
python3 -m pip install -r scripts/python/requirements-build.txt -r scripts/python/requirements-ocr.txt
```

Render a proof sheet with:

```bash
npm run proof:sheet -- fonts/Kognabo-Regular.ttf --out proofs/kognabo-regular.png
```
