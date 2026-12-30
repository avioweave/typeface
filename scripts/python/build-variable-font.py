#!/usr/bin/env python3
"""Build Kognabo-Variable.ttf from the four static masters.

Axes:
  wght  400 (Regular) – 700 (Bold)
  ital  0 (Upright)   – 1 (Italic)

Masters:
  Regular     (wght=400, ital=0)
  Bold        (wght=700, ital=0)
  Italic      (wght=400, ital=1)
  BoldItalic  (wght=700, ital=1)

Steps:
  1. Open all four CFF masters.
  2. Equalise glyph sets (Regular has extra alternates; copy them into others).
  3. Fix OS/2 weight class and style flags per master.
  4. Convert CFF outlines to TrueType (glyf) for broad variable-font support.
  5. Build the variable font via fontTools.varLib.
  6. Add a STAT table so applications can identify named instances.

Usage: python3 scripts/python/build-variable-font.py [--output fonts/Kognabo-Variable.ttf]
"""

import argparse
import copy
import os
import sys

from fontTools.cu2qu.cu2qu import curve_to_quadratic
from fontTools.designspaceLib import (
    AxisDescriptor,
    DesignSpaceDocument,
    SourceDescriptor,
)
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib import build as varLibBuild

from variable_master_compatibility import check_master_compatibility


REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
FONTS_DIR = os.path.join(REPO_ROOT, 'fonts')

MASTERS = [
    {'file': 'Kognabo-Regular.ttf',     'wght': 400, 'ital': 0, 'weight_class': 400, 'style': 'normal'},
    {'file': 'Kognabo-Bold.ttf',        'wght': 700, 'ital': 0, 'weight_class': 700, 'style': 'normal'},
    {'file': 'Kognabo-Italic.ttf',      'wght': 400, 'ital': 1, 'weight_class': 400, 'style': 'italic'},
    {'file': 'Kognabo-BoldItalic.ttf',  'wght': 700, 'ital': 1, 'weight_class': 700, 'style': 'italic'},
]


def load_masters():
    fonts = {}
    for m in MASTERS:
        path = os.path.join(FONTS_DIR, m['file'])
        fonts[m['file']] = TTFont(path)
    return fonts


def equalise_glyph_sets(fonts):
    """Add missing glyphs to non-Regular masters by copying from Regular."""
    regular = fonts['Kognabo-Regular.ttf']
    reg_order = regular.getGlyphOrder()
    reg_cff = regular['CFF '].cff.topDictIndex[0]
    reg_cs = reg_cff.CharStrings
    reg_hmtx = regular['hmtx']

    for m in MASTERS[1:]:
        font = fonts[m['file']]
        font_order = set(font.getGlyphOrder())
        missing = [g for g in reg_order if g not in font_order]
        if not missing:
            continue

        cff = font['CFF '].cff.topDictIndex[0]
        cs = cff.CharStrings
        hmtx = font['hmtx']

        new_order = list(font.getGlyphOrder()) + missing
        font.setGlyphOrder(new_order)

        for gname in missing:
            src_charstring = reg_cs[gname]
            new_cs = copy.deepcopy(src_charstring)

            idx = len(cs.charStringsIndex)
            cs.charStringsIndex.append(new_cs)
            cs.charStrings[gname] = idx
            new_cs.parent = cs

            cff.charset.append(gname)

            if gname in reg_hmtx.metrics:
                hmtx.metrics[gname] = reg_hmtx.metrics[gname]

        print(f'  Added {len(missing)} glyphs to {m["file"]}')


def normalise_gsub(fonts):
    """Copy Regular's GSUB table to all other masters.

    The static masters use different glyph name targets in their GSUB
    lookups (Regular references concept-5 alternates like f_f_i.5 and
    digit0.tnum.9, while Bold/Italic use base names). Since all concept
    alternates have been added to every master during glyph equalization,
    we can simply share one identical GSUB across all masters.
    """
    regular = fonts['Kognabo-Regular.ttf']
    reg_gsub = regular['GSUB']

    for m in MASTERS[1:]:
        font = fonts[m['file']]
        font['GSUB'] = copy.deepcopy(reg_gsub)
        print(f'  Copied GSUB to {m["file"]}')


