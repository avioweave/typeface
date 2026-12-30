from pathlib import Path
from sys import argv

from PIL import Image


if len(argv) != 5:
    raise SystemExit(
        "Usage: resize-image.py "
        "<source.png> <output.png> <width> <height>"
    )

_, source_path, output_path, width, height = argv

source = Path(source_path)
output = Path(output_path)

try:
    size = (
        int(width),
        int(height),
    )
except ValueError:
    raise SystemExit("Image dimensions must be integers")

if size[0] <= 0 or size[1] <= 0:
    raise SystemExit("Image dimensions must be positive integers")

output.parent.mkdir(
    parents=True,
    exist_ok=True,
)

image = Image.open(source).convert("RGBA")

if image.size != size:
    image = image.resize(
        size,
        Image.Resampling.LANCZOS,
    )

image.save(output)
