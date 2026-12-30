# Font Naming Metadata

## Why

Font menus, OS installers, and design tools all read the OpenType `name` table to
decide what to call a font, how to group its styles, and who to credit. Getting
this wrong causes duplicate or mismatched entries in font pickers, broken
PostScript name lookups in PDF/print workflows, and missing license/attribution
information. Issue #10 exists to define this metadata once, consistently, and
stamp it into every packaged sfnt binary rather than leaving it to whatever the
source font tool produced.

## What gets stamped

`scripts/build-package.mjs` derives and stamps the following `name` table
records (nameID: purpose) into every `.otf`/`.ttf` artifact during
`preparePackagedArtifacts`:

- `0` Copyright notice
- `1` Font Family name (e.g. `Kognabo`)
- `2` Font Subfamily name (e.g. `Regular`, `Bold Italic`) — derived from the
  filename via `inferFontMetadata`
- `3` Unique font identifier (`<Family>-<Subfamily>;<package version>`)
- `4` Full font name (`<Family> <Subfamily>`)
- `5` Version string (`Version X.YYY[.Z]`) — stamped separately by
  `stampFontVersion`, kept out of naming stamping so the version stamp always
  wins
- `6` PostScript name (`<Family>-<Subfamily>`, spaces removed)
- `8` Manufacturer
- `9` Designer
- `11` Vendor URL
- `12` Designer URL
- `13` License description
- `14` License info URL

All records are written for platform 3 (Windows), encoding 1 (Unicode BMP),
language 0x0409 (English - United States), matching the existing version
stamping convention.

## Source of truth

The values above (other than the per-file subfamily/PostScript name, which are
derived from the filename) come from the exported `namingPolicy` object in
`scripts/build-package.mjs`:

```js
export const namingPolicy = {
  familyName: 'Kognabo',
  manufacturer: 'Kognabo Contributors',
  designer: 'Kognabo Contributors',
  vendorUrl: 'https://git.lewismoten.com/kognabo/font',
  designerUrl: 'https://git.lewismoten.com/kognabo/font',
  licenseDescription: 'MIT License',
  licenseUrl: 'https://git.lewismoten.com/kognabo/font/src/branch/main/LICENSE',
  copyright: 'Copyright (c) 2026, Kognabo Contributors',
};
```

Change naming policy in exactly one place by editing `namingPolicy`. The
package's own `name`, `version`, `description`, and `license` fields in
`package.json` back the manifest and CSS output; `namingPolicy` is the
counterpart specifically for what gets embedded inside the font binaries.

## How it is derived and read

- `deriveNamingMetadata(fileName, packageMetadata, policy)` combines
  `inferFontMetadata` (style/weight from the filename) with `namingPolicy` to
  produce the full nameID -> value map for one artifact.
- `stampNamingMetadata(sourcePath, nameRecords)` shells out to `python3` +
  `fontTools` to write those records into the binary, the same dependency the
  project already requires for version stamping and WOFF2 generation.
- `readNameTable(buffer)` / `readNameRecord(buffer, nameId)` parse the `name`
  table back out of a font binary (built on top of `parseSfntHeader`) so the
  same derivation logic can be used to validate what actually got stamped.

## Validation

`scripts/validate-font-build.mjs` re-derives the expected naming metadata for
every packaged sfnt file and compares nameIDs `1`, `2`, `4`, `6`, `8`, and `9`
against what is actually embedded in the binary, failing the build if a font
menu, PostScript name, or manufacturer/designer credit has drifted from
`namingPolicy`.
