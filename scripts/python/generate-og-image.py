import io
from pathlib import Path
from sys import argv

import cairosvg
from PIL import Image, ImageDraw, ImageFont


if len(argv) != 7:
    raise SystemExit(
        "Usage: generate-og-image.py "
        "<source.svg> <output.png> "
        "<name> <description> <width> <height>"
    )

(
    _,
    source_path,
    output_path,
    name,
    description,
    width,
    height,
) = argv

source = Path(source_path)
output = Path(output_path)

width = int(width)
height = int(height)

background = "#000000"
primary = "#ffffff"
secondary = "#b8b8b8"

image = Image.new(
    "RGB",
    (width, height),
    background,
)

draw = ImageDraw.Draw(image)


def load_font(size, bold=False):
    if bold:
        candidates = [
            "/System/Library/Fonts/"
            "Supplemental/Arial Bold.ttf",
            "/usr/share/fonts/truetype/"
            "dejavu/DejaVuSans-Bold.ttf",
        ]
    else:
        candidates = [
            "/System/Library/Fonts/"
            "Supplemental/Arial.ttf",
            "/usr/share/fonts/truetype/"
            "dejavu/DejaVuSans.ttf",
        ]

    for candidate in candidates:
        path = Path(candidate)

        if path.exists():
            return ImageFont.truetype(
                path,
                size,
            )

    return ImageFont.load_default()


def text_width(text, font):
    box = draw.textbbox(
        (0, 0),
        text,
        font=font,
    )

    return box[2] - box[0]


def fit_font(
    text,
    max_width,
    start_size,
    min_size=24,
    bold=False,
):
    for font_size in range(
        start_size,
        min_size - 1,
        -2,
    ):
        font = load_font(
            font_size,
            bold,
        )

        if text_width(text, font) <= max_width:
            return font

    return load_font(
        min_size,
        bold,
    )


def wrap_text(
    text,
    font,
    max_width,
):
    words = text.split()

    if not words:
        return []

    lines = []
    current = words[0]

    for word in words[1:]:
        candidate = f"{current} {word}"

        if (
            text_width(
                candidate,
                font,
            )
            <= max_width
        ):
            current = candidate
        else:
            lines.append(current)
            current = word

    lines.append(current)

    return lines


logo_size = 430

logo_data = cairosvg.svg2png(
    url=str(source),
    output_width=logo_size,
    output_height=logo_size,
)

logo = Image.open(
    io.BytesIO(logo_data)
).convert("RGBA")

logo_x = 70

logo_y = (
    height - logo.height
) // 2

image.paste(
    logo,
    (
        logo_x,
        logo_y,
    ),
    logo,
)

text_x = 570
right_padding = 80

text_area_width = (
    width
    - text_x
    - right_padding
)

title_font = fit_font(
    name,
    text_area_width,
    start_size=68,
    min_size=40,
    bold=True,
)

description_font = load_font(
    32
)

title_box = draw.textbbox(
    (0, 0),
    name,
    font=title_font,
)

title_height = (
    title_box[3]
    - title_box[1]
)

description_lines = wrap_text(
    description,
    description_font,
    text_area_width,
)

description_line_height = 44

description_height = (
    len(description_lines)
    * description_line_height
)

gap = (
    32
    if description_lines
    else 0
)

content_height = (
    title_height
    + gap
    + description_height
)

text_y = max(
    80,
    (
        height
        - content_height
    )
    // 2,
)

draw.text(
    (
        text_x,
        text_y,
    ),
    name,
    font=title_font,
    fill=primary,
)

description_y = (
    text_y
    + title_height
    + gap
)

for line in description_lines:
    draw.text(
        (
            text_x,
            description_y,
        ),
        line,
        font=description_font,
        fill=secondary,
    )

    description_y += (
        description_line_height
    )

output.parent.mkdir(
    parents=True,
    exist_ok=True,
)

image.save(
    output,
    format="PNG",
    optimize=True,
)