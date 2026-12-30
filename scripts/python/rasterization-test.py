"""Render font at game sizes and validate rasterized glyph quality."""

import argparse
import json
import os
import sys

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

GAME_SIZES = [10, 11, 12, 14, 16, 18, 24, 32]
DPI_SCALES = [1, 2]

CONFUSABLE_PAIRS = [
    ("I", "l", "uppercase I vs lowercase l"),
    ("l", "1", "lowercase l vs digit 1"),
    ("O", "0", "uppercase O vs digit 0"),
    ("rn", "m", "rn vs m"),
    ("S", "5", "uppercase S vs digit 5"),
    ("B", "8", "uppercase B vs digit 8"),
    ("cl", "d", "cl ligature vs lowercase d"),
]

# A pair the font must draw *alike*, because one glyph is built from the other.
# CONFUSABLE_PAIRS answers "are these two too similar"; nothing here answered
# "is this glyph the letterform it claims to be", so a `$` drawn as a bar with a
# lobe on each side satisfied every check in the repo (#326).
#
# The measure is rendered ink width relative to the base glyph, not IoU. IoU does
# not separate the two cases: over the six fonts in fonts/ (a `$` built from `S`)
# and the fourteen in directions/ on #307 (one that is not), $~S IoU spans
# 0.161-0.247 and 0.057-0.151 — bands that touch. Ink width separates them
# cleanly: 0.800-1.000 against 0.529-0.714 on the same 120 measurements.
#
# 0.76 is the midpoint of that gap: 1.06x above the widest wrong `$`, 1.05x below
# the narrowest right one. Sized on the spread, not on either edge.
DERIVED_PAIRS = [
    ("$", "S", 0.76, "dollar built from S"),
]

# Below this the ratio is quantization, not measurement: an `S` 13px wide moves
# the ratio 0.077 per pixel, which is larger than the whole 0.086 gap. At 16px
# the two bands still separate (0.714 | 0.800); at 12px they overlap.
MIN_BASE_INK_PX = 16

SYMBOLS = "#$%&*+<=>@[]_{|}"

SAMPLE_STRINGS = [
    {"label": "ambiguous", "text": "I l 1 O 0 rn m S 5 B 8"},
    {"label": "game-ui", "text": "Gold 1050 · HP 100/100 · Lv.25"},
    {"label": "coordinates", "text": "(40.71, -74.01) · Timer 03:45"},
    {"label": "digits", "text": "0123456789"},
    {"label": "small-caps", "text": "abcdefghijklmnopqrstuvwxyz"},
    {"label": "symbols", "text": " ".join(SYMBOLS)},
]


def render_glyph(char, font_path, size, scale=1, bg="white", fg="black"):
    px = size * scale
    font = ImageFont.truetype(font_path, px)
    tmp = Image.new("L", (1, 1), 255)
    draw = ImageDraw.Draw(tmp)
    bbox = draw.textbbox((0, 0), char, font=font)
    w = max(bbox[2] - bbox[0] + px, px)
    h = max(bbox[3] - bbox[1] + px, px)
    img = Image.new("L", (w, h), 255)
    draw = ImageDraw.Draw(img)
    x_off = (w - (bbox[2] - bbox[0])) // 2
    y_off = (h - (bbox[3] - bbox[1])) // 2
    draw.text((x_off - bbox[0], y_off - bbox[1]), char, font=font, fill=0)
    return img


