"""Convert a TTF/OTF to a web font flavor (woff2 or woff) with fontTools.

Usage:
    ttf-to-web.py <input> <output> [--format woff2]

Output flavor is inferred from the output extension when --format is omitted.
Deterministic: recalcTimestamp=False keeps the source head.modified, so identical input
yields byte-identical output. Without it fontTools stamps the current time on save.
"""

import argparse
import sys
from pathlib import Path

from fontTools.ttLib import TTFont

FLAVORS = ("woff2", "woff")


def parse_args(argv):
    parser = argparse.ArgumentParser(description="Convert a font to a web flavor.")
    parser.add_argument("input", help="Source font (ttf/otf).")
    parser.add_argument("output", help="Destination path.")
    parser.add_argument("--format", choices=FLAVORS, help="Output flavor; default from extension.")
    return parser.parse_args(argv)


def resolve_flavor(output, requested):
    if requested:
        return requested
    suffix = Path(output).suffix.lstrip(".").lower()
    if suffix not in FLAVORS:
        raise SystemExit(f"cannot infer flavor from '{output}'; pass --format")
    return suffix


def main(argv):
    args = parse_args(argv)
    source = Path(args.input)
    if not source.is_file():
        raise SystemExit(f"input not found: {source}")

    flavor = resolve_flavor(args.output, args.format)
    destination = Path(args.output)
    destination.parent.mkdir(parents=True, exist_ok=True)

    font = TTFont(source, recalcTimestamp=False)
    font.flavor = flavor
    font.save(destination)
    print(f"{source} -> {destination} ({flavor}, {destination.stat().st_size} bytes)")


if __name__ == "__main__":
    main(sys.argv[1:])
