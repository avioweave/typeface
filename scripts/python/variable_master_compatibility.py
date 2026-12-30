"""Inventory the glyphs intentionally excluded from variable-font interpolation."""

import json
import os


MANIFEST = os.path.join(os.path.dirname(__file__), 'variable_master_compatibility.json')


def reviewed_exclusions():
    with open(MANIFEST, encoding='utf-8') as handle:
        manifest = json.load(handle)
    return set(manifest['glyphs'])


def find_incompatible_glyphs(fonts, masters):
    """Return glyphs varLib would skip because master controls differ."""
    master_data = [
        (fonts[master['file']]['glyf'], fonts[master['file']]['hmtx'].metrics)
        for master in masters
    ]
    glyphs = fonts[masters[0]['file']].getGlyphOrder()
    incompatible = set()

    for glyph in glyphs:
        data = [glyf._getCoordinatesAndControls(glyph, metrics, None) for glyf, metrics in master_data]
        if data[0][1].numberOfContours != 0:
            data = [item if item[1].numberOfContours != 0 else None for item in data]
        controls = [item[1] for item in data if item is not None]
        if controls and any(control != controls[0] for control in controls[1:]):
            incompatible.add(glyph)
    return incompatible


def compatibility_report(actual):
    expected = reviewed_exclusions()
    return {
        'expected': sorted(expected),
        'observed': sorted(actual),
        'unreviewed': sorted(actual - expected),
        'stale': sorted(expected - actual),
        'status': 'pass' if actual == expected else 'fail',
    }


def assert_expected_exclusions(actual, report_path=None):
    report = compatibility_report(actual)
    if report_path:
        with open(report_path, 'w', encoding='utf-8') as handle:
            json.dump(report, handle, indent=2)
            handle.write('\n')

    if report['unreviewed'] or report['stale']:
        parts = []
        if report['unreviewed']:
            parts.append(f"unreviewed incompatible masters: {', '.join(report['unreviewed'])}")
        if report['stale']:
            parts.append(f"stale compatibility exclusions: {', '.join(report['stale'])}")
        raise RuntimeError('; '.join(parts))


def check_master_compatibility(fonts, masters, report_path=None):
    actual = find_incompatible_glyphs(fonts, masters)
    assert_expected_exclusions(actual, report_path)
    print(f'  Accepted {len(actual)} reviewed incompatible master glyphs')
