from pathlib import Path
from sys import argv

import cairosvg


if len(argv) != 5:
    raise SystemExit(
        "Usage: rasterize-svg.py "
        "<source.svg> <output.png> <width> <height>"
    )

_, source, output, width, height = argv

source = Path(source)
output = Path(output)

output.parent.mkdir(
    parents=True,
    exist_ok=True,
)

cairosvg.svg2png(
    url=str(source),
    write_to=str(output),
    output_width=int(width),
    output_height=int(height),
)