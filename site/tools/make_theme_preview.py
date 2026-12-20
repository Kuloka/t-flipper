#!/usr/bin/env python3
"""Put the animations of an asset pack into src/assets/NAME.{png,json}.

  python tools/make_theme_preview.py path/to/MrRobot theme
  python tools/make_theme_preview.py path/to/Christmas christmas
"""
import json
import re
import sys
from pathlib import Path

from PIL import Image

def frame(path):
    """A compiled frame: one zero, then rows with the first pixel in the lowest bit."""
    return Image.frombytes("1", (128, 64), path.read_bytes()[1:], "raw", "1;IR")


pack = Path(sys.argv[1])
target = sys.argv[2]
out = Path(__file__).resolve().parent.parent / "src" / "assets"
scenes, rows = [], []
for name in re.findall(r"^Name: (\S+)", (pack / "Anims/manifest.txt").read_text(), re.M):
    meta = (pack / "Anims" / name / "meta.txt").read_text()
    order = re.search(r"Frames order: (.*)", meta).group(1).split()
    rate = int(re.search(r"Frame rate: (\d+)", meta).group(1))
    rows.append([frame(pack / "Anims" / name / f"frame_{n}.bm") for n in order])
    scenes.append({"name": name.split("_")[-1].capitalize(), "frames": len(order), "rate": rate})
sheet = Image.new("1", (128 * max(map(len, rows)), 64 * len(rows)), 1)
for y, row in enumerate(rows):
    for x, frame in enumerate(row):
        sheet.paste(frame, (x * 128, y * 64))
sheet.save(out / f"{target}.png", optimize=True)
(out / f"{target}.json").write_text(json.dumps(scenes, indent=2) + "\n", newline="\n")
print(sheet.size, (out / f"{target}.png").stat().st_size, "bytes")
