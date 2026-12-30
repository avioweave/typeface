#!/usr/bin/env python3
"""Reject non-canonical OpenType coverage ordering in generated fonts.

fontTools emits a warning when a GSUB or GPOS Coverage table is not ordered by
its glyph IDs. Every generated family member must now be warning-free.
"""

import argparse
import subprocess
import sys
import tempfile
from pathlib import Path

WARNING = "GSUB/GPOS Coverage is not sorted by glyph ids."
BASELINE = {
    "Kognabo-Regular.ttf": 0,
    "Kognabo-Bold.ttf": 0,
    "Kognabo-Italic.ttf": 0,
    "Kognabo-BoldItalic.ttf": 0,
    "Kognabo-Mono.ttf": 0,
    "Kognabo-Variable.ttf": 0,
}


def warning_count(font_path: Path) -> int:
    with tempfile.TemporaryDirectory() as temporary_directory:
        output = Path(temporary_directory) / "font.ttx"
        result = subprocess.run(
            [sys.executable, "-m", "fontTools.ttx", "-q", "-t", "GSUB", "-t", "GPOS", "-o", str(output), str(font_path)],
            capture_output=True,
            check=False,
            text=True,
        )
    if result.returncode:
        raise RuntimeError(f"could not inspect {font_path.name}: {result.stderr.strip()}")
    return result.stderr.count(WARNING)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check GSUB/GPOS coverage-order warning baselines.")
    parser.add_argument("font_directory", nargs="?", type=Path, default=Path("fonts"))
    args = parser.parse_args(argv)

    failures = []
    for name, expected in BASELINE.items():
        font_path = args.font_directory / name
        if not font_path.is_file():
            failures.append(f"missing {font_path}")
            continue
        actual = warning_count(font_path)
        if actual != expected:
            failures.append(f"{name}: expected {expected} coverage-order warning(s), got {actual}")

    if failures:
        raise SystemExit("\n".join(failures))
    print("Coverage-order warnings: 0 across 6 generated fonts.")


if __name__ == "__main__":
    main()
