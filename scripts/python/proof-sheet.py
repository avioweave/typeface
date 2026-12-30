#!/usr/bin/env python3
from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

WATERFALL_SIZES = [8, 10, 12, 14, 18, 24, 48, 96]
PANGRAM = 'Sphinx of black quartz, judge my vow.'
AMBIGUOUS = 'Il1 O0 rn m cl d Ll lL'
JOINS = 'a g n r y e s k'
SPACING = ['nnonnonno', 'HHOHHOHH', 'oooooo']
REVERSE_SIZES = [14, 48]
UI_LINES = [
    ('button', 'Start Quest', 16),
    ('menu', 'Inventory   12/24', 14),
    ('dialog', 'Illia checked the lantern oil.', 14),
    ('dialog', 'The gate opens at 06:00.', 14),
    ('dialog', 'Bring 3 keys and 120 gold.', 14),
]
PADDING = 48
COLUMN_GAP = 28
SECTION_GAP = 22
INSTANCE_GAP = 40
LINE_GAP = 10
CANVAS_WIDTH = 1800
BG = '#f4f1ea'
FG = '#101010'
MUTED = '#5c5a55'
RULE = '#d6d0c4'
REVERSE_BG = '#101010'
REVERSE_FG = '#f4f1ea'
BUTTON_BG = '#1e3a8a'
BUTTON_FG = '#f8fafc'
MENU_BG = '#e7e1d3'


@dataclass(frozen=True)
class InstanceSpec:
    label: str
    variation_name: str | None


def fail(message: str) -> int:
    print(message, file=sys.stderr)
    return 1


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description='Render a font proof sheet to PNG.')
    parser.add_argument('font', help='Input font file (.ttf/.otf).')
    parser.add_argument('--out', required=True, help='Output PNG path.')
    return parser.parse_args()


def name_lookup(font: TTFont, name_id: int) -> str:
    return font['name'].getDebugName(name_id) or str(name_id)


def discover_instances(font_path: Path) -> list[InstanceSpec]:
    tt = TTFont(font_path)
    try:
        if 'fvar' not in tt:
            return [InstanceSpec('Default instance', None)]
        specs: list[InstanceSpec] = []
        for instance in tt['fvar'].instances:
            label = name_lookup(tt, instance.subfamilyNameID)
            specs.append(InstanceSpec(label, label))
        seen: set[str] = set()
        deduped: list[InstanceSpec] = []
        for spec in specs:
            if spec.label in seen:
                continue
            seen.add(spec.label)
            deduped.append(spec)
        if not deduped:
            return [InstanceSpec('Default instance', None)]
        return deduped
    finally:
        tt.close()


def load_font(font_path: Path, size: int, variation_name: str | None) -> ImageFont.FreeTypeFont:
    try:
        font = ImageFont.truetype(str(font_path), size=size, layout_engine=ImageFont.Layout.BASIC)
        if variation_name:
            font.set_variation_by_name(variation_name)
        return font
    except Exception as exc:  # pragma: no cover - message path
        raise RuntimeError(f'Failed to load {font_path} at {size}px ({variation_name or "default"}): {exc}') from exc


def text_height(draw: ImageDraw.ImageDraw, font: ImageFont.FreeTypeFont, text: str) -> int:
    left, top, right, bottom = draw.textbbox((0, 0), text, font=font)
    return bottom - top


def line(draw: ImageDraw.ImageDraw, x: int, y: int, width: int) -> int:
    draw.line((x, y, x + width, y), fill=RULE, width=1)
    return y + 16


def label(draw: ImageDraw.ImageDraw, x: int, y: int, text: str) -> int:
    font = load_font(FONT_PATH, 20, CURRENT_VARIATION)
    draw.text((x, y), text, font=font, fill=MUTED)
    return y + text_height(draw, font, text) + 8


def sample(draw: ImageDraw.ImageDraw, x: int, y: int, text: str, size: int, fill: str = FG, bg: str | None = None, pad: int = 0) -> int:
    font = load_font(FONT_PATH, size, CURRENT_VARIATION)
    bbox = draw.textbbox((0, 0), text, font=font)
    ink_w = bbox[2] - bbox[0]
    ink_h = bbox[3] - bbox[1]
    if bg is not None:
        draw.rectangle((x - pad, y - pad, x + ink_w + pad, y + ink_h + pad), fill=bg)
    draw.text((x - bbox[0], y - bbox[1]), text, font=font, fill=fill)
    return y + ink_h + LINE_GAP


def estimate_instance_height(draw: ImageDraw.ImageDraw) -> int:
    y = 0
    y += 40
    y += 28
    for size in WATERFALL_SIZES:
        y += size + 18
    y += 28
    y += 30 + 92
    y += 28
    y += 30 + 220
    y += 28
    y += 30 + len(SPACING) * 64
    y += 28
    y += 30 + sum(size + 26 for size in REVERSE_SIZES)
    y += 28
    y += 30 + 180
    return y


