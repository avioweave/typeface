#!/usr/bin/env python3
"""Analyze and visualize font spacing at game UI sizes (12-16px).

Renders test strings, measures inter-glyph gaps, and flags collisions
or excessive spacing. Outputs a PNG report and a JSON summary.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

GAME_SIZES = [8, 10, 12, 14, 16, 18, 24, 48, 96]
UI_SIZES = [12, 13, 14, 15, 16]

SPACING_STRINGS = [
    'nnonnonno',
    'HHOHHOHH',
    'oooooo',
    'minimum',
    'Illinois',
    'radial arm',
    'rn rm nn mm',
    'cl d cl d',
    'Il1 O0 rn m',
    'Ll lL ballot label',
    'HObody',
    'avenger',
    'TAVERN',
]

PANGRAM = 'Sphinx of black quartz, judge my vow.'
AMBIGUOUS = 'Il1 O0 rn m S5 B8 Ll lL'
JOINS = 'a g n r y'

BG = '#f4f1ea'
FG = '#101010'
MUTED = '#5c5a55'
RULE = '#d6d0c4'
ALERT = '#c0392b'
CANVAS_WIDTH = 1800
PADDING = 48
LINE_GAP = 6
SECTION_GAP = 24


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description='Spacing analysis for game UI sizes.')
    parser.add_argument('font', help='Input font file (.ttf/.otf).')
    parser.add_argument('--out', required=True, help='Output PNG path.')
    parser.add_argument('--json', default=None, help='Optional JSON report path.')
    return parser.parse_args()


def load_font(font_path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(font_path), size=size, layout_engine=ImageFont.Layout.BASIC)


def measure_pair_gap(draw: ImageDraw.ImageDraw, font: ImageFont.FreeTypeFont, a: str, b: str) -> float:
    """Measure the visual gap between two characters rendered adjacently."""
    pair = a + b
    pair_bbox = draw.textbbox((0, 0), pair, font=font)
    a_bbox = draw.textbbox((0, 0), a, font=font)
    b_bbox = draw.textbbox((0, 0), b, font=font)
    pair_width = pair_bbox[2] - pair_bbox[0]
    a_width = a_bbox[2] - a_bbox[0]
    b_width = b_bbox[2] - b_bbox[0]
    return pair_width - a_width - b_width


def analyze_spacing(font_path: Path, size: int) -> dict:
    """Run spacing measurements at a given size."""
    img = Image.new('RGB', (800, 100), BG)
    draw = ImageDraw.Draw(img)
    font = load_font(font_path, size)

    critical_pairs = [
        ('r', 'a'), ('a', 'm'), ('r', 'n'), ('n', 'n'),
        ('o', 'o'), ('H', 'O'), ('T', 'a'), ('A', 'V'),
        ('I', 'l'), ('l', '1'), ('c', 'l'), ('m', 'i'),
        ('r', 'm'), ('n', 'm'), ('f', 'i'), ('f', 'l'),
    ]

    gaps = {}
    collisions = []
    for a, b in critical_pairs:
        gap = measure_pair_gap(draw, font, a, b)
        gaps[f'{a}{b}'] = round(gap, 1)
        if gap < -0.5:
            collisions.append({'pair': f'{a}{b}', 'gap': round(gap, 1), 'size': size})

    return {'size': size, 'gaps': gaps, 'collisions': collisions}


def render_report(font_path: Path, out_path: Path, json_path: Path | None) -> None:
    analyses = []
    for size in UI_SIZES:
        analyses.append(analyze_spacing(font_path, size))

    total_collisions = sum(len(a['collisions']) for a in analyses)

    sections = []
    y = PADDING

    # Estimate height
    height = PADDING * 2
    height += 60  # title
    height += 40  # subtitle
    height += SECTION_GAP
    height += 30 + len(GAME_SIZES) * 30  # waterfall
    height += SECTION_GAP
    height += 30 + len(UI_SIZES) * len(SPACING_STRINGS) * 24 + len(UI_SIZES) * 30  # spacing grid
    height += SECTION_GAP
    height += 30 + len(UI_SIZES) * 28  # collision summary
    height += SECTION_GAP
    height += 30 + len(UI_SIZES) * 28  # ambiguous at each size
    height += 200

    image = Image.new('RGB', (CANVAS_WIDTH, height), BG)
    draw = ImageDraw.Draw(image)

    # Title
    title_font = load_font(font_path, 36)
    draw.text((PADDING, y), font_path.name, font=title_font, fill=FG)
    y += 46

    sub_font = load_font(font_path, 18)
    status = f'Spacing analysis — {total_collisions} collision(s) at UI sizes'
    color = ALERT if total_collisions > 0 else MUTED
    draw.text((PADDING, y), status, font=sub_font, fill=color)
    y += 32 + SECTION_GAP

    # Waterfall
    label_font = load_font(font_path, 20)
    draw.text((PADDING, y), 'Waterfall', font=label_font, fill=MUTED)
    y += 28
    draw.line((PADDING, y, CANVAS_WIDTH - PADDING, y), fill=RULE, width=1)
    y += 12

    for size in GAME_SIZES:
        size_label_font = load_font(font_path, 14)
        draw.text((PADDING, y + 2), f'{size:>2}px', font=size_label_font, fill=MUTED)
        sample_font = load_font(font_path, size)
        draw.text((PADDING + 60, y), PANGRAM, font=sample_font, fill=FG)
        y += max(size + 8, 18)
    y += SECTION_GAP

    # Spacing strings at UI sizes
    draw.text((PADDING, y), 'Spacing strings (12-16px)', font=label_font, fill=MUTED)
    y += 28
    draw.line((PADDING, y, CANVAS_WIDTH - PADDING, y), fill=RULE, width=1)
    y += 12

    for size in UI_SIZES:
        size_label = load_font(font_path, 14)
        draw.text((PADDING, y), f'{size}px', font=size_label, fill=MUTED)
        y += 20
        sample_font = load_font(font_path, size)
        for text in SPACING_STRINGS:
            draw.text((PADDING + 40, y), text, font=sample_font, fill=FG)
            y += max(size + LINE_GAP, 16)
        y += 12
    y += SECTION_GAP

    # Ambiguous set at each UI size
    draw.text((PADDING, y), 'Ambiguous set (12-16px)', font=label_font, fill=MUTED)
    y += 28
    draw.line((PADDING, y, CANVAS_WIDTH - PADDING, y), fill=RULE, width=1)
    y += 12

    for size in UI_SIZES:
        size_label = load_font(font_path, 14)
        draw.text((PADDING, y + 2), f'{size}px', font=size_label, fill=MUTED)
        sample_font = load_font(font_path, size)
        draw.text((PADDING + 60, y), AMBIGUOUS, font=sample_font, fill=FG)
        draw.text((PADDING + 400, y), JOINS, font=sample_font, fill=FG)
        y += max(size + 10, 20)
    y += SECTION_GAP

    # Collision summary
    draw.text((PADDING, y), 'Pair gap analysis', font=label_font, fill=MUTED)
    y += 28
    draw.line((PADDING, y, CANVAS_WIDTH - PADDING, y), fill=RULE, width=1)
    y += 12

    for analysis in analyses:
        size = analysis['size']
        gaps = analysis['gaps']
        collisions = analysis['collisions']
        row_font = load_font(font_path, 13)
        label_color = ALERT if collisions else MUTED
        draw.text((PADDING, y), f'{size}px:', font=row_font, fill=label_color)

        x = PADDING + 50
        for pair, gap in sorted(gaps.items()):
            c = ALERT if gap < -0.5 else FG
            draw.text((x, y), f'{pair}:{gap:+.0f}', font=row_font, fill=c)
            x += 72
        y += 20
    y += SECTION_GAP

    # Crop to actual content
    image = image.crop((0, 0, CANVAS_WIDTH, y + PADDING))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    image.save(out_path, format='PNG', optimize=False, compress_level=9)
    print(f'Wrote {out_path}')

    if json_path:
        report = {
            'font': font_path.name,
            'analyses': analyses,
        }
        json_path.parent.mkdir(parents=True, exist_ok=True)
        json_path.write_text(json.dumps(report, indent=2))
        print(f'Wrote {json_path}')


def main() -> int:
    args = parse_args()
    font_path = Path(args.font)
    if not font_path.is_file():
        print(f'Font not found: {font_path}', file=sys.stderr)
        return 1
    json_path = Path(args.json) if args.json else None
    try:
        render_report(font_path, Path(args.out), json_path)
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
