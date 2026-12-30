"""Render one sheet comparing every type direction at reading and display size.

A direction cannot be judged from a parameter table, and it cannot be judged
from a single specimen either — the question is which of them reads better than
the others, which only a side-by-side answers. This is the sheet that decision
gets made from.
"""

import argparse
import glob
import os

from PIL import Image, ImageDraw, ImageFont

PANGRAM = "The quick brown fox jumps over the lazy dog"
DIAGNOSTIC = "Handgloves agesnou Il1 O0 rn m cl Ll 0123456789"
DISPLAY_SIZE = 48
READING_SIZE = 14
SHEET_WIDTH = 2400
LABEL_COLOR = (140, 140, 140)
RULE_COLOR = (232, 232, 232)
LEFT_GUTTER = 210
PAD = 26


def label_font(size):
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size=size)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="directions", help="directory of direction TTFs")
    ap.add_argument("--out", default="proofs/directions-comparison.png")
    args = ap.parse_args()

    paths = sorted(glob.glob(os.path.join(args.dir, "*.ttf")))
    if not paths:
        raise SystemExit(f"no fonts found in {args.dir}")

    lab = label_font(17)
    row = DISPLAY_SIZE + READING_SIZE * 2 + PAD * 3
    height = row * len(paths) + PAD * 2
    img = Image.new("RGB", (SHEET_WIDTH, height), "white")
    d = ImageDraw.Draw(img)

    y = PAD
    for path in paths:
        name = os.path.basename(path).replace("Kognabo-", "").replace(".ttf", "")
        d.line([(0, y - PAD // 2), (SHEET_WIDTH, y - PAD // 2)], fill=RULE_COLOR)
        d.text((16, y + DISPLAY_SIZE // 2), name, font=lab, fill=LABEL_COLOR)
        d.text((LEFT_GUTTER, y), PANGRAM, font=ImageFont.truetype(path, DISPLAY_SIZE), fill="black")
        y2 = y + DISPLAY_SIZE + PAD
        small = ImageFont.truetype(path, READING_SIZE)
        d.text((LEFT_GUTTER, y2), PANGRAM, font=small, fill="black")
        d.text((LEFT_GUTTER, y2 + READING_SIZE + 6), DIAGNOSTIC, font=small, fill="black")
        y += row

    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    img.save(args.out)
    print(f"-> {args.out} ({img.width}x{img.height})")


if __name__ == "__main__":
    main()
