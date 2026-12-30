from io import BytesIO
from pathlib import Path
from sys import argv

import cairosvg
from PIL import Image


if len(argv) not in (4, 5):
    raise SystemExit(
        "Usage: render-favicons.py "
        "<source.svg> <favicon.ico> <apple-touch-icon.png> [ico-trim]"
    )

source_path, ico_path, apple_path = argv[1:4]

# Fraction cropped from each edge of the .ico so the mark is not lost inside
# the logo's plate padding at 16px. The apple-touch icon keeps its padding
# because iOS applies its own rounded mask.
ico_trim = float(argv[4]) if len(argv) == 5 else 0.05

source = Path(source_path)
ico = Path(ico_path)
apple = Path(apple_path)

for output in (ico, apple):
    output.parent.mkdir(
        parents=True,
        exist_ok=True,
    )

ico_sizes = (
    16,
    32,
    48,
)

apple_size = 180

master_size = 512


def rasterize(size):
    return Image.open(
        BytesIO(
            cairosvg.svg2png(
                url=str(source),
                output_width=size,
                output_height=size,
            )
        )
    ).convert("RGBA")


def trimmed(image, fraction):
    if fraction <= 0:
        return image

    inset = round(image.width * fraction)

    return image.crop(
        (
            inset,
            inset,
            image.width - inset,
            image.height - inset,
        )
    )


# Crop once from a high-resolution master so every .ico size stays sharp.
master = trimmed(rasterize(master_size), ico_trim)

master.resize(
    (max(ico_sizes), max(ico_sizes)),
    Image.Resampling.LANCZOS,
).save(
    ico,
    sizes=[(size, size) for size in ico_sizes],
)

rasterize(apple_size).save(apple)