def render_string(text, font_path, size, scale=1, bg="white", fg="black"):
    px = size * scale
    font = ImageFont.truetype(font_path, px)
    tmp = Image.new("RGB", (1, 1), bg)
    draw = ImageDraw.Draw(tmp)
    bbox = draw.textbbox((0, 0), text, font=font)
    w = bbox[2] - bbox[0] + px
    h = bbox[3] - bbox[1] + px
    img = Image.new("RGB", (w, h), bg)
    draw = ImageDraw.Draw(img)
    draw.text((px // 2, px // 4), text, font=font, fill=fg)
    return img


def glyph_ink_pixels(img):
    pixels = img.get_flattened_data() if hasattr(img, 'get_flattened_data') else img.getdata()
    return sum(1 for p in pixels if p < 128)


def glyph_bitmap(img):
    pixels = img.get_flattened_data() if hasattr(img, 'get_flattened_data') else img.getdata()
    return [1 if p < 128 else 0 for p in pixels]


def _ink_bbox(bmp, w, h):
    """Return (x0, y0, x1, y1) bounding box of ink pixels, or None."""
    x0, y0, x1, y1 = w, h, 0, 0
    for y in range(h):
        for x in range(w):
            if bmp[y * w + x]:
                x0 = min(x0, x)
                y0 = min(y0, y)
                x1 = max(x1, x)
                y1 = max(y1, y)
    if x1 < x0:
        return None
    return (x0, y0, x1 + 1, y1 + 1)


def _crop_to_ink(bmp, w, h):
    """Return (cropped_bmp, cw, ch) cropped to ink bounding box."""
    bb = _ink_bbox(bmp, w, h)
    if bb is None:
        return ([], 0, 0)
    x0, y0, x1, y1 = bb
    cw, ch = x1 - x0, y1 - y0
    cropped = []
    for y in range(y0, y1):
        for x in range(x0, x1):
            cropped.append(bmp[y * w + x])
    return (cropped, cw, ch)


def _scale_to_height(bmp, w, h, target_h):
    """Nearest-neighbor scale preserving aspect ratio."""
    if h == 0 or w == 0:
        return ([], 0, 0)
    target_w = max(1, round(w * target_h / h))
    out = []
    for ty in range(target_h):
        sy = ty * h // target_h
        for tx in range(target_w):
            sx = tx * w // target_w
            out.append(bmp[sy * w + sx])
    return (out, target_w, target_h)


def bitmap_similarity(bmp_a, bmp_b, size_a, size_b):
    """IoU of ink pixels after normalizing to same height, preserving aspect ratio."""
    w_a, h_a = size_a
    w_b, h_b = size_b

    ca, cw_a, ch_a = _crop_to_ink(bmp_a, w_a, h_a)
    cb, cw_b, ch_b = _crop_to_ink(bmp_b, w_b, h_b)
    if not ca or not cb:
        return 0.0

    norm_h = 32
    sa, sw_a, sh = _scale_to_height(ca, cw_a, ch_a, norm_h)
    sb, sw_b, _ = _scale_to_height(cb, cw_b, ch_b, norm_h)

    tw = max(sw_a, sw_b)

    def center_pad(bmp, bw, bh, target_w):
        off = (target_w - bw) // 2
        grid = [0] * (target_w * bh)
        for y in range(bh):
            for x in range(bw):
                grid[y * target_w + (x + off)] = bmp[y * bw + x]
        return grid

    pa = center_pad(sa, sw_a, norm_h, tw)
    pb = center_pad(sb, sw_b, norm_h, tw)

    intersection = 0
    union = 0
    for a, b in zip(pa, pb):
        if a or b:
            union += 1
            if a and b:
                intersection += 1
    if union == 0:
        return 1.0
    return intersection / union


def check_confusable_pair(char_a, char_b, label, font_path, size, scale, threshold=0.35):
    img_a = render_glyph(char_a, font_path, size, scale)
    img_b = render_glyph(char_b, font_path, size, scale)

    ink_a = glyph_ink_pixels(img_a)
    ink_b = glyph_ink_pixels(img_b)

    bmp_a = glyph_bitmap(img_a)
    bmp_b = glyph_bitmap(img_b)
    sim = bitmap_similarity(bmp_a, bmp_b, img_a.size, img_b.size)

    collapsed = ink_a == 0 or ink_b == 0
    distinct = sim < threshold

    return {
        "pair": label,
        "char_a": char_a,
        "char_b": char_b,
        "size": size,
        "scale": scale,
        "ink_a": ink_a,
        "ink_b": ink_b,
        "similarity": round(sim, 4),
        "collapsed": collapsed,
        "distinct": distinct,
        "pass": not collapsed and distinct,
    }


_CMAP_CACHE = {}


def mapped_chars(font_path):
    """Codepoints the font actually maps. An unmapped char still renders ink."""
    if font_path not in _CMAP_CACHE:
        cmap = TTFont(font_path).getBestCmap()
        _CMAP_CACHE[font_path] = {chr(cp) for cp in cmap}
    return _CMAP_CACHE[font_path]


def ink_width(char, font_path, size, scale):
    """Width in device pixels of the char's ink, or None if it leaves none."""
    img = render_glyph(char, font_path, size, scale)
    w, h = img.size
    bb = _ink_bbox(glyph_bitmap(img), w, h)
    return None if bb is None else bb[2] - bb[0]


def validate_width_metric(font_path, size, scale):
    """Sanity-check the width measure. A stub returning a constant fails W > I."""
    failures = []
    wide = ink_width("W", font_path, size, scale)
    narrow = ink_width("I", font_path, size, scale)
    if wide is None or narrow is None:
        failures.append("  WIDTH CONTROL FAIL: W or I left no ink")
    elif wide <= narrow:
        failures.append(
            f"  WIDTH CONTROL FAIL: W ({wide}px) must measure wider than I ({narrow}px)"
        )
    return failures


def check_derived_pair(char, base, min_ratio, label, font_path, size, scale):
    """A glyph built from another must be nearly as wide as the one it contains."""
    present = mapped_chars(font_path)
    result = {
        "pair": label,
        "char": char,
        "base": base,
        "size": size,
        "scale": scale,
        "min_ratio": min_ratio,
    }

    missing = [c for c in (char, base) if c not in present]
    if missing:
        result.update(
            {"measurable": False, "reason": f"unmapped: {' '.join(missing)}", "ratio": None}
        )
        return result

    control_failures = validate_width_metric(font_path, size, scale)
    if control_failures:
        result.update(
            {"measurable": False, "reason": control_failures[0].strip(), "ratio": None}
        )
        return result

    base_w = ink_width(base, font_path, size, scale)
    char_w = ink_width(char, font_path, size, scale)
    if not base_w or base_w < MIN_BASE_INK_PX:
        result.update(
            {
                "measurable": False,
                "reason": f"base ink {base_w or 0}px below {MIN_BASE_INK_PX}px",
                "ratio": None,
            }
        )
        return result
    if not char_w:
        result.update({"measurable": True, "ratio": 0.0, "pass": False, "reason": "no ink"})
        return result

    ratio = char_w / base_w
    result.update(
        {
            "measurable": True,
            "char_width": char_w,
            "base_width": base_w,
            "ratio": round(ratio, 4),
            "pass": ratio >= min_ratio,
        }
    )
    return result


def score_derived(results):
    """Count derived-pair outcomes, keeping unmeasurable grids out of both columns."""
    scored = [r for r in results["derived_pairs"] if r.get("measurable")]
    return {
        "passed": sum(1 for r in scored if r["pass"]),
        "total": len(scored),
        "excluded": len(results["derived_pairs"]) - len(scored),
    }


def check_glyph_not_empty(char, font_path, size, scale):
    img = render_glyph(char, font_path, size, scale)
    ink = glyph_ink_pixels(img)
    return {
        "char": char,
        "size": size,
        "scale": scale,
        "ink_pixels": ink,
        "pass": ink > 0,
    }


def validate_metric(font_path, size=16, scale=1, threshold=0.35):
    """Sanity-check the similarity metric with control pairs and threshold headroom."""
    failures = []

    def _sim(a, b):
        ia = render_glyph(a, font_path, size, scale)
        ib = render_glyph(b, font_path, size, scale)
        return bitmap_similarity(glyph_bitmap(ia), glyph_bitmap(ib), ia.size, ib.size)

    self_sim = _sim("I", "I")
    if self_sim != 1.0:
        failures.append(f"  CONTROL FAIL: I vs I self-identity must be 1.0 (got {self_sim:.4f})")

    diff_sim = _sim("I", "W")
    if diff_sim >= threshold:
        failures.append(
            f"  CONTROL FAIL: I vs W ({diff_sim:.4f}) must be below threshold ({threshold})"
        )
    elif diff_sim >= threshold / 2:
        failures.append(
            f"  CONTROL FAIL: I vs W ({diff_sim:.4f}) must be below half the threshold"
            f" ({threshold / 2:.4f}) to ensure headroom"
        )

    conf_sim = _sim("I", "l")
    if conf_sim <= diff_sim:
        failures.append(
            f"  CONTROL FAIL: I vs l ({conf_sim:.4f}) must score higher than I vs W ({diff_sim:.4f})"
        )

    return failures


def score_pairs(results):
    """Count pair outcomes, excluding grids the metric control rejected.

    A (size, scale) the control cannot measure is evidence in neither direction:
    counting it as a font defect is a false attribution, and counting it as a
    pass is a false clearance. Report it separately instead.
    """
    scored = [r for r in results["confusable_pairs"] if r.get("metric_reliable", True)]
    excluded = len(results["confusable_pairs"]) - len(scored)
    return {
        "passed": sum(1 for r in scored if r["pass"]),
        "total": len(scored),
        "excluded": excluded,
    }


def run_tests(font_path, sizes, scales, output_dir=None, threshold=0.35):
    results = {
        "confusable_pairs": [],
        "derived_pairs": [],
        "empty_glyphs": [],
        "rendered_samples": [],
        "metric_control": [],
    }

    critical_chars = set()
    for a, b, _ in CONFUSABLE_PAIRS:
        for c in a:
            critical_chars.add(c)
        for c in b:
            critical_chars.add(c)

    for scale in scales:
        for size in sizes:
            # The control belongs here, not only in main(): validate-mechanical.py
            # calls run_tests directly, so a control that only main() runs guards
            # nothing in CI. It is also per (size, scale) — the metric holds at
            # 16px and runs out of resolution on a 1-2px stem at 10px @1x (#323).
            control_failures = validate_metric(font_path, size, scale, threshold)
            reliable = not control_failures
            results["metric_control"].append(
                {
                    "size": size,
                    "scale": scale,
                    "reliable": reliable,
                    "failures": [f.strip() for f in control_failures],
                }
            )

            for char_a, char_b, label in CONFUSABLE_PAIRS:
                r = check_confusable_pair(char_a, char_b, label, font_path, size, scale, threshold)
                r["metric_reliable"] = reliable
                results["confusable_pairs"].append(r)

            # Not gated on `reliable`: the IoU control answers for the IoU
            # measure, and this pair uses ink width, which has its own control.
            for char, base, min_ratio, label in DERIVED_PAIRS:
                results["derived_pairs"].append(
                    check_derived_pair(char, base, min_ratio, label, font_path, size, scale)
                )

            for char in sorted(critical_chars):
                r = check_glyph_not_empty(char, font_path, size, scale)
                if not r["pass"]:
                    results["empty_glyphs"].append(r)

            if output_dir:
                for sample in SAMPLE_STRINGS:
                    img = render_string(
                        sample["text"], font_path, size, scale
                    )
                    fname = f"{sample['label']}-{size}px-{scale}x.png"
                    img.save(os.path.join(output_dir, fname))
                    results["rendered_samples"].append(
                        {"label": sample["label"], "size": size, "scale": scale, "file": fname}
                    )

    return results


def main():
    parser = argparse.ArgumentParser(description="Rasterization quality test for fonts")
    parser.add_argument("font", help="Path to TTF/OTF font file")
    parser.add_argument(
        "--sizes",
        default=",".join(str(s) for s in GAME_SIZES),
        help="Comma-separated font sizes to test",
    )
    parser.add_argument(
        "--scales",
        default=",".join(str(s) for s in DPI_SCALES),
        help="Comma-separated DPI scales (1=standard, 2=retina)",
    )
    parser.add_argument("--output-dir", help="Save rendered images to this directory")
    parser.add_argument("--json", action="store_true", help="Output results as JSON")
    parser.add_argument(
        "--similarity-threshold",
        type=float,
        default=0.35,
        help="Max IoU similarity for confusable pairs (lower = more strict)",
    )
    args = parser.parse_args()

    sizes = [int(s) for s in args.sizes.split(",")]
    scales = [int(s) for s in args.scales.split(",")]

    if args.output_dir:
        os.makedirs(args.output_dir, exist_ok=True)

    control_failures = validate_metric(args.font, threshold=args.similarity_threshold)
    if control_failures:
        print("Metric sanity check failed — results would be meaningless:")
        for msg in control_failures:
            print(msg)
        sys.exit(2)

    results = run_tests(args.font, sizes, scales, args.output_dir, args.similarity_threshold)

    score = score_pairs(results)
    pair_total = score["total"]
    pair_pass = score["passed"]
    pair_fail = pair_total - pair_pass
    derived = score_derived(results)
    derived_fail = derived["total"] - derived["passed"]
    empty_count = len(results["empty_glyphs"])
    unreliable = [c for c in results["metric_control"] if not c["reliable"]]

    if args.json:
        print(json.dumps(results, indent=2))
    else:
        for r in results["confusable_pairs"]:
            if not r.get("metric_reliable", True):
                status = "SKIP"
                reason = " (metric unreliable at this grid)"
            else:
                status = "PASS" if r["pass"] else "FAIL"
                reason = ""
                if r["collapsed"]:
                    reason = " (glyph collapsed)"
                elif not r["distinct"]:
                    reason = f" (similarity={r['similarity']:.1%})"
            print(
                f"[{status}] {r['pair']:30s} {r['size']:3d}px @{r['scale']}x{reason}"
            )

        for r in results["derived_pairs"]:
            if not r.get("measurable"):
                print(
                    f"[SKIP] {r['pair']:30s} {r['size']:3d}px @{r['scale']}x"
                    f" ({r['reason']})"
                )
            else:
                status = "PASS" if r["pass"] else "FAIL"
                print(
                    f"[{status}] {r['pair']:30s} {r['size']:3d}px @{r['scale']}x"
                    f" ({r['char']}/{r['base']} width {r['ratio']:.3f},"
                    f" min {r['min_ratio']})"
                )

        if unreliable:
            print(f"\nMetric control rejected {len(unreliable)} of {len(results['metric_control'])} grids:")
            for c in unreliable:
                print(f"  {c['size']:3d}px @{c['scale']}x")
                for msg in c["failures"]:
                    print(f"    {msg}")

        if results["empty_glyphs"]:
            print(f"\nEmpty glyphs ({empty_count}):")
            for r in results["empty_glyphs"]:
                print(f"  '{r['char']}' at {r['size']}px @{r['scale']}x")

        print(
            f"\nConfusable pairs: {pair_pass}/{pair_total} passed"
        )
        if score["excluded"]:
            print(f"Excluded from scoring: {score['excluded']} (metric control rejected the grid)")
        print(f"Derived pairs: {derived['passed']}/{derived['total']} passed")
        if derived["excluded"]:
            print(f"Excluded from scoring: {derived['excluded']} (unmapped or below {MIN_BASE_INK_PX}px)")
        if empty_count:
            print(f"Empty glyphs: {empty_count} found")
        if results["rendered_samples"]:
            print(f"Rendered samples: {len(results['rendered_samples'])} images saved")

    if pair_fail > 0 or derived_fail > 0 or empty_count > 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
