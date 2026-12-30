import importlib.util


missing = []

if importlib.util.find_spec("cairosvg") is None:
    missing.append(
        (
            "cairosvg",
            "python3 -m pip install -r scripts/python/requirements-logo.txt",
        )
    )

if importlib.util.find_spec("PIL") is None:
    missing.append(
        (
            "Pillow",
            "python3 -m pip install -r scripts/python/requirements-logo.txt",
        )
    )

if missing:
    lines = [
        "Missing Python dependencies for logo rendering:"
    ]

    for name, install in missing:
        lines.append(
            f"- {name}: install with '{install}'"
        )

    raise SystemExit("\n".join(lines))