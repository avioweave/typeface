"""Subset a font binary to a Unicode range using fontTools.

Usage:
    subset-font.py <input> <output> <unicode-range> [--format woff2]

Example:
    subset-font.py Kognabo-Regular.ttf Kognabo-Regular-latin.woff2 U+0000-00FF --format woff2
"""

import argparse
import sys

from fontTools import subset


def parse_args(argv):
    parser = argparse.ArgumentParser(description="Subset a font binary by Unicode range.")
    parser.add_argument("input", help="Path to the source font file (ttf/otf).")
    parser.add_argument("output", help="Path to write the subset font.")
    parser.add_argument(
        "unicode_range",
        help="Unicode range understood by fontTools --unicodes, e.g. U+0000-00FF.",
    )
    parser.add_argument(
        "--format",
        default="woff2",
        choices=["woff2", "woff", "ttf", "otf"],
        help="Output flavor (default: woff2).",
    )
    return parser.parse_args(argv)


def build_subset_args(args):
    subset_args = [
        args.input,
        f"--unicodes={args.unicode_range}",
        f"--output-file={args.output}",
        "--layout-features=*",
        "--glyph-names",
        "--symbol-cmap",
        "--legacy-cmap",
        "--notdef-glyph",
        "--notdef-outline",
        "--recommended-glyphs",
        "--name-IDs=*",
        "--name-legacy",
        "--name-languages=*",
    ]

    if args.format in ("woff2", "woff"):
        subset_args.append(f"--flavor={args.format}")

    return subset_args


def main(argv=None):
    args = parse_args(argv if argv is not None else sys.argv[1:])
    subset.main(build_subset_args(args))


if __name__ == "__main__":
    main()
