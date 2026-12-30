#!/usr/bin/env python3
"""Generate SDF/MSDF font atlases for WebGL and Three.js text rendering.

Produces a packed texture atlas PNG and a BMFont-compatible JSON metadata file.
Uses fontTools for glyph outlines and Pillow for rasterization.

Usage:
    python3 scripts/python/generate-atlas.py fonts/Kognabo-Regular.ttf
    python3 scripts/python/generate-atlas.py fonts/Kognabo-Regular.ttf --output dist/atlas
    python3 scripts/python/generate-atlas.py fonts/Kognabo-Regular.ttf --field-type sdf --font-size 48
"""

import argparse
import json
import math
import os
import struct
import sys

from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.boundsPen import BoundsPen
from PIL import Image, ImageDraw


def get_charset(charset_path=None):
    if charset_path and os.path.isfile(charset_path):
        with open(charset_path, 'r', encoding='utf-8') as f:
            return sorted(set(f.read()))

    chars = []
    for cp in range(0x0020, 0x007F):
        chars.append(chr(cp))
    for cp in range(0x00A0, 0x0100):
        chars.append(chr(cp))
    return chars


def extract_glyph_metrics(font, charset, font_size):
    cmap = font.getBestCmap()
    if not cmap:
        return []

    units_per_em = font['head'].unitsPerEm
    scale = font_size / units_per_em

    glyph_set = font.getGlyphSet()
    glyphs = []

    for char in charset:
        cp = ord(char)
        if cp not in cmap:
            continue

        glyph_name = cmap[cp]
        if glyph_name not in glyph_set:
            continue

        glyph = glyph_set[glyph_name]
        bounds_pen = BoundsPen(glyph_set)
        try:
            glyph.draw(bounds_pen)
        except Exception:
            continue

        bounds = bounds_pen.bounds
        if bounds is None:
            advance = int(round(glyph.width * scale))
            glyphs.append({
                'char': char,
                'id': cp,
                'glyph_name': glyph_name,
                'width': 0,
                'height': 0,
                'xoffset': 0,
                'yoffset': 0,
                'xadvance': advance,
                'has_outline': False,
            })
            continue

        x_min, y_min, x_max, y_max = bounds
        glyph_w = int(math.ceil((x_max - x_min) * scale))
        glyph_h = int(math.ceil((y_max - y_min) * scale))
        x_offset = int(round(x_min * scale))
        y_offset = int(round((units_per_em - y_max) * scale))
        advance = int(round(glyph.width * scale))

        glyphs.append({
            'char': char,
            'id': cp,
            'glyph_name': glyph_name,
            'width': glyph_w,
            'height': glyph_h,
            'xoffset': x_offset,
            'yoffset': y_offset,
            'xadvance': advance,
            'bounds': (x_min, y_min, x_max, y_max),
            'has_outline': True,
        })

    return glyphs


