#!/usr/bin/env python3
"""Validate the Mechanical direction font: OCR, rasterization, specimens, and proofs."""

import argparse
import importlib.util
import json
import shutil
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
MECHANICAL_FONT = REPO_ROOT / 'directions' / 'Kognabo-04-mechanical.ttf'
MAIN_FONTS_DIR = REPO_ROOT / 'fonts'
OUTPUT_DIR = REPO_ROOT / 'validation' / 'mechanical'
PROOFS_DIR = REPO_ROOT / 'proofs'

SMALL_SIZES = [8, 10, 12]
ALL_SIZES = [8, 10, 12, 16, 24, 36, 48]
SCRIPTS_DIR = Path(__file__).resolve().parent


def _load_module(name, filename):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS_DIR / filename)
    mod = importlib.util.module_from_spec(spec)
    # Register before exec: @dataclass resolves annotations via
    # sys.modules[cls.__module__], which is None for an unregistered module.
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def run_ocr_validation(font_path, sizes, label):
    ocr_mod = _load_module('ocr_readability_test', 'ocr-readability-test.py')
    run_tests = ocr_mod.run_tests
    results = run_tests(str(font_path), sizes)
    scored = [r for r in results if not r.get('exclude_from_avg')]
    avg = sum(r['accuracy'] for r in scored) / len(scored) if scored else 0
    return {
        'font': str(font_path.name),
        'label': label,
        'sizes': sizes,
        'average_accuracy': round(avg, 4),
        'total_runs': len(scored),
        'results': results,
    }


def run_rasterization_checks(font_path, label):
    rasterization_test = _load_module('rasterization_test', 'rasterization-test.py')
    run_tests = rasterization_test.run_tests
    GAME_SIZES = rasterization_test.GAME_SIZES
    DPI_SCALES = rasterization_test.DPI_SCALES
    results = run_tests(str(font_path), GAME_SIZES, DPI_SCALES)
    # Score through the module's own function so the metric control that
    # run_tests now applies per (size, scale) reaches this path too (#323).
    score = rasterization_test.score_pairs(results)
    derived = rasterization_test.score_derived(results)
    return {
        'font': str(font_path.name),
        'label': label,
        'pairs_tested': score['total'],
        'pairs_passed': score['passed'],
        'pairs_excluded': score['excluded'],
        'derived_tested': derived['total'],
        'derived_passed': derived['passed'],
        'derived_excluded': derived['excluded'],
        'empty_glyphs': len(results['empty_glyphs']),
        'details': results,
    }


def generate_proof(font_path, out_path):
    proof_sheet = _load_module('proof_sheet', 'proof-sheet.py')
    proof_sheet.render_sheet(font_path, out_path)


def find_main_fonts():
    if not MAIN_FONTS_DIR.is_dir():
        return []
    return sorted(MAIN_FONTS_DIR.glob('Kognabo-*.ttf'))


def main():
    parser = argparse.ArgumentParser(description='Validate Mechanical direction font')
    parser.add_argument('--json', action='store_true', help='Output JSON report')
    parser.add_argument('--skip-ocr', action='store_true', help='Skip OCR tests (requires tesseract)')
    parser.add_argument('--skip-proofs', action='store_true', help='Skip proof sheet generation')
    args = parser.parse_args()

    has_tesseract = shutil.which('tesseract') is not None

    if not MECHANICAL_FONT.is_file():
        print(f'Mechanical direction font not found: {MECHANICAL_FONT}', file=sys.stderr)
        sys.exit(1)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    report = {
        'mechanical_font': str(MECHANICAL_FONT.name),
        'ocr': [],
        'rasterization': [],
        'proofs': [],
    }

    fonts_to_test = [('mechanical', MECHANICAL_FONT)]
    for f in find_main_fonts():
        style = f.stem.replace('Kognabo-', '')
        if style in ('Variable',):
            continue
        fonts_to_test.append((style.lower(), f))

    if not args.skip_ocr and has_tesseract:
        for label, font_path in fonts_to_test:
            ocr_result = run_ocr_validation(font_path, ALL_SIZES, label)
            report['ocr'].append(ocr_result)

            small_result = run_ocr_validation(font_path, SMALL_SIZES, f'{label}-small')
            report['ocr'].append(small_result)
    elif not has_tesseract and not args.skip_ocr:
        print('WARNING: tesseract not installed, skipping OCR validation', file=sys.stderr)
        report['ocr_skipped'] = 'tesseract not available'

    for label, font_path in fonts_to_test:
        raster = run_rasterization_checks(font_path, label)
        report['rasterization'].append(raster)

    if not args.skip_proofs:
        proof_out = PROOFS_DIR / 'mechanical-validation.png'
        try:
            generate_proof(MECHANICAL_FONT, proof_out)
            report['proofs'].append({'font': str(MECHANICAL_FONT.name), 'path': str(proof_out)})
        except Exception as exc:
            report['proofs'].append({'font': str(MECHANICAL_FONT.name), 'error': str(exc)})

    report_path = OUTPUT_DIR / 'report.json'
    with open(report_path, 'w') as f:
        json.dump(report, f, indent=2)

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(f'Mechanical Direction Validation Report')
        print('=' * 50)

        if report.get('ocr'):
            print(f'\nOCR Validation ({len(report["ocr"])} runs):')
            for ocr in report['ocr']:
                status = 'PASS' if ocr['average_accuracy'] >= 0.45 else 'FAIL'
                print(f'  [{status}] {ocr["label"]}: avg accuracy {ocr["average_accuracy"]:.1%} '
                      f'({ocr["total_runs"]} tests, sizes {ocr["sizes"]})')
        elif report.get('ocr_skipped'):
            print(f'\nOCR: skipped ({report["ocr_skipped"]})')

        print(f'\nRasterization ({len(report["rasterization"])} fonts):')
        for raster in report['rasterization']:
            ok = (raster['pairs_passed'] == raster['pairs_tested']
                  and raster['derived_passed'] == raster['derived_tested']
                  and raster['empty_glyphs'] == 0)
            status = 'PASS' if ok else 'FAIL'
            excluded = raster.get('pairs_excluded', 0)
            suffix = f', {excluded} unscored (metric control)' if excluded else ''
            print(f'  [{status}] {raster["label"]}: {raster["pairs_passed"]}/{raster["pairs_tested"]} '
                  f'pairs distinct, {raster["derived_passed"]}/{raster["derived_tested"]} '
                  f'derived pairs, {raster["empty_glyphs"]} empty glyphs{suffix}')

        if report['proofs']:
            print(f'\nProof sheets:')
            for proof in report['proofs']:
                if 'error' in proof:
                    print(f'  [FAIL] {proof["font"]}: {proof["error"]}')
                else:
                    print(f'  [OK] {proof["path"]}')

        print(f'\nFull report: {report_path}')

    failures = 0
    for raster in report['rasterization']:
        if (raster['pairs_passed'] < raster['pairs_tested']
                or raster['derived_passed'] < raster['derived_tested']
                or raster['empty_glyphs'] > 0):
            failures += 1
    for ocr in report.get('ocr', []):
        if ocr['average_accuracy'] < 0.45:
            failures += 1
    # A proof sheet that raised printed [FAIL] and exited 0 until #323: nothing
    # read report['proofs']. That is why #321 sat unnoticed for 14 days.
    for proof in report['proofs']:
        if 'error' in proof:
            failures += 1

    if failures:
        sys.exit(1)


if __name__ == '__main__':
    main()
