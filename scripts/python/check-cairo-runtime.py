try:
    import cairosvg
except ImportError as error:
    raise SystemExit(
        "Missing Python dependencies for logo rendering.\n"
        "Install them with:\n"
        "  python3 -m pip install "
        "-r scripts/python/requirements-logo.txt"
    ) from error
except OSError as error:
    raise SystemExit(
        "Missing native Cairo runtime for CairoSVG.\n\n"
        "Install Python packages with:\n"
        "  python3 -m pip install "
        "-r scripts/python/requirements-logo.txt\n\n"
        "Install it on macOS with:\n"
        "  brew install cairo libffi\n\n"
        "Then retry:\n"
        "  npm run logo:render\n\n"
        f"Original error:\n{error}"
    ) from error