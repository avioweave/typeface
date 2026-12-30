from pathlib import Path
from sys import argv

from PIL import Image, ImageDraw


if len(argv) != 5:
    raise SystemExit(
        "Usage: normalize-and-mask.py "
        "<source.png> <masked.png> "
        "<raster-size> <output-size>"
    )

_, source_path, masked_path, raster_size, output_size = argv

source = Path(source_path)
masked = Path(masked_path)

raster_size = int(raster_size)
output_size = int(output_size)

render_size = (
    raster_size,
    raster_size,
)

size = (
    output_size,
    output_size,
)

image = Image.open(source).convert("RGBA")

if image.size != render_size:
    image = image.resize(
        render_size,
        Image.Resampling.LANCZOS,
    )

dot_color = "#f6f3e5"

dot_scale = raster_size / 1024

dot_radius = round(
    20 * dot_scale
)

dot_centers = (
    (
        round(512 * dot_scale),
        round(192 * dot_scale),
    ),
    (
        round(832 * dot_scale),
        round(512 * dot_scale),
    ),
    (
        round(512 * dot_scale),
        round(832 * dot_scale),
    ),
    (
        round(192 * dot_scale),
        round(512 * dot_scale),
    ),
)

draw = ImageDraw.Draw(image)

for cx, cy in dot_centers:
    draw.ellipse(
        (
            cx - dot_radius,
            cy - dot_radius,
            cx + dot_radius - 1,
            cy + dot_radius - 1,
        ),
        fill=dot_color,
    )

if image.size != size:
    image = image.resize(
        size,
        Image.Resampling.LANCZOS,
    )

image.save(source)

mask_scale = 4

mask_large = Image.new(
    "L",
    (
        size[0] * mask_scale,
        size[1] * mask_scale,
    ),
    0,
)

ImageDraw.Draw(
    mask_large
).ellipse(
    (
        0,
        0,
        mask_large.width - 1,
        mask_large.height - 1,
    ),
    fill=255,
)

mask = mask_large.resize(
    size,
    Image.Resampling.LANCZOS,
)

masked_image = image.copy()

masked_image.putalpha(mask)

masked_image.save(masked)