#!/usr/bin/env python3
"""Render the Basic Latin symbol set of one font at reading and display sizes.

The family's proof sheet covers letterforms, ambiguity and joins; nothing in it
shows `#$%&*+<=>@[]_{|}`, so sixteen glyph substitutions were invisible to every
picture the repo could produce (#343). This renders exactly that set, plus each
symbol beside the letterform it is built from, so a swap is visible rather than
inferred from a ratio.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

SYMBOLS = '#$%&*+<=>@[]_{|}'
SIZES = [12, 18, 24, 48, 96]
# Symbols whose reading depends on a letterform or figure they contain.
DERIVED = [('$', 'S'), ('&', '8'), ('@', 'a'), ('%', '0')]
PADDING = 40
LINE_GAP = 14
CANVAS_WIDTH = 1700
LABEL_WIDTH = 210


def load(font_path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(font_path), size)


def missing(font_path: Path) -> str:
    cmap = TTFont(str(font_path)).getBestCmap()
    return ''.join(ch for ch in SYMBOLS if ord(ch) not in cmap)


def render(font_path: Path, out_path: Path) -> None:
    absent = missing(font_path)
    label = ImageFont.load_default()

    height = PADDING * 2 + 30
    height += sum(size + LINE_GAP for size in SIZES)
    height += 30 + sum(48 + LINE_GAP for _ in DERIVED)

    image = Image.new('L', (CANVAS_WIDTH, height), 255)
    draw = ImageDraw.Draw(image)

    y = PADDING
    title = f'{font_path.name}  -  {SYMBOLS}'
    if absent:
        title += f'   [unmapped: {absent}]'
    draw.text((PADDING, y), title, font=label, fill=0)
    y += 30

    for size in SIZES:
        draw.text((PADDING, y + size // 3), f'{size}px', font=label, fill=110)
        draw.text((PADDING + LABEL_WIDTH, y), SYMBOLS, font=load(font_path, size), fill=0)
        y += size + LINE_GAP

    y += 30
    draw.text((PADDING, y - 22), 'each symbol beside the shape it is built from, 48px', font=label, fill=110)
    for symbol, base in DERIVED:
        draw.text((PADDING, y + 16), f'{symbol} / {base}', font=label, fill=110)
        draw.text((PADDING + LABEL_WIDTH, y), f'{symbol}{base}{symbol}', font=load(font_path, 48), fill=0)
        y += 48 + LINE_GAP

    out_path.parent.mkdir(parents=True, exist_ok=True)
    image.save(out_path)
    print(f'{font_path.name}: symbol sheet -> {out_path}')


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description='Render a Basic Latin symbol sheet to PNG.')
    parser.add_argument('font', help='Input font file (.ttf/.otf).')
    parser.add_argument('--out', required=True, help='Output PNG path.')
    args = parser.parse_args(argv)

    font_path = Path(args.font)
    if not font_path.is_file():
        print(f'No such font: {font_path}', file=sys.stderr)
        return 1
    render(font_path, Path(args.out))
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