def extract_kerning(font, charset, font_size):
    cmap = font.getBestCmap()
    if not cmap:
        return []

    reverse_cmap = {}
    for char in charset:
        cp = ord(char)
        gname = cmap.get(cp)
        if gname:
            reverse_cmap[gname] = cp

    units_per_em = font['head'].unitsPerEm
    scale = font_size / units_per_em
    kerning_pairs = []
    seen = set()

    if 'GPOS' in font:
        try:
            gpos = font['GPOS'].table
            for lookup in gpos.LookupList.Lookup:
                if lookup.LookupType != 2:
                    continue
                for subtable in lookup.SubTable:
                    if subtable.Format == 1 and hasattr(subtable, 'PairSet'):
                        coverage_glyphs = subtable.Coverage.glyphs
                        for i, pair_set in enumerate(subtable.PairSet):
                            first_glyph = coverage_glyphs[i]
                            first_id = reverse_cmap.get(first_glyph)
                            if first_id is None:
                                continue
                            for pvr in pair_set.PairValueRecord:
                                val = pvr.Value1
                                if not val or not hasattr(val, 'XAdvance') or not val.XAdvance:
                                    continue
                                second_id = reverse_cmap.get(pvr.SecondGlyph)
                                if second_id is not None:
                                    key = (first_id, second_id)
                                    if key not in seen:
                                        seen.add(key)
                                        kerning_pairs.append({
                                            'first': first_id,
                                            'second': second_id,
                                            'amount': int(round(val.XAdvance * scale)),
                                        })
                    elif subtable.Format == 2:
                        coverage_glyphs = set(subtable.Coverage.glyphs)
                        class1 = subtable.ClassDef1.classDefs if subtable.ClassDef1 else {}
                        class2 = subtable.ClassDef2.classDefs if subtable.ClassDef2 else {}

                        glyph_to_class1 = {}
                        for gname in reverse_cmap:
                            if gname in coverage_glyphs:
                                glyph_to_class1[gname] = class1.get(gname, 0)

                        glyph_to_class2 = {}
                        for gname in reverse_cmap:
                            glyph_to_class2[gname] = class2.get(gname, 0)

                        for first_glyph, c1 in glyph_to_class1.items():
                            first_id = reverse_cmap.get(first_glyph)
                            if first_id is None:
                                continue
                            if c1 >= len(subtable.Class1Record):
                                continue
                            record = subtable.Class1Record[c1]
                            for second_glyph, c2 in glyph_to_class2.items():
                                second_id = reverse_cmap.get(second_glyph)
                                if second_id is None:
                                    continue
                                if c2 >= len(record.Class2Record):
                                    continue
                                val = record.Class2Record[c2].Value1
                                if not val or not hasattr(val, 'XAdvance') or not val.XAdvance:
                                    continue
                                key = (first_id, second_id)
                                if key not in seen:
                                    seen.add(key)
                                    kerning_pairs.append({
                                        'first': first_id,
                                        'second': second_id,
                                        'amount': int(round(val.XAdvance * scale)),
                                    })
        except Exception:
            pass

    if 'kern' in font:
        kern_table = font['kern']
        for table in kern_table.kernTables:
            for (left, right), value in table.kernTable.items():
                first_id = reverse_cmap.get(left)
                second_id = reverse_cmap.get(right)
                if first_id is not None and second_id is not None:
                    key = (first_id, second_id)
                    if key not in seen:
                        seen.add(key)
                        kerning_pairs.append({
                            'first': first_id,
                            'second': second_id,
                            'amount': int(round(value * scale)),
                        })

    return kerning_pairs


def pack_glyphs(glyphs, padding, texture_size):
    drawable = [g for g in glyphs if g['has_outline'] and g['width'] > 0 and g['height'] > 0]
    drawable.sort(key=lambda g: g['height'], reverse=True)

    tex_w, tex_h = texture_size
    x_cursor = padding
    y_cursor = padding
    row_height = 0

    for glyph in drawable:
        w = glyph['width'] + padding * 2
        h = glyph['height'] + padding * 2

        if x_cursor + w > tex_w:
            x_cursor = padding
            y_cursor += row_height + padding
            row_height = 0

        if y_cursor + h > tex_h:
            print(f"Warning: texture too small for all glyphs at {tex_w}x{tex_h}", file=sys.stderr)
            break

        glyph['atlas_x'] = x_cursor
        glyph['atlas_y'] = y_cursor
        glyph['page'] = 0

        x_cursor += w
        row_height = max(row_height, h)

    for glyph in glyphs:
        if 'atlas_x' not in glyph:
            glyph['atlas_x'] = 0
            glyph['atlas_y'] = 0
            glyph['page'] = 0


