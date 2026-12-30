#!/usr/bin/env python3
"""Punctuation specimen sheet (#272).

proof-sheet.py renders a pangram, the ambiguous set and the lowercase joins.
None of those contain a single punctuation mark, so no proof sheet in this repo
had ever rendered `?` — it shipped as an upward arrow for weeks. This sheet
renders the punctuation set on its own, large enough to see the construction,
and puts `? ! 1 l I` next to each other because that is the pair the broken
shape collapsed into.

`--compare` renders a second font above the first under its own label, so a
letterform change can be reviewed as a before/after picture rather than a claim.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

PUNCTUATION = ". , : ; ! ? $ ' \" ( ) - /"
CONFUSABLE = '? ! 1 l I'
CONTEXT_LINES = [
    'Really? Yes. Why not?',
    'Who? What? Where? How?',
    'Is it 12:00? No - 06:00!',
    '$1,234.56 78¢ 9,50€ 5£ 6¥ 7₿',
]
LARGE_SIZE = 220
CONFUSABLE_SIZE = 220
CONTEXT_SIZES = [24, 48]
WATERFALL_SIZES = [8, 10, 12, 14, 18, 24, 48, 96]
WATERFALL_TEXT = 'Is it 12:00? Yes! (No.)'

PADDING = 48
LINE_GAP = 12
SECTION_GAP = 26
CANVAS_WIDTH = 1800
BG = '#f4f1ea'
FG = '#101010'
MUTED = '#5c5a55'
RULE = '#d6d0c4'


def fail(message: str) -> int:
    print(message, file=sys.stderr)
    return 1


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description='Render a punctuation specimen sheet to PNG.')
    parser.add_argument('font', help='Input font file (.ttf/.otf).')
    parser.add_argument('--out', required=True, help='Output PNG path.')
    parser.add_argument('--label', default=None, help='Label for the input font.')
    parser.add_argument('--compare', default=None, help='Second font rendered above, for before/after.')
    parser.add_argument('--compare-label', default=None, help='Label for the comparison font.')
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


def load_font(font_path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(font_path), size=size, layout_engine=ImageFont.Layout.BASIC)


def ui_font(size: int) -> ImageFont.ImageFont:
    return ImageFont.load_default()


def text_height(draw: ImageDraw.ImageDraw, text: str, font) -> int:
    box = draw.textbbox((0, 0), text, font=font)
    return box[3] - box[1] + box[1]


def block_lines(font_path: Path, label: str, mapped: set[int]) -> list[tuple]:
    """(kind, text, size) rows for one font, in draw order."""
    rows: list[tuple] = [('label', label, 0)]
    missing = missing_from(PUNCTUATION + CONFUSABLE, mapped)
    rows.append(('note', 'unmapped: ' + (' '.join('U+%04X' % ord(c) for c in missing) if missing else 'none'), 0))
    rows.append(('glyph', PUNCTUATION, LARGE_SIZE))
    rows.append(('note', 'confusable set: ? ! 1 l I', 0))
    rows.append(('glyph', CONFUSABLE, CONFUSABLE_SIZE))
    for size in CONTEXT_SIZES:
        for line in CONTEXT_LINES:
            rows.append(('glyph', line, size))
    for size in WATERFALL_SIZES:
        rows.append(('glyph', f'{size:>3}  {WATERFALL_TEXT}', size))
    return rows


def measure(rows: list[tuple], font_path: Path, draw: ImageDraw.ImageDraw) -> int:
    total = 0
    for kind, text, size in rows:
        if kind == 'glyph':
            total += load_font(font_path, size).size + LINE_GAP + int(size * 0.35)
        else:
            total += 18 + LINE_GAP
    return total + SECTION_GAP


def draw_block(draw: ImageDraw.ImageDraw, rows: list[tuple], font_path: Path, y: int) -> int:
    for kind, text, size in rows:
        if kind == 'glyph':
            font = load_font(font_path, size)
            draw.text((PADDING, y), text, font=font, fill=FG)
            y += size + int(size * 0.35) + LINE_GAP
        else:
            draw.text((PADDING, y), text, font=ui_font(14), fill=FG if kind == 'label' else MUTED)
            y += 18 + LINE_GAP
    draw.line([(PADDING, y), (CANVAS_WIDTH - PADDING, y)], fill=RULE, width=1)
    return y + SECTION_GAP


def render_sheet(font_path: Path, out_path: Path, label: str,
                 compare: Path | None, compare_label: str) -> None:
    blocks = []
    if compare is not None:
        blocks.append((compare, block_lines(compare, compare_label, mapped_codepoints(compare))))
    blocks.append((font_path, block_lines(font_path, label, mapped_codepoints(font_path))))

    probe = Image.new('RGB', (10, 10), BG)
    pd = ImageDraw.Draw(probe)
    height = PADDING * 2 + sum(measure(rows, path, pd) for path, rows in blocks)

    image = Image.new('RGB', (CANVAS_WIDTH, height), BG)
    draw = ImageDraw.Draw(image)
    y = PADDING
    for path, rows in blocks:
        y = draw_block(draw, rows, path, y)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    image.save(out_path)


def main() -> int:
    args = parse_args()
    font_path = Path(args.font)
    if not font_path.is_file():
        return fail(f'Font not found: {font_path}')
    compare = Path(args.compare) if args.compare else None
    if compare is not None and not compare.is_file():
        return fail(f'Comparison font not found: {compare}')
    try:
        render_sheet(font_path, Path(args.out), args.label or font_path.stem,
                     compare, args.compare_label or (compare.stem if compare else ''))
    except Exception as exc:
        return fail(str(exc))
    print(f'Wrote {args.out}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
