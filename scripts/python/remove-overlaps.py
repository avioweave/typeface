"""Remove overlapping contours from direction TTFs.

Uses fontTools + skia-pathops to merge overlapping contours into clean
single outlines. This fixes anti-aliasing seams where the s/S spine
overlaps the arc contours on flat-sided (superellipse) directions.
"""

import sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps

dir_path = Path(__file__).resolve().parents[2] / "directions"
files = sorted(dir_path.glob("*.ttf")) if len(sys.argv) < 2 else [Path(a) for a in sys.argv[1:]]

for f in files:
    font = TTFont(f)
    removeOverlaps(font)
    font.save(str(f))
    print(f"  overlap-free  {f.name}")

# Record the producer so the #368 winding gate can tell this tree from the one
# `generate-directions.mjs` leaves behind. An overlap-free face has no
# cancelling contours at all, and the baseline describes the other tree (#392).
# Written even for a partial run: the gate should refuse a mixed directory
# rather than score half of it.
(dir_path / ".pipeline").write_text("remove-overlaps\n")