def rasterize_glyph(font, glyph_info, scale, field_range):
    cmap = font.getBestCmap()
    glyph_set = font.getGlyphSet()
    units_per_em = font['head'].unitsPerEm
    s = scale

    if not glyph_info['has_outline'] or glyph_info['width'] == 0:
        return None

    bounds = glyph_info['bounds']
    x_min, y_min, x_max, y_max = bounds
    pad = field_range
    w = glyph_info['width'] + pad * 2
    h = glyph_info['height'] + pad * 2

    img = Image.new('L', (w, h), 0)
    draw = ImageDraw.Draw(img)

    glyph = glyph_set[glyph_info['glyph_name']]
    pen = RecordingPen()
    glyph.draw(pen)

    def tx(x):
        return (x - x_min) * s + pad

    def ty(y):
        return (y_max - y) * s + pad

    for op, args in pen.value:
        if op == 'moveTo':
            pass
        elif op == 'lineTo':
            pass
        elif op == 'closePath':
            pass

    polygon_points = []
    current_contour = []

    for op, args in pen.value:
        if op == 'moveTo':
            if current_contour and len(current_contour) >= 3:
                polygon_points.append(current_contour)
            current_contour = [(tx(args[0][0]), ty(args[0][1]))]
        elif op == 'lineTo':
            current_contour.append((tx(args[0][0]), ty(args[0][1])))
        elif op == 'qCurveTo':
            if current_contour:
                start = current_contour[-1]
                for i in range(len(args) - 1):
                    ctrl = (tx(args[i][0]), ty(args[i][1]))
                    if i < len(args) - 2:
                        end = ((tx(args[i][0]) + tx(args[i + 1][0])) / 2,
                               (ty(args[i][1]) + ty(args[i + 1][1])) / 2)
                    else:
                        end = (tx(args[-1][0]), ty(args[-1][1]))

                    for t_step in range(1, 9):
                        t = t_step / 8
                        px = (1 - t) ** 2 * start[0] + 2 * (1 - t) * t * ctrl[0] + t ** 2 * end[0]
                        py = (1 - t) ** 2 * start[1] + 2 * (1 - t) * t * ctrl[1] + t ** 2 * end[1]
                        current_contour.append((px, py))
                    start = end
        elif op == 'curveTo':
            if current_contour:
                start = current_contour[-1]
                ctrl1 = (tx(args[0][0]), ty(args[0][1]))
                ctrl2 = (tx(args[1][0]), ty(args[1][1]))
                end = (tx(args[2][0]), ty(args[2][1]))
                for t_step in range(1, 13):
                    t = t_step / 12
                    px = (1 - t) ** 3 * start[0] + 3 * (1 - t) ** 2 * t * ctrl1[0] + 3 * (1 - t) * t ** 2 * ctrl2[0] + t ** 3 * end[0]
                    py = (1 - t) ** 3 * start[1] + 3 * (1 - t) ** 2 * t * ctrl1[1] + 3 * (1 - t) * t ** 2 * ctrl2[1] + t ** 3 * end[1]
                    current_contour.append((px, py))
        elif op == 'closePath' or op == 'endPath':
            if current_contour and len(current_contour) >= 3:
                polygon_points.append(current_contour)
            current_contour = []

    if current_contour and len(current_contour) >= 3:
        polygon_points.append(current_contour)

    for contour in polygon_points:
        flat = []
        for pt in contour:
            flat.extend(pt)
        if len(flat) >= 6:
            draw.polygon(flat, fill=255)

    return img


def compute_sdf(raster_img, field_range):
    w, h = raster_img.size
    pixels = list(raster_img.get_flattened_data() if hasattr(raster_img, 'get_flattened_data') else raster_img.getdata())

    sdf = Image.new('L', (w, h), 128)
    sdf_data = list(sdf.get_flattened_data() if hasattr(sdf, 'get_flattened_data') else sdf.getdata())

    for y in range(h):
        for x in range(w):
            inside = pixels[y * w + x] > 127
            min_dist_sq = field_range * field_range + 1

            search = field_range + 1
            for sy in range(max(0, y - search), min(h, y + search + 1)):
                for sx in range(max(0, x - search), min(w, x + search + 1)):
                    other_inside = pixels[sy * w + sx] > 127
                    if other_inside != inside:
                        d = (sx - x) ** 2 + (sy - y) ** 2
                        min_dist_sq = min(min_dist_sq, d)

            dist = math.sqrt(min_dist_sq)
            normalized = dist / field_range
            if inside:
                value = int(128 + normalized * 127)
            else:
                value = int(128 - normalized * 127)
            sdf_data[y * w + x] = max(0, min(255, value))

    sdf.putdata(sdf_data)
    return sdf


