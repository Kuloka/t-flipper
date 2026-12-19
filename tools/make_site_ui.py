#!/usr/bin/env python3
"""Fonts and icons of the firmware for the live screen on the site.

  python tools/make_site_ui.py        writes site/src/flipper/ui.json
"""
import base64
import json
import re
from pathlib import Path

from make_mrrobot_pack import u8g2_font

ROOT = Path(__file__).resolve().parent.parent
FONTS = {"primary": "u8g2_font_helvB08_tr", "secondary": "u8g2_font_haxrcorp4089_tr"}
ICONS = {
    "Applications": "A_Plugins_14", "Sub-GHz": "A_Sub1ghz_14", "NFC": "A_NFC_14", "Infrared": "A_Infrared_14",
    "Bad USB": "A_BadUsb_14", "Clock": "A_Clock_14", "Settings": "A_Settings_14", "Momentum": "A_Momentum_14",
    "Scanning": "I_Scanning_123x52", "NfcManual": "I_NFC_manual_60x50", "RemoteSend": "I_RFIDDolphinSend_97x61",
    "Success": "I_DolphinSuccess_91x55", "Battery": "I_Battery_26x8",
}


def glyphs(font):
    """{character: [width, height, x, y, advance, rows as one number each]}"""
    zeros, ones, *sizes = font[2:9]
    out, at = {}, 23
    while font[at + 1]:
        data, pos = font[at + 2 : at + font[at + 1]], 0

        def take(n):
            nonlocal pos
            value = sum((data[(pos + i) >> 3] >> ((pos + i) & 7) & 1) << i for i in range(n))
            pos += n
            return value

        w, h = take(sizes[0]), take(sizes[1])
        x, y, dx = (take(n) - (1 << (n - 1)) for n in sizes[2:5])
        cells = []
        while len(cells) < w * h:
            a, b = take(zeros), take(ones)
            while True:
                cells += [0] * a + [1] * b
                if not take(1):
                    break
        rows = [sum(cells[r * w + c] << c for c in range(w)) for r in range(h)]
        out[chr(font[at])] = [w, h, x, y, dx, rows]
        at += font[at + 1]
    return out


def unpack(data, size):
    """Frame data: a 0 and raw bits, or a 1, a 0, the length and heatshrink (window 8, lookahead 4)."""
    if data[0] == 0:
        return data[1 : 1 + size]
    bits = "".join(f"{b:08b}" for b in data[4 : 4 + int.from_bytes(data[2:4], "little")])
    out, at = bytearray(), 0

    def take(n):
        nonlocal at
        at += n
        return int(bits[at - n : at], 2)

    while len(out) < size:
        if take(1):
            out.append(take(8))
        else:
            back, count = take(8) + 1, take(4) + 1
            for _ in range(count):
                out.append(out[-back] if back <= len(out) else 0)  # the window starts as zeros
    return bytes(out[:size])


def main():
    fonts = (ROOT / "components/u8g2/u8g2_fonts.c").read_text(encoding="latin-1")
    icons = (ROOT / "components/assets/assets_icons.c").read_text(encoding="latin-1")
    result = {"fonts": {k: glyphs(u8g2_font(fonts, v)) for k, v in FONTS.items()}, "icons": {}}
    for key, name in ICONS.items():
        w, h, count, rate = map(int, re.search(
            rf"const Icon {name} = \{{\.width=(\d+),\.height=(\d+),\.frame_count=(\d+),\.frame_rate=(\d+)", icons).groups())
        frames = []
        for i in range(count):
            raw = re.search(rf"_{name}_{i}\[\] = \{{([^}}]*)\}}", icons).group(1)
            data = bytes(int(b, 16) for b in raw.split(",") if b.strip())
            frames.append(base64.b64encode(unpack(data, (w + 7) // 8 * h)).decode())
        result["icons"][key] = {"w": w, "h": h, "rate": rate, "frames": frames}
    out = ROOT / "site/src/flipper/ui.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result, separators=(",", ":")))
    print(out, out.stat().st_size)


if __name__ == "__main__":
    main()
