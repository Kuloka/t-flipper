#!/usr/bin/env python3
"""phone_screen.html -> phone_screen_page.h. Run after a change of the page."""
from pathlib import Path

here = Path(__file__).resolve().parent.parent / "applications/main/phone_screen"
lines = (here / "phone_screen.html").read_text(encoding="utf-8").splitlines()
text = "\n".join('    "' + l.replace("\\", "\\\\").replace('"', '\\"') + '\\n"' for l in lines)
(here / "phone_screen_page.h").write_text(
    "/* Made from phone_screen.html by tools/make_phone_page.py. */\n#pragma once\n\n"
    f"static const char phone_screen_page[] =\n{text};\n", encoding="utf-8", newline="\n")