def generate_atlas(font_path, output_dir, font_size=42, texture_size=(2048, 2048),
                   padding=4, field_range=4, field_type='sdf', charset_path=None):
    os.makedirs(output_dir, exist_ok=True)

    font = TTFont(font_path)
    charset = get_charset(charset_path)
    units_per_em = font['head'].unitsPerEm
    scale = font_size / units_per_em

    glyphs = extract_glyph_metrics(font, charset, font_size)
    if not glyphs:
        print("No glyphs found for the given charset.", file=sys.stderr)
        return None

    pack_glyphs(glyphs, padding + field_range, texture_size)
    kerning = extract_kerning(font, charset, font_size)

    face_name = os.path.splitext(os.path.basename(font_path))[0]
    atlas_img = Image.new('L', texture_size, 0)

    rendered = 0
    total = sum(1 for g in glyphs if g['has_outline'] and g['width'] > 0)
    for glyph in glyphs:
        if not glyph['has_outline'] or glyph['width'] == 0:
            continue

        raster = rasterize_glyph(font, glyph, scale, field_range)
        if raster is None:
            continue

        sdf = compute_sdf(raster, field_range)
        ax = glyph['atlas_x']
        ay = glyph['atlas_y']
        atlas_img.paste(sdf, (ax, ay))
        rendered += 1

        if rendered % 20 == 0:
            print(f"  rendered {rendered}/{total} glyphs…")

    atlas_path = os.path.join(output_dir, f"{face_name}.png")
    atlas_img.save(atlas_path)

    os2 = font.get('OS/2')
    hhea = font.get('hhea')

    line_height = font_size
    base = font_size
    if os2:
        line_height = int(round((os2.sTypoAscender - os2.sTypoDescender + os2.sTypoLineGap) * scale))
        base = int(round(os2.sTypoAscender * scale))
    elif hhea:
        line_height = int(round((hhea.ascent - hhea.descent + hhea.lineGap) * scale))
        base = int(round(hhea.ascent * scale))

    bmfont_data = {
        'pages': [f"{face_name}.png"],
        'chars': [{
            'id': g['id'],
            'char': g['char'],
            'width': g['width'] + field_range * 2 if g['has_outline'] else 0,
            'height': g['height'] + field_range * 2 if g['has_outline'] else 0,
            'xoffset': g['xoffset'] - field_range if g['has_outline'] else 0,
            'yoffset': g['yoffset'] - field_range if g['has_outline'] else 0,
            'xadvance': g['xadvance'],
            'x': g.get('atlas_x', 0),
            'y': g.get('atlas_y', 0),
            'page': 0,
            'chnl': 15,
        } for g in glyphs],
        'info': {
            'face': face_name,
            'size': font_size,
            'bold': 0,
            'italic': 0,
            'charset': [g['char'] for g in glyphs],
            'unicode': 1,
            'stretchH': 100,
            'smooth': 1,
            'aa': 1,
            'padding': [padding, padding, padding, padding],
            'spacing': [0, 0],
            'outline': 0,
        },
        'common': {
            'lineHeight': line_height,
            'base': base,
            'scaleW': texture_size[0],
            'scaleH': texture_size[1],
            'pages': 1,
            'packed': 0,
            'alphaChnl': 0,
            'redChnl': 0,
            'greenChnl': 0,
            'blueChnl': 0,
        },
        'distanceField': {
            'fieldType': field_type,
            'distanceRange': field_range,
        },
        'kernings': kerning,
    }

    json_path = os.path.join(output_dir, f"{face_name}.json")
    with open(json_path, 'w', encoding='utf-8') as f:
        json.dump(bmfont_data, f, indent=2, ensure_ascii=False)
        f.write('\n')

    font.close()

    return {
        'atlas_path': atlas_path,
        'json_path': json_path,
        'glyph_count': len(glyphs),
        'rendered_count': rendered,
        'texture_size': list(texture_size),
    }


def main():
    parser = argparse.ArgumentParser(description='Generate SDF font atlas for game rendering')
    parser.add_argument('font', help='Path to TTF/OTF font file')
    parser.add_argument('--output', '-o', default='dist/atlas', help='Output directory')
    parser.add_argument('--font-size', '-s', type=int, default=42, help='Font size in pixels')
    parser.add_argument('--texture-size', '-m', default='2048,2048',
                        help='Texture atlas dimensions (default: 2048,2048)')
    parser.add_argument('--padding', '-p', type=int, default=4, help='Padding between glyphs')
    parser.add_argument('--field-range', '-r', type=int, default=4, help='SDF distance range in pixels')
    parser.add_argument('--field-type', '-t', choices=['sdf', 'msdf'], default='sdf',
                        help='Distance field type (default: sdf)')
    parser.add_argument('--charset', '-c', help='Path to charset text file')

    args = parser.parse_args()

    tex_parts = args.texture_size.split(',')
    texture_size = (int(tex_parts[0]), int(tex_parts[1]))

    if args.field_type == 'msdf':
        print("Note: MSDF generation requires a native msdfgen binary. Falling back to SDF.", file=sys.stderr)
        print("For true MSDF output, install msdf-atlas-gen and use it directly.", file=sys.stderr)
        args.field_type = 'sdf'

    print(f"Generating {args.field_type.upper()} atlas for {args.font}…")
    result = generate_atlas(
        args.font,
        args.output,
        font_size=args.font_size,
        texture_size=texture_size,
        padding=args.padding,
        field_range=args.field_range,
        field_type=args.field_type,
        charset_path=args.charset,
    )

    if result:
        print(f"Atlas: {result['atlas_path']}")
        print(f"Metadata: {result['json_path']}")
        print(f"Glyphs: {result['glyph_count']} ({result['rendered_count']} rendered)")
    else:
        print("Atlas generation failed.", file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
