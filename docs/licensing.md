# Font Licensing

## License

MIT. See `LICENSE` in the repository root.

## Copyright holder

kognabo

## OpenType OS/2 embedding permissions

The build pipeline stamps `fsType = 0` (Installable Embedding) into the OS/2 table of every sfnt binary. This is the most permissive embedding flag and matches the MIT license, which places no restrictions on use, modification, or redistribution.

### fsType values reference

| Bit pattern | Meaning |
|---|---|
| 0 | Installable embedding (no restrictions) |
| 2 | Restricted license embedding |
| 4 | Preview & print embedding |
| 8 | Editable embedding |

Only `fsType = 0` is appropriate for MIT-licensed fonts. The build validator rejects any other value.

## Build enforcement

- `scripts/build-package.mjs` stamps `fsType` during `preparePackagedArtifacts`.
- `scripts/validate-font-build.mjs` checks that every packaged sfnt binary has the expected `fsType`.
- The policy is defined in `os2LicensingPolicy` in `build-package.mjs`.
