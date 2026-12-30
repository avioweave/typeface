#!/usr/bin/env python3
"""Specimen sheet for uppercase, numerals, and punctuation (#162).

The general proof sheet (proof-sheet.py) never renders A-Z or 0-9 as a run, so
it cannot evidence uppercase or numeral work. This sheet does, at several sizes,
with the matching lowercase directly under each uppercase row for comparison.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
LOWERCASE = 'abcdefghijklmnopqrstuvwxyz'
NUMERALS = '0123456789'
PUNCTUATION = '. , : ; ! ? \' " ( ) - /'
AMBIGUOUS = 'Il1 O0 rn m'
WATERFALL_SIZES = [8, 10, 12, 14, 18, 24, 48, 96]
WATERFALL_TEXT = 'HAMBURGEFONTSIV 0123456789'
PANGRAM = 'Sphinx of black quartz, judge my vow.'
LOWERCASE_JOINS = 'a g n r y'
PAIRS_SIZES = [24, 48, 96]
NUMERAL_CONTEXTS = [
    'Chapter 07 - 1,024 gold',
    'Level 3 of 10 - 06:00 - 45.9',
    'ID 1I0O l1 - lot 380/1980',
]
# Symbols a UI font is expected to carry. Not required to pass; reported on the
# sheet so a gap is visible in the picture instead of rendering as blank space.
EXPECTED_SYMBOLS = '#%&*+<=>@[]_{|}$'

PADDING = 48
LINE_GAP = 12
SECTION_GAP = 26
CANVAS_WIDTH = 1800
BG = '#f4f1ea'
FG = '#101010'
MUTED = '#5c5a55'
RULE = '#d6d0c4'

FONT_PATH: Path
CURRENT_VARIATION: str | None = None
MISSING_SYMBOLS_LINE = ''


def fail(message: str) -> int:
    print(message, file=sys.stderr)
    return 1


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description='Render an uppercase/numeral specimen sheet to PNG.')
    parser.add_argument('font', help='Input font file (.ttf/.otf).')
    parser.add_argument('--out', required=True, help='Output PNG path.')
    return parser.parse_args()


def mapped_codepoints(font_path: Path) -> set[int]:
    tt = TTFont(font_path)
    try:
        mapped: set[int] = set()
        for table in tt['cmap'].tables:
            mapped.update(table.cmap.keys())
        return mapped
    finally:
        tt.close()


def missing_from(text: str, mapped: set[int]) -> list[str]:
    return sorted({ch for ch in text.replace(' ', '') if ord(ch) not in mapped})


def load_font(size: int) -> ImageFont.FreeTypeFont:
    font = ImageFont.truetype(str(FONT_PATH), size=size, layout_engine=ImageFont.Layout.BASIC)
    if CURRENT_VARIATION:
        font.set_variation_by_name(CURRENT_VARIATION)
    return font


def text_height(draw: ImageDraw.ImageDraw, font: ImageFont.FreeTypeFont, text: str) -> int:
    _, top, _, bottom = draw.textbbox((0, 0), text, font=font)
    return bottom - top


def label(draw: ImageDraw.ImageDraw, x: int, y: int, text: str) -> int:
    font = load_font(20)
    draw.text((x, y), text, font=font, fill=MUTED)
    return y + text_height(draw, font, text) + 10


def sample(draw: ImageDraw.ImageDraw, x: int, y: int, text: str, size: int) -> int:
    font = load_font(size)
    bbox = draw.textbbox((0, 0), text, font=font)
    draw.text((x - bbox[0], y - bbox[1]), text, font=font, fill=FG)
    return y + (bbox[3] - bbox[1]) + LINE_GAP


def wrap_to_width(draw: ImageDraw.ImageDraw, text: str, size: int, width: int) -> list[str]:
    font = load_font(size)
    lines: list[str] = []
    current = ''
    for word in text.split(' '):
        candidate = f'{current} {word}'.strip()
        bbox = draw.textbbox((0, 0), candidate, font=font)
        if current and bbox[2] - bbox[0] > width:
            lines.append(current)
            current = word
        else:
            current = candidate
    if current:
        lines.append(current)
    return lines


def render(draw: ImageDraw.ImageDraw, x: int, y: int, width: int) -> int:
    y = label(draw, x, y, 'Uppercase and lowercase, paired')
    for size in PAIRS_SIZES:
        y = sample(draw, x, y, UPPERCASE, size)
        y = sample(draw, x, y, LOWERCASE, size)
        y += LINE_GAP
    y += SECTION_GAP

    y = label(draw, x, y, 'Numerals')
    for size in PAIRS_SIZES:
        y = sample(draw, x, y, NUMERALS, size)
    y += SECTION_GAP

    y = label(draw, x, y, 'Punctuation and symbols')
    y = sample(draw, x, y, PUNCTUATION, 72)
    y += SECTION_GAP

    y = label(draw, x, y, 'Ambiguous set')
    y = sample(draw, x, y, AMBIGUOUS, 96)
    y += SECTION_GAP

    y = label(draw, x, y, 'Waterfall (caps and numerals)')
    for size in WATERFALL_SIZES:
        size_font = load_font(16)
        draw.text((x, y + 4), f'{size:>2}px', font=size_font, fill=MUTED)
        draw.text((x + 64, y), WATERFALL_TEXT, font=load_font(size), fill=FG)
        y += size + 12
    y += SECTION_GAP

    y = label(draw, x, y, 'Pangram')
    y = sample(draw, x, y, PANGRAM, 48)
    y += SECTION_GAP

    y = label(draw, x, y, 'Lowercase joins')
    y = sample(draw, x, y, LOWERCASE_JOINS, 72)
    y += SECTION_GAP

    y = label(draw, x, y, 'Numerals in context')
    for text in NUMERAL_CONTEXTS:
        y = sample(draw, x, y, text, 36)
    y += SECTION_GAP

    y = label(draw, x, y, 'Symbol coverage')
    for chunk in wrap_to_width(draw, MISSING_SYMBOLS_LINE, 28, width):
        y = sample(draw, x, y, chunk, 28)
    return y


def render_sheet(font_path: Path, out_path: Path) -> None:
    global FONT_PATH
    FONT_PATH = font_path

    probe = Image.new('RGB', (CANVAS_WIDTH, 8000), BG)
    probe_draw = ImageDraw.Draw(probe)
    content_bottom = render(probe_draw, PADDING, PADDING + 96, CANVAS_WIDTH - PADDING * 2)

    image = Image.new('RGB', (CANVAS_WIDTH, content_bottom + PADDING), BG)
    draw = ImageDraw.Draw(image)
    draw.text((PADDING, PADDING), font_path.name, font=load_font(36), fill=FG)
    draw.text((PADDING, PADDING + 46), 'Uppercase, numerals, punctuation (#162)', font=load_font(18), fill=MUTED)
    draw.line((PADDING, PADDING + 82, CANVAS_WIDTH - PADDING, PADDING + 82), fill=RULE, width=1)
    render(draw, PADDING, PADDING + 96, CANVAS_WIDTH - PADDING * 2)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    image.save(out_path)
    print(f'Wrote {out_path}')


def main() -> int:
    args = parse_args()
    font_path = Path(args.font)
    if not font_path.exists():
        return fail(f'Font not found: {font_path}')
    mapped = mapped_codepoints(font_path)
    required = UPPERCASE + LOWERCASE + NUMERALS + PUNCTUATION
    missing = missing_from(required, mapped)
    if missing:
        return fail(f'Missing glyphs in {font_path.name}: {" ".join(missing)}')

    global MISSING_SYMBOLS_LINE
    absent = missing_from(EXPECTED_SYMBOLS, mapped)
    MISSING_SYMBOLS_LINE = (
        'all expected symbols present'
        if not absent
        # Hex codepoints, not the characters: an unmapped symbol renders as
        # blank space and would make the gap invisible on the sheet. No 'U+'
        # prefix either -- '+' is itself one of the symbols under test.
        else f'{len(absent)} of {len(EXPECTED_SYMBOLS)} unmapped, hex: '
        + ' '.join(f'{ord(ch):04X}' for ch in absent)
    )
    render_sheet(font_path, Path(args.out))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
