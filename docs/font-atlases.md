# Font Atlases for Game Rendering

## Purpose

SDF (Signed Distance Field) font atlases provide resolution-independent text rendering in WebGL and Three.js without rasterizing the full font at runtime. Each glyph is stored as a distance field in a packed texture atlas, enabling sharp text at any zoom level with a single texture lookup per fragment.

## When to use

Use atlas builds when:

- rendering text in Three.js, WebGL, or any GPU-based pipeline
- text must stay sharp across zoom levels and camera distances
- runtime font rasterization is too expensive for the target frame budget

Do not treat atlases as source-of-truth for font data. They are derived build artifacts, separate from the canonical TTF/OTF/WOFF2 outputs.

## Generated artifacts

Running `npm run build:atlas` produces:

| File | Purpose |
|------|---------|
| `dist/atlas/<Face>.png` | Packed SDF texture atlas (grayscale) |
| `dist/atlas/<Face>.json` | BMFont-compatible glyph metrics, kerning, and layout data |
| `dist/atlas/atlas-manifest.json` | Summary of all generated atlases |

## BMFont JSON structure

The JSON file follows the BMFont format used by Three.js text renderers (`three-bmfont-text`, `troika-three-text`, `three-msdf-text-utils`):

- `pages` — texture filenames
- `chars` — per-glyph metrics: id, position in atlas, size, offset, advance
- `info` — font face metadata
- `common` — line height, baseline, texture dimensions
- `distanceField` — field type (`sdf`) and distance range
- `kernings` — extracted kerning pairs scaled to atlas font size

## Configuration

Default settings in `scripts/generate-atlas.mjs`:

| Parameter | Default | Notes |
|-----------|---------|-------|
| `fieldType` | `sdf` | Single-channel SDF. MSDF requires a native binary. |
| `fontSize` | `42` | Glyph rendering size in pixels |
| `textureSize` | `2048×2048` | Atlas texture dimensions |
| `padding` | `4` | Padding between packed glyphs |
| `fieldRange` | `4` | Distance range in pixels for the SDF |

Override via the Python script directly:

```sh
python3 scripts/python/generate-atlas.py fonts/Kognabo-Regular.ttf \
  --font-size 64 --texture-size 4096,4096 --field-range 6
```

## Charset

By default, the atlas covers Basic Latin (U+0020–U+007E) and Latin-1 Supplement (U+00A0–U+00FF). To use a custom charset, pass `--charset <file>` with a text file containing the desired characters.

## Three.js integration

Load the atlas in a Three.js scene using a BMFont-compatible text renderer:

```js
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';

// Or with troika-three-text:
import { Text } from 'troika-three-text';

const text = new Text();
text.text = 'Hello Kognabo';
text.font = './dist/atlas/Kognabo-Regular.json';
text.sdfGlyphSize = 42;
```

## Caching

Atlas generation caches results by fingerprinting each source font binary and its configuration. On subsequent runs, fonts whose fingerprint matches the previous build are skipped. The fingerprint is stored in `atlas-manifest.json` alongside each atlas entry.

To force a full rebuild regardless of cache state:

```sh
node scripts/generate-atlas.mjs --force
```

## Limitations

- The current generator produces single-channel SDF, not multi-channel MSDF. MSDF provides sharper corners but requires a native `msdfgen` binary, which is not available in all build environments.
- Glyph outlines are approximated with line segments from quadratic/cubic curves. Very small glyphs or complex curves may show slight rasterization artifacts.
- The SDF computation uses a brute-force distance search bounded by `fieldRange`. Large field ranges increase generation time.

## Future work

- MSDF support when a portable generator is available (WASM or pure Python)
- Automatic charset from the font's actual glyph coverage
- Multiple texture pages for large glyph sets
- Variable font axis support (generate atlases for specific weight/width instances)