def normalise_gpos(fonts):
    """Copy Regular's kerning table before variable-font interpolation."""
    regular = fonts['Kognabo-Regular.ttf']
    reg_gpos = regular['GPOS']

    for m in MASTERS[1:]:
        font = fonts[m['file']]
        font['GPOS'] = copy.deepcopy(reg_gpos)
        print(f'  Copied GPOS to {m["file"]}')


def fix_os2_metadata(fonts):
    """Set correct usWeightClass and fsSelection for each master."""
    for m in MASTERS:
        font = fonts[m['file']]
        os2 = font['OS/2']
        head = font['head']

        os2.usWeightClass = m['weight_class']
        if os2.version < 4:
            os2.version = 4

        fs = 0x0080  # USE_TYPO_METRICS (bit 7) always set
        mac = 0x0000

        if m['weight_class'] >= 700:
            fs |= 0x0020  # BOLD (bit 5)
            mac |= 0x0001
        if m['style'] == 'italic':
            fs |= 0x0001  # ITALIC (bit 0)
            mac |= 0x0002
        if m['weight_class'] == 400 and m['style'] == 'normal':
            fs |= 0x0040  # REGULAR (bit 6)

        os2.fsSelection = fs
        head.macStyle = mac


def cff_to_glyf(font):
    """Convert a CFF-outline font to glyf+loca TrueType outlines."""
    from fontTools.pens.cu2quPen import Cu2QuPen
    from fontTools.ttLib.tables._g_l_y_f import table__g_l_y_f, Glyph

    glyph_order = font.getGlyphOrder()
    glyph_set = font.getGlyphSet()
    upm = font['head'].unitsPerEm
    max_err = upm * 0.001

    glyphs = {}
    for gname in glyph_order:
        pen = TTGlyphPen(glyph_set)
        try:
            cu2qu_pen = Cu2QuPen(pen, max_err, reverse_direction=True)
            glyph_set[gname].draw(cu2qu_pen)
            glyphs[gname] = pen.glyph()
        except Exception:
            glyphs[gname] = Glyph()

    glyf = table__g_l_y_f()
    glyf.glyphs = glyphs
    glyf.glyphOrder = glyph_order

    font['glyf'] = glyf
    from fontTools.ttLib import newTable
    font['loca'] = newTable('loca')

    del font['CFF ']
    if 'CFF2' in font:
        del font['CFF2']

    font['head'].glyphDataFormat = 0

    maxp = font['maxp']
    maxp.version = 0x00010000
    maxp.numGlyphs = len(glyph_order)

    return font


def build_designspace(fonts, temp_dir):
    """Build an in-memory designspace with two axes and four sources."""
    ds = DesignSpaceDocument()

    wght = AxisDescriptor()
    wght.name = 'Weight'
    wght.tag = 'wght'
    wght.minimum = 400
    wght.default = 400
    wght.maximum = 700
    ds.addAxis(wght)

    ital = AxisDescriptor()
    ital.name = 'Italic'
    ital.tag = 'ital'
    ital.minimum = 0
    ital.default = 0
    ital.maximum = 1
    ds.addAxis(ital)

    for m in MASTERS:
        src = SourceDescriptor()
        src.font = fonts[m['file']]
        src.familyName = 'Kognabo'
        src.styleName = m['file'].replace('Kognabo-', '').replace('.ttf', '')
        src.location = {'Weight': m['wght'], 'Italic': m['ital']}
        src.filename = os.path.join(temp_dir, m['file'])

        if m['wght'] == 400 and m['ital'] == 0:
            src.copyLib = True
            src.copyInfo = True
            src.copyFeatures = True
            src.copyGroups = True

        ds.addSource(src)

    instances = [
        ('Regular',     'Kognabo', 'Regular',     {'Weight': 400, 'Italic': 0}),
        ('Bold',        'Kognabo', 'Bold',        {'Weight': 700, 'Italic': 0}),
        ('Italic',      'Kognabo', 'Italic',      {'Weight': 400, 'Italic': 1}),
        ('Bold Italic', 'Kognabo', 'Bold Italic', {'Weight': 700, 'Italic': 1}),
    ]
    for inst_name, fam, style, loc in instances:
        from fontTools.designspaceLib import InstanceDescriptor
        inst = InstanceDescriptor()
        inst.name = inst_name
        inst.familyName = fam
        inst.styleName = style
        inst.location = loc
        ds.addInstance(inst)

    return ds


