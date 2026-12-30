"""Render test strings with a font and measure OCR accuracy."""

import argparse
import json
import os
import re
import shutil
import sys

from PIL import Image, ImageDraw, ImageFont

TEST_CASES = [
    {"label": "I/l/1", "text": "Ill1 Illinois 1111"},
    {"label": "O/0", "text": "O0 OOOO 0000"},
    {"label": "S/5", "text": "S5 SSSS 5555"},
    {"label": "B/8", "text": "B8 BBBB 8888"},
    {"label": "rn/m", "text": "rn m born bom morning morming"},
    {"label": "cl/d", "text": "cl d clad clod include incude"},
    # Reporting only: `l` is drawn as a small capital `L` in five of six styles
    # (kognabo/font#286). The letterform is not decided yet, so this case is
    # measured and printed but kept out of the threshold average.
    {"label": "L/l", "text": "Ll lL LLLL llll ballot label", "exclude_from_avg": True},
    {"label": "punctuation", "text": ".,;:!? '\"()[]{}<>", "exclude_from_avg": True},
    {"label": "mixed-sentence", "text": "The 5 brown foxes jumped over 8 lazy dogs at 10:05."},
    {"label": "digits", "text": "0123456789"},
    {"label": "uppercase", "text": "ABCDEFGHIJKLMNOPQRSTUVWXYZ"},
    {"label": "lowercase", "text": "abcdefghijklmnopqrstuvwxyz"},
]

# Keep the standalone OCR gate aligned with Mechanical validation. Small-size
# readability is where confusable glyphs fail first; omitting 8/10/12px made
# `npm run test:ocr` report a green result without checking those sizes.
FONT_SIZES = [8, 10, 12, 16, 24, 36, 48]


def sample_filename(label, size):
    """Flat, path-safe name for a rendered sample.

    Seven of the twelve labels are glyph pairs like `I/l/1`, and a `/` in a
    filename is a directory that does not exist.
    """
    slug = re.sub(r"[^A-Za-z0-9]+", "-", label).strip("-")
    return f"{slug}-{size}px.png"


def render_text(text, font_path, size, bg="white", fg="black"):
    font = ImageFont.truetype(font_path, size)
    tmp = Image.new("RGB", (1, 1), bg)
    draw = ImageDraw.Draw(tmp)
    bbox = draw.textbbox((0, 0), text, font=font)
    w = bbox[2] - bbox[0] + size
    h = bbox[3] - bbox[1] + size
    img = Image.new("RGB", (w, h), bg)
    draw = ImageDraw.Draw(img)
    draw.text((size // 2, size // 4), text, font=font, fill=fg)
    return img


def ocr_image(img):
    import pytesseract

    return pytesseract.image_to_string(img, config="--psm 7").strip()


def accuracy(expected, actual):
    if not expected:
        return 1.0 if not actual else 0.0
    matches = sum(a == b for a, b in zip(expected, actual))
    return matches / max(len(expected), len(actual))


def run_tests(font_path, sizes, output_dir=None):
    results = []
    for case in TEST_CASES:
        case_results = []
        for size in sizes:
            img = render_text(case["text"], font_path, size)
            ocr_text = ocr_image(img)
            acc = accuracy(case["text"], ocr_text)
            entry = {
                "label": case["label"],
                "size": size,
                "expected": case["text"],
                "actual": ocr_text,
                "accuracy": round(acc, 4),
                "exclude_from_avg": case.get("exclude_from_avg", False),
            }
            case_results.append(entry)
            if output_dir:
                fname = sample_filename(case["label"], size)
                img.save(os.path.join(output_dir, fname))
                entry["file"] = fname
        results.extend(case_results)
    return results


def main():
    parser = argparse.ArgumentParser(description="OCR readability test for fonts")
    parser.add_argument("font", help="Path to TTF/OTF font file")
    parser.add_argument("--sizes", default=",".join(str(s) for s in FONT_SIZES),
                        help="Comma-separated font sizes to test")
    parser.add_argument("--output-dir", help="Save rendered images to this directory")
    parser.add_argument("--json", action="store_true", help="Output results as JSON")
    parser.add_argument("--threshold", type=float, default=0.8,
                        help="Minimum average accuracy to pass (0.0-1.0)")
    args = parser.parse_args()

    if not shutil.which("tesseract"):
        print("ERROR: tesseract is not installed.", file=sys.stderr)
        print("Install with: apt-get install -y tesseract-ocr", file=sys.stderr)
        sys.exit(2)

    if args.output_dir:
        os.makedirs(args.output_dir, exist_ok=True)

    sizes = [int(s) for s in args.sizes.split(",")]
    results = run_tests(args.font, sizes, args.output_dir)

    scored = [r for r in results if not r.get("exclude_from_avg")]
    total = len(scored)
    passing = sum(1 for r in scored if r["accuracy"] >= args.threshold)
    avg = sum(r["accuracy"] for r in scored) / total if total else 0

    if args.json:
        print(json.dumps(results))
    else:
        for r in results:
            excluded = r.get("exclude_from_avg", False)
            status = "SKIP" if excluded else ("PASS" if r["accuracy"] >= args.threshold else "FAIL")
            print(f"[{status}] {r['label']:20s} {r['size']:3d}px  "
                  f"acc={r['accuracy']:.2%}  "
                  f"expected={r['expected']!r}  actual={r['actual']!r}")
        print(f"\n{passing}/{total} passed (avg accuracy: {avg:.2%}, threshold: {args.threshold:.0%})")

    if avg < args.threshold:
        sys.exit(1)


if __name__ == "__main__":
    main()