def draw_ui_mock(draw: ImageDraw.ImageDraw, x: int, y: int) -> int:
    button_font = load_font(FONT_PATH, 16, CURRENT_VARIATION)
    menu_font = load_font(FONT_PATH, 14, CURRENT_VARIATION)
    dialog_font = load_font(FONT_PATH, 14, CURRENT_VARIATION)

    draw.rounded_rectangle((x, y, x + 180, y + 44), radius=10, fill=BUTTON_BG)
    bbox = draw.textbbox((0, 0), UI_LINES[0][1], font=button_font)
    button_text_x = x + (180 - (bbox[2] - bbox[0])) // 2
    button_text_y = y + (44 - (bbox[3] - bbox[1])) // 2 - 1
    draw.text((button_text_x, button_text_y), UI_LINES[0][1], font=button_font, fill=BUTTON_FG)
    y += 64

    draw.rounded_rectangle((x, y, x + 300, y + 38), radius=8, fill=MENU_BG, outline=RULE)
    draw.text((x + 14, y + 9), UI_LINES[1][1], font=menu_font, fill=FG)
    y += 62

    draw.rounded_rectangle((x, y, x + 560, y + 108), radius=12, fill='#ffffff', outline=RULE)
    dialog_y = y + 14
    for _, text, _ in UI_LINES[2:]:
        draw.text((x + 16, dialog_y), text, font=dialog_font, fill=FG)
        dialog_y += text_height(draw, dialog_font, text) + 10
    return y + 124


def render_instance(draw: ImageDraw.ImageDraw, x: int, y: int, instance: InstanceSpec) -> int:
    title_font = load_font(FONT_PATH, 30, CURRENT_VARIATION)
    draw.text((x, y), instance.label, font=title_font, fill=FG)
    y += text_height(draw, title_font, instance.label) + 12
    y = line(draw, x, y, CANVAS_WIDTH - (PADDING * 2))

    y = label(draw, x, y, 'Waterfall')
    for size in WATERFALL_SIZES:
        size_font = load_font(FONT_PATH, 16, CURRENT_VARIATION)
        draw.text((x, y + 4), f'{size:>2}px', font=size_font, fill=MUTED)
        sample_font = load_font(FONT_PATH, size, CURRENT_VARIATION)
        draw.text((x + 64, y), PANGRAM, font=sample_font, fill=FG)
        y += size + 12
    y += SECTION_GAP

    y = label(draw, x, y, 'Ambiguous set')
    y = sample(draw, x, y, AMBIGUOUS, 72)
    y += SECTION_GAP

    y = label(draw, x, y, 'Joins')
    y = sample(draw, x, y, JOINS, 200)
    y += SECTION_GAP

    y = label(draw, x, y, 'Spacing')
    for text in SPACING:
        y = sample(draw, x, y, text, 54)
    y += SECTION_GAP

    y = label(draw, x, y, 'Reverse')
    for size in REVERSE_SIZES:
        font = load_font(FONT_PATH, size, CURRENT_VARIATION)
        bbox = draw.textbbox((0, 0), PANGRAM, font=font)
        height = (bbox[3] - bbox[1]) + 24
        width = (bbox[2] - bbox[0]) + 24
        draw.rectangle((x, y, x + width, y + height), fill=REVERSE_BG)
        draw.text((x + 12, y + 12), PANGRAM, font=font, fill=REVERSE_FG)
        y += height + 10
    y += SECTION_GAP

    y = label(draw, x, y, 'UI mock')
    y = draw_ui_mock(draw, x, y)
    return y


def render_sheet(font_path: Path, out_path: Path) -> None:
    global FONT_PATH
    global CURRENT_VARIATION
    FONT_PATH = font_path
    instances = discover_instances(font_path)
    instance_height = estimate_instance_height(ImageDraw.Draw(Image.new('RGB', (16, 16))))
    height = PADDING * 2 + len(instances) * instance_height + max(0, len(instances) - 1) * INSTANCE_GAP
    image = Image.new('RGB', (CANVAS_WIDTH, height), BG)
    draw = ImageDraw.Draw(image)

    heading_font = load_font(font_path, 36, None)
    sub_font = load_font(font_path, 18, None)
    heading = font_path.name
    draw.text((PADDING, PADDING), heading, font=heading_font, fill=FG)
    sub = 'Named instances' if len(instances) > 1 else 'Single instance'
    draw.text((PADDING, PADDING + 46), sub, font=sub_font, fill=MUTED)

    y = PADDING + 86
    for instance in instances:
        CURRENT_VARIATION = instance.variation_name
        y = render_instance(draw, PADDING, y, instance)
        y += INSTANCE_GAP

    out_path.parent.mkdir(parents=True, exist_ok=True)
    image.save(out_path, format='PNG', optimize=False, compress_level=9)


FONT_PATH = Path('.')
CURRENT_VARIATION: str | None = None


def main() -> int:
    args = parse_args()
    font_path = Path(args.font)
    out_path = Path(args.out)
    if not font_path.is_file():
        return fail(f'Font not found: {font_path}')
    try:
        render_sheet(font_path, out_path)
    except Exception as exc:
        return fail(str(exc))
    print(f'Wrote {out_path}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