def add_stat_table(font):
    """Add a STAT table with axis values for named instances."""
    from fontTools.otlLib.builder import buildStatTable

    buildStatTable(
        font,
        axes=[
            {
                'tag': 'wght',
                'name': 'Weight',
                'values': [
                    {'name': 'Regular', 'value': 400, 'linkedValue': 700, 'flags': 0x0002},
                    {'name': 'Bold', 'value': 700},
                ],
            },
            {
                'tag': 'ital',
                'name': 'Italic',
                'values': [
                    {'name': 'Upright', 'value': 0, 'flags': 0x0002},
                    {'name': 'Italic', 'value': 1},
                ],
            },
        ],
    )


def update_name_table(font):
    """Update name table entries for the variable font."""
    name = font['name']
    name.setName('Kognabo', 1, 3, 1, 0x0409)
    name.setName('Regular', 2, 3, 1, 0x0409)
    name.setName('Kognabo Variable', 4, 3, 1, 0x0409)
    name.setName('KognaboVariable', 6, 3, 1, 0x0409)


def main():
    parser = argparse.ArgumentParser(description='Build Kognabo variable font')
    parser.add_argument(
        '--output', '-o',
        default=os.path.join(FONTS_DIR, 'Kognabo-Variable.ttf'),
        help='Output path (default: fonts/Kognabo-Variable.ttf)',
    )
    parser.add_argument(
        '--check-masters',
        action='store_true',
        help='Verify that every incompatible master is explicitly reviewed',
    )
    parser.add_argument(
        '--report',
        help='Write a JSON compatibility report to this path',
    )
    args = parser.parse_args()

    print('Loading masters...')
    fonts = load_masters()

    print('Equalising glyph sets...')
    equalise_glyph_sets(fonts)

    print('Normalising GSUB tables...')
    normalise_gsub(fonts)

    print('Normalising GPOS tables...')
    normalise_gpos(fonts)

    print('Fixing OS/2 metadata...')
    fix_os2_metadata(fonts)

    print('Converting CFF to TrueType outlines...')
    for m in MASTERS:
        print(f'  {m["file"]}')
        cff_to_glyf(fonts[m['file']])

    print('Checking master compatibility...')
    check_master_compatibility(fonts, MASTERS, args.report)
    if args.check_masters:
        return

    print('Building designspace...')
    import tempfile
    with tempfile.TemporaryDirectory() as temp_dir:
        for m in MASTERS:
            path = os.path.join(temp_dir, m['file'])
            fonts[m['file']].save(path)

        ds = build_designspace(fonts, temp_dir)
        ds.filename = os.path.join(temp_dir, 'Kognabo.designspace')

        print('Building variable font...')
        vf, _, _ = varLibBuild(ds)

    vf.sfntVersion = '\x00\x01\x00\x00'

    print('Adding STAT table...')
    add_stat_table(vf)

    print('Updating name table...')
    update_name_table(vf)

    # Pin timestamps for reproducible builds
    vf.recalcTimestamp = False
    # OpenType timestamps count seconds from 1904. Unix epoch is stable and
    # avoids fontTools treating the 1904 epoch as an accidental Unix value.
    vf['head'].created = 2_082_844_800
    vf['head'].modified = 2_082_844_800

    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    vf.save(args.output)
    size_kb = os.path.getsize(args.output) / 1024
    print(f'Saved {args.output} ({size_kb:.1f} KB)')


if __name__ == '__main__':
    main()
