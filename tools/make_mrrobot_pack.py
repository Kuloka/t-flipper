#!/usr/bin/env python3
"""Draw the MrRobot asset pack: hooded hacker, terminal, night fair, subway.

Everything is drawn here from shapes and text; no picture, logo or still from
the TV series is used.

  python tools/make_mrrobot_pack.py OUT_DIR [--preview sheet.png]

writes OUT_DIR/MrRobot/{Anims,Icons,Fonts}. Copy that folder to
/ext/asset_packs on the card and pick it in Momentum > Interface > Graphics.

In the PNG files black is a drawn pixel (dark on the device) and white is the
lit background, as in the other packs.
"""
import argparse
import math
import random
import re
import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from mrrobot_art import H, S, W, Figure, badge, dither, glitch, grid, load_glyphs, night, text, text_width


# ------------------------------------------------------------------ animations


def anim_hoodie():
    """Face to face, code running behind."""
    rng = random.Random(7)
    frames = []
    code = "0123456789abcdef{}[]();=<>/*+$#"
    columns = [(c, rng.randrange(8), rng.choice([1, 1, 2])) for c in range(22)]
    flicker = [1, 0.9, 1, 0.75, 1, 1.1, 1, 0.5, 0.8, 1, 1, 0.9, 1.1, 1, 0.75, 1]
    scan = np.arange(H)[:, None] % 2 == 0
    for n, light in enumerate(flicker):
        layer = Image.new("L", (W, H), 0)
        for c, start, speed in columns:
            head = (start * 8 + n * 4 * speed) % 64
            for k in range(5):
                glyph = random.Random(c * 97 + (head // 8 - k) % 8 * 13).choice(code)
                text(layer, c * 6 - 2, (head - k * 8) % 64 + 7, glyph)
        back = np.where(scan, np.array(layer), 0)
        figure, mask = night((W, H), 64, 3, 1.12, light, side=0.8 * math.sin(n / 16 * 2 * math.pi),
                             mood="flat" if n in (9, 10) else "plain")
        margin = mask | np.roll(mask, 3, 1) | np.roll(mask, -3, 1) | np.roll(mask, -3, 0)
        img = Image.fromarray(np.where(mask, figure, np.where(margin, 0, back)).astype(np.uint8))
        frames.append(glitch(img, rng, 4) if n in (7, 14) else img)
    return frames, 6


def anim_terminal():
    lines = [
        ("$ ", "whoami"),
        ("", "nobody"),
        ("$ ", "./wake_up --all"),
        ("", "#"),
        ("", "13 nodes answered"),
        ("$ ", "rm -rf ./fear"),
        ("$ ", "echo hi, stranger"),
        ("", "hi, stranger"),
    ]
    frames = []

    def draw(lines_shown, cursor):
        img = Image.new("L", (W, H), 0)
        d = ImageDraw.Draw(img)
        d.rectangle((0, 0, W - 1, 8), fill=255)
        text(img, 3, 7, "root@tflipper", 0)
        for k in range(3):
            d.rectangle((108 + k * 6, 3, 110 + k * 6, 5), fill=0)
        shown = lines_shown[-6:]
        for r, line in enumerate(shown):
            x = text(img, 3, 18 + r * 9, line)
            if r == len(shown) - 1 and cursor:
                d.rectangle((x, 11 + r * 9, x + 4, 18 + r * 9), fill=255)
        frames.append(img)

    done = []
    for prompt, body in lines:
        if prompt:
            for n in range(0, len(body), 3):
                draw(done + [prompt + body[:n]], True)
            draw(done + [prompt + body], True)
        elif body == "#":
            for n in (2, 4, 6, 8, 10):
                body = "scanning [" + "#" * n + "." * (10 - n) + "]"
                draw(done + [body], False)
        done.append(prompt + body)
    for n in range(6):
        draw(done + ["$ "], n % 2 == 0)
    return frames, 6


def anim_pier():
    """A ferris wheel over a dark pier, watched by someone in a hood."""
    rng = random.Random(3)
    stars = [(rng.randrange(W), rng.randrange(34), rng.randrange(12)) for _ in range(34)]
    frames = []
    count = 12
    cx, cy, r = 88, 28, 24
    for n in range(count):
        big = Image.new("L", (W * S, H * S), 0)
        d = ImageDraw.Draw(big)
        turn = n / count * 2 * math.pi / 12

        def p(angle, radius):
            return ((cx + radius * math.cos(angle)) * S, (cy + radius * math.sin(angle)) * S)

        for radius, fill, width in ((r, 255, 4), (17, 150, 3)):
            d.ellipse([(cx - radius) * S, (cy - radius) * S, (cx + radius) * S, (cy + radius) * S], outline=fill, width=width)
        for k in range(12):
            a = turn + k * math.pi / 6
            d.line([p(a, 2), p(a, r)], fill=170, width=2)
        for foot in (-13, 13):
            d.line([(cx * S, cy * S), ((cx + foot) * S, 56 * S)], fill=255, width=6)
        img = dither(np.asarray(big) / 255)
        for x, y, phase in stars:
            if (n + phase) % 12 > 1:
                img.putpixel((x, y), 255)
        d = ImageDraw.Draw(img)
        d.ellipse((cx - 2, cy - 2, cx + 2, cy + 2), fill=255)
        for k in range(12):
            a = turn + k * math.pi / 6
            gx, gy = round(cx + r * math.cos(a)), round(cy + r * math.sin(a))
            d.rectangle((gx - 2, gy, gx + 2, gy + 4), fill=0, outline=255)
            if k % 3 == 0:
                d.rectangle((gx - 1, gy + 1, gx + 1, gy + 3), fill=255)
        # pier, railing and the sea under it
        d.rectangle((0, 54, W, H), fill=0)
        d.line((0, 54, W, 54), fill=255)
        for x in range(4, W, 12):
            d.line((x, 48, x, 54), fill=255)
        d.line((0, 48, W, 48), fill=255)
        for row in range(57, H, 2):
            way = 1 if row % 4 == 1 else -1
            for x in range(W):
                wave = math.sin(x * 0.5 + row * 1.7 + n / count * 2 * math.pi * way)
                if wave > 0.55 and (abs(x - cx) < 30 or (x + row) % 5 == 0):
                    img.putpixel((x, row), 255)
        # the figure, from behind
        d.polygon([(7, 54), (8, 44), (13, 38), (18, 36), (28, 36), (33, 38), (38, 44), (39, 54)], fill=0, outline=255)
        d.polygon([(15, 38), (13, 30), (15, 23), (19, 18), (23, 15), (27, 18), (31, 23), (33, 30), (31, 38)], fill=0, outline=255)
        for yy in range(18, 52, 2):
            img.putpixel((23, yy), 255)
        for line in ([(18, 25), (17, 33)], [(28, 25), (29, 33)], [(14, 46), (14, 52)], [(32, 46), (32, 52)]):
            d.line(line, fill=255)
        frames.append(img)
    return frames, 5


def anim_subway():
    """Alone in a carriage; tunnel lights run past the windows."""
    frames = []
    count = 16
    X, Y = grid()
    for n in range(count):
        phase = n / count * 2 * math.pi
        pulse = max(0.0, math.cos(phase)) ** 3
        light = np.full_like(X, 0.05 + 0.07 * pulse)
        for wx in (4, 46, 88):
            frame = (X > wx - 2) & (X < wx + 38) & (Y > 6) & (Y < 35)
            inside = (X > wx) & (X < wx + 36) & (Y > 8) & (Y < 33)
            lamp = ((X + n * 128 / count) % 64) / 64
            streak = np.exp(-(((lamp - 0.5) / 0.07) ** 2) - ((Y - 14) / 2.0) ** 2)
            tail = np.where(lamp > 0.5, np.exp(-(lamp - 0.5) * 9), 0) * np.exp(-(((Y - 14) / 1.1) ** 2))
            cables = 0.35 * (np.abs(Y - 24 - 2 * np.sin(X * 0.05 + phase)) < 0.5)
            light = np.where(frame, 0.45 + 0.4 * pulse, light)
            light = np.where(inside, np.maximum(streak, tail * 0.8) + cables, light)
        light = np.where((Y > 2) & (Y < 3.2), 0.9, light)  # handrail
        swing = 1.6 * math.sin(phase)
        for hx in (24, 108):
            strap = np.abs(X - hx - swing * (Y - 3) / 8) < 0.5
            ring = np.abs(np.hypot(X - hx - swing, Y - 11) - 2.3) < 0.55
            light = np.where((strap & (Y > 3) & (Y < 9)) | ring, 1.0, light)
        light = np.where(Y > 46, 0.10, light)  # seat
        light = np.where((Y > 45) & (Y < 46.2), 0.85, light)
        figure, mask = night((W, H), 64, 12, 0.9, 0.5 + 0.8 * pulse, 0.8 * math.sin(2 * phase), math.sin(phase), "flat")
        halo = mask.copy()
        for shift, axis in ((3, 1), (-3, 1), (-3, 0)):
            halo |= np.roll(mask, shift, axis)
        base = np.where(halo, 0, np.array(dither(light)))
        frames.append(Image.fromarray(np.where(mask, figure, base).astype(np.uint8)))
    return frames, 8


def anim_servers():
    """A corridor of racks with someone standing at the end of it."""
    rng = random.Random(11)
    leds = [[(rng.randrange(8), rng.randint(2, 6)) for _ in range(8)] for _ in range(24)]
    frames = []
    for n in range(12):
        img = Image.new("L", (W, H), 0)
        d = ImageDraw.Draw(img)
        for side in (-1, 1):
            for k in range(4):
                near, far = 64 * 0.62**k, 64 * 0.62 ** (k + 1)
                x0, x1 = 64 + side * near, 64 + side * (far + 1.5)
                y0, y1 = 32 - near * 0.62, 32 + near * 0.62
                z0, z1 = 32 - far * 0.62, 32 + far * 0.62
                d.polygon([(x0, y0), (x1, z0), (x1, z1), (x0, y1)], outline=255)
                if k == 3:
                    continue
                rows = 9 - 2 * k
                for r in range(1, rows):
                    a, b = y0 + (y1 - y0) * r / rows, z0 + (z1 - z0) * r / rows
                    if r % 2 == 0:
                        d.line((x0, a, x1, b), fill=255)
                        continue
                    for j, (phase, period) in enumerate(leds[(k * 8 + r + (12 if side > 0 else 0)) % 24]):
                        t = (j + 1) / 9
                        px, py = x0 + (x1 - x0) * t, a + (b - a) * t
                        if (n + phase) % period < period // 2 + 1 and j % (k + 1) == 0:
                            big = 1 if k == 0 else 0
                            d.rectangle((px, py, px + big, py + big), fill=255)
        figure, mask = night((W, H), 64, 17, 0.6, 0.6, mood="flat" if n == 8 else "plain", face=False)
        mask &= np.mgrid[0:H, 0:W][0] < 53
        around = mask.copy()
        for shift, axis in ((2, 1), (-2, 1), (-2, 0), (2, 0)):
            around |= np.roll(mask, shift, axis)
        base = np.where(around, 0, np.array(img))
        frames.append(Image.fromarray(np.where(mask, figure, base).astype(np.uint8)))
    return frames, 4


def anim_signal():
    """Words that break through the noise."""
    rng = random.Random(5)
    frames = []
    for top, bottom in (("TRUST", "NO SIGNAL"), ("YOU ARE", "ROOT NOW"), ("WHO IS", "LISTENING")):
        for n in range(8):
            noise = np.random.default_rng(n * 31 + len(top)).random((H, W))
            density = [0.5, 0.28, 0.06, 0.015, 0.01, 0.015, 0.1, 0.35][n]
            img = Image.fromarray(np.where(noise < density, 255, 0).astype(np.uint8))
            if n > 0:
                for word, y in ((top, 28), (bottom, 53)):
                    w = text_width(word, 2)
                    x = (W - w) // 2
                    ImageDraw.Draw(img).rectangle((x - 3, y - 18, x + w + 1, y + 4), fill=0)
                    text(img, x, y, word, 255, 2)
            frames.append(glitch(img, rng, [12, 8, 3, 0, 1, 0, 5, 10][n]))
    return frames, 5


ANIMS = {
    "ROBOT_HOODIE": (anim_hoodie, 5),
    "ROBOT_TERMINAL": (anim_terminal, 4),
    "ROBOT_PIER": (anim_pier, 4),
    "ROBOT_SUBWAY": (anim_subway, 4),
    "ROBOT_SERVERS": (anim_servers, 3),
    "ROBOT_SIGNAL": (anim_signal, 3),
}


# ----------------------------------------------------------------------- icons


def waves(d, x, y, radii, direction=1):
    a = (-42, 42) if direction > 0 else (138, 222)
    for r in radii:
        d.arc((x - r, y - r, x + r, y + r), *a, fill=0)
        d.arc((x - r - 1, y - r, x + r - 1, y + r), *a, fill=0)


def gadget(d, x, y, w=24, h=14):
    """A small device: screen on the left, wheel on the right."""
    d.rounded_rectangle((x, y, x + w, y + h), 3, fill=255, outline=0)
    d.rectangle((x + 3, y + 3, x + w - 11, y + h - 3), fill=0)
    d.line((x + 5, y + 5, x + 8, y + 5), fill=255)
    d.line((x + 5, y + 7, x + 10, y + 7), fill=255)
    c = x + w - 5
    d.ellipse((c - 3, y + h // 2 - 3, c + 3, y + h // 2 + 3), outline=0)


def icons():
    out = {}

    img = badge((80, 58), 36, 4, 1.0, "happy")
    d = ImageDraw.Draw(img)
    d.ellipse((58, 2, 76, 20), fill=255, outline=0)
    d.line([(62, 11), (66, 15), (72, 7)], fill=0, width=2)
    out["Dolphin/DolphinDone_80x58"] = img

    # "Deleted" is written at x 80, up to y 19
    img = badge((119, 62), 40, 4, 1.05, "flat")
    d = ImageDraw.Draw(img)
    d.rectangle((93, 30, 101, 33), outline=0)
    d.rectangle((86, 33, 108, 36), fill=0)
    d.polygon([(88, 38), (106, 38), (104, 59), (90, 59)], fill=255, outline=0)
    for x in (93, 97, 101):
        d.line((x, 41, x, 56), fill=0)
    out["Dolphin/DolphinMafia_119x62"] = img

    img = badge((59, 63), 28, 1, 0.86, "happy")
    gadget(ImageDraw.Draw(img), 16, 47)
    out["Dolphin/DolphinReadingSuccess_59x63"] = img

    # drawn at x 36; "Saved" takes the top left corner of the screen
    img = badge((92, 58), 40, 6, 0.95, "happy")
    d = ImageDraw.Draw(img)
    d.polygon([(64, 30), (84, 30), (87, 33), (87, 53), (64, 53)], fill=255, outline=0)
    d.rectangle((69, 30, 81, 38), fill=0)
    d.rectangle((77, 32, 79, 36), fill=255)
    d.rectangle((68, 42, 83, 53), outline=0)
    d.line((71, 45, 80, 45), fill=0)
    d.line((71, 48, 80, 48), fill=0)
    out["Dolphin/DolphinSaved_92x58"] = img

    img = badge((91, 55), 42, 3, 0.98, "happy")
    d = ImageDraw.Draw(img)
    for x, y, r in ((12, 12, 4), (72, 10, 5), (80, 28, 3), (8, 30, 3)):
        d.line((x - r, y, x + r, y), fill=0)
        d.line((x, y - r, x, y + r), fill=0)
    out["Dolphin/DolphinSuccess_91x55"] = img

    img = badge((59, 54), 28, 1, 0.88, "flat")
    d = ImageDraw.Draw(img)
    for k in range(3):
        d.rectangle((46 + k * 4, 6, 47 + k * 4, 7), fill=0)
    out["Dolphin/DolphinWait_59x54"] = img

    for name, cx, sign in (("WarningDolphin", 18, 29), ("WarningDolphinFlip", 27, 0)):
        img = badge((45, 42), cx, 3, 0.74, "bad")
        d = ImageDraw.Draw(img)
        d.polygon([(sign + 7, 0), (sign + 15, 14), (sign, 14)], fill=255, outline=0)
        d.line((sign + 7, 5, sign + 7, 9), fill=0)
        d.point((sign + 7, 11), fill=0)
        out[f"Dolphin/{name}_45x42"] = img

    img = Image.new("L", (128, 31), 255)
    d = ImageDraw.Draw(img)
    gadget(d, 84, 8, 34, 18)
    d.rounded_rectangle((6, 10, 44, 24), 4, fill=0)
    for k in range(4):
        d.ellipse((14 + k * 7, 15, 17 + k * 7, 18), fill=255)
    waves(d, 46, 17, (6, 12, 18, 24))
    out["Infrared/InfraredLearnShort_128x31"] = img

    # lock screen: the clock is drawn over it, so the left half stays clear
    img = Image.new("L", (W, H), 255)
    img.paste(badge((W, H), 102, 16, 1.0).crop((66, 0, W, H)), (66, 0))
    out["Interface/Lockscreen"] = img

    img = badge((51, 64), 24, 6, 0.8)
    d = ImageDraw.Draw(img)
    gadget(d, 11, 49)
    waves(d, 38, 9, (4, 8))
    out["NFC/NFC_dolphin_emulation_51x64"] = img

    for name, mood in (("happy", "happy"), ("okay", "flat"), ("bad", "bad")):
        img = badge((46, 49), 23, 4, 0.94, mood)
        mask = Figure(23, 4, 0.94, 46, 49).mask
        hatch = np.mgrid[0:49, 0:46].sum(0) % 4 == 0
        free = np.array(Image.fromarray((mask * 255).astype(np.uint8)).resize((46, 49), Image.BOX)) <= 10
        img = Image.fromarray(np.where(free & hatch, 0, np.array(img)).astype(np.uint8))
        ImageDraw.Draw(img).rounded_rectangle((0, 0, 45, 48), 3, outline=0)
        out[f"Passport/passport_{name}_46x49"] = img

    for name, way in (("Send", 1), ("Receive", -1)):
        img = badge((97, 61), 24, 4, 0.9)
        d = ImageDraw.Draw(img)
        gadget(d, 34, 32)
        waves(d, 58, 39, (6, 11, 16))
        tip = 91 if way > 0 else 80
        d.line((80, 39, 91, 39), fill=0)
        d.line((tip, 39, tip - 4 * way, 35), fill=0)
        d.line((tip, 39, tip - 4 * way, 43), fill=0)
        out[f"RFID/RFIDDolphin{name}_97x61"] = img

    out["Settings/dolph_cry_49x54"] = badge((49, 54), 24, 3, 0.95, "bad")

    rng = random.Random(2)
    img = badge((123, 52), 26, 4, 0.92)
    d = ImageDraw.Draw(img)
    for x in range(58, 118, 4):
        top = 48 - rng.randint(3, 10) - (18 if x in (82, 86) else 0)
        d.rectangle((x, top, x + 2, 48), fill=0)
    d.line((56, 50, 120, 50), fill=0)
    out["SubGhz/Scanning_123x52"] = img

    img = badge((123, 52), 26, 4, 0.92)
    d = ImageDraw.Draw(img)
    for x in (82, 90, 98):
        d.line((90, 16, x, 50), fill=0)
    waves(d, 90, 14, (6, 11, 16))
    waves(d, 90, 14, (6, 11, 16), -1)
    out["SubGhz/Fishing_123x52"] = img

    img = badge((92, 55), 44, 2, 0.98, "happy")
    d = ImageDraw.Draw(img)
    d.ellipse((3, 18, 17, 32), outline=0, width=2)
    d.ellipse((8, 23, 12, 27), fill=0)
    out["iButton/iButtonDolphinVerySuccess_92x55"] = img

    # the pairing code is written above, in the top 20 rows
    img = Image.new("L", (W, H), 255)
    img.paste(badge((60, 42), 26, 1, 0.8), (0, 22))
    d = ImageDraw.Draw(img)
    x, y = 84, 46
    d.line([(x - 6, y - 6), (x + 6, y + 6), (x, y + 12), (x, y - 12), (x + 6, y - 6), (x - 6, y + 6)], fill=0, width=2)
    waves(d, x + 4, y, (12, 18))
    out["BLE/BLE_Pairing_128x64"] = img
    return out


# ----------------------------------------------------------------------- fonts


def u8g2_font(source, name):
    """Pull one font array out of u8g2_fonts.c as bytes."""
    start = source.index(f"const uint8_t {name}[")
    size = int(re.match(r"[^\[]*\[(\d+)\]", source[start:]).group(1))
    out = bytearray()
    simple = {"n": 10, "t": 9, "r": 13, "a": 7, "b": 8, "f": 12, "v": 11, "\\": 92, '"': 34, "'": 39, "?": 63}
    body = source[source.index("=", start) : source.index("=", start) + size * 5 + 4000]
    for literal in re.finditer(r'"((?:[^"\\]|\\.)*)"', body, re.S):
        s, i = literal.group(1), 0
        while i < len(s):
            if s[i] != "\\":
                out += s[i].encode("latin-1")
                i += 1
                continue
            octal = re.match(r"[0-7]{1,3}", s[i + 1 :])
            if octal:
                out.append(int(octal.group(), 8))
                i += 1 + octal.end()
            else:
                out.append(simple[s[i + 1]])
                i += 2
        if len(out) >= size - 1:
            break
    return bytes(out[: size - 1]) + b"\0"


def narrow(font, changes):
    """Set the advance width of some glyphs. In a monospaced 6 px font a few of
    the firmware's titles no longer fit; a 3 px space is enough to save them."""
    font = bytearray(font)
    bits = font[4:9]
    skip, width = sum(bits[:4]), bits[4]
    pos = 23
    while font[pos + 1]:
        advance = changes.get(chr(font[pos]))
        if advance is not None:
            value = advance + (1 << (width - 1))
            for i in range(width):
                byte, bit = divmod(skip + i, 8)
                mask = 1 << bit
                at = pos + 2 + byte
                font[at] = font[at] | mask if value >> i & 1 else font[at] & ~mask
        pos += font[pos + 1]
    return bytes(font)


# ------------------------------------------------------------------------ main


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--preview", type=Path)
    args = ap.parse_args()

    root = Path(__file__).resolve().parent.parent
    source = (root / "components/u8g2/u8g2_fonts.c").read_text(encoding="latin-1")
    load_glyphs(u8g2_font(source, "u8g2_font_5x8_mr"))

    pack = args.out / "MrRobot"
    if pack.exists():
        shutil.rmtree(pack)
    sheet = []

    manifest = ["Filetype: Flipper Animation Manifest", "Version: 1", ""]
    for name, (make, weight) in ANIMS.items():
        frames, rate = make()
        unique, order = [], []
        for frame in frames:
            key = frame.tobytes()
            if key not in unique:
                unique.append(key)
            order.append(unique.index(key))
        folder = pack / "Anims" / name
        folder.mkdir(parents=True)
        for i, key in enumerate(unique):
            Image.frombytes("L", (W, H), key).convert("1", dither=0).save(folder / f"frame_{i}.png")
        (folder / "meta.txt").write_text(
            "Filetype: Flipper Animation\nVersion: 1\n\n"
            f"Width: {W}\nHeight: {H}\nPassive frames: {len(order)}\nActive frames: 0\n"
            f"Frames order: {' '.join(map(str, order))}\nActive cycles: 0\nFrame rate: {rate}\n"
            "Duration: 360\nActive cooldown: 0\n\nBubble slots: 0\n",
            newline="\n",
        )
        manifest += [f"Name: {name}", "Min butthurt: 0", "Max butthurt: 18", "Min level: 1",
                     "Max level: 30", f"Weight: {weight}", ""]
        sheet.append([frames[len(frames) * k // 6] for k in range(6)])
    (pack / "Anims" / "manifest.txt").write_text("\n".join(manifest), newline="\n")

    drawn = icons()
    for name, img in drawn.items():
        path = pack / "Icons" / f"{name}.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        size = re.search(r"_(\d+)x(\d+)$", name)
        assert img.size == (tuple(map(int, size.groups())) if size else (W, H)), (name, img.size)
        img.convert("1", dither=0).save(path)

    (pack / "Fonts").mkdir()
    (pack / "Fonts" / "Primary.u8f").write_bytes(
        narrow(u8g2_font(source, "u8g2_font_t0_11b_mr"), {" ": 3, ".": 4})
    )

    if args.preview:
        page = Image.new("L", (6 * 132, (len(sheet) + 5) * 68), 128)
        for r, shots in enumerate(sheet):
            for c, frame in enumerate(shots):
                page.paste(frame, (c * 132 + 2, r * 68 + 2))
        for i, img in enumerate(drawn.values()):
            page.paste(img, (i % 6 * 132 + 2, (len(sheet) + i // 6) * 68 + 2))
        page.resize((page.width * 2, page.height * 2), 0).save(args.preview)
    print(f"{pack}: {len(ANIMS)} animations, {len(drawn)} icons")


if __name__ == "__main__":
    main()
