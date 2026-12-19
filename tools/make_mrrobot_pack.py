#!/usr/bin/env python3
"""Draw the MrRobot asset pack: the mask, Elliot, terminal, arcade, subway.

Everything is drawn here from shapes and text; no picture, logo or still from
the TV series is used.

  python tools/make_mrrobot_pack.py OUT_DIR [--preview sheet.png]

writes OUT_DIR/MrRobot/{Anims,Icons,Fonts}. Copy that folder to
/ext/asset_packs on the card and pick it in Momentum > Interface > Graphics.

The pictures are written in the compiled format of Flipper packs (.bm, .bmx):
raw bits, 1 is a drawn pixel, dark on the device. Firmware before own.8 cannot
read PNG packs.
"""
import argparse
import math
import random
import re
import shutil
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from mrrobot_art import (
    H, S, W, badge, dither, elliot, glitch, grid, grown, load_glyphs, mask_badge, mask_man, put, robot, text, text_width,
)


# ------------------------------------------------------------------ animations


def anim_mask():
    """A pirate broadcast: the masked man looks into the camera and laughs."""
    rng = random.Random(4)
    frames = []
    count = 24
    for n in range(count):
        phase = n / count * 2 * math.pi
        if n in (17, 18):
            noise = np.random.default_rng(n).random((H, W)) < 0.45
            img = Image.fromarray(np.where(noise, 255, 0).astype(np.uint8))
            ImageDraw.Draw(img).rectangle((8, 21, 119, 43), fill=0)
            x = (W - text_width("FSOCIETY", 2)) // 2
            frames.append(glitch(text_on(img, x, 39, "FSOCIETY", 2), rng, 3))
            continue
        light = np.full((H, W), 0.0)
        light[::2] = 0.18 + 0.05 * math.sin(phase)
        light[(n * 5) % 80 % H :][:3] = 0.4  # the rolling bar of a camera
        back = np.random.default_rng(n + 90).random((H, W)) < light
        art, mask = mask_man((W, H), 64, 1, 1.02, tilt=0.045 * math.sin(phase), blink=n in (8, 9),
                             jaw=[0, 1.4, 2.4, 1.2][n % 4] if 10 <= n < 17 else 0)
        img = put(np.where(back, 255, 0).astype(np.uint8), art, mask)
        frames.append(glitch(img, rng, 5) if n in (16, 19) else img)
    return frames, 6


def text_on(img, x, y, string, scale=1, fill=255):
    text(img, x, y, string, fill, scale)
    return img


def anim_elliot():
    """Close up. He looks past you, blinks, code runs in the dark behind him."""
    rng = random.Random(7)
    frames = []
    columns = [(c, rng.randrange(8), rng.choice([1, 1, 2])) for c in range(22)]
    looks = [0] * 5 + [-1] * 5 + [0] * 3 + [1] * 5 + [0] * 6
    for n, look in enumerate(looks):
        back = Image.new("L", (W, H), 0)
        for c, start, speed in columns:
            head = (start * 8 + n * 8 * speed // 3) % 64
            for j in range(4):
                glyph = random.Random(c * 97 + (head // 8 - j) % 8 * 13).choice("01")
                text(back, c * 6 - 2, (head - j * 8) % 64 + 7, glyph)
        art, mask = elliot((W, H), 64, -8, 1.5, look=look, blink=n in (3, 13, 21), light=1.0)
        img = put(back, art, mask)
        frames.append(glitch(img, rng, 4) if n in (10, 22) else img)
    return frames, 6


def anim_terminal():
    frames = []

    def show(lines, cursor=False):
        img = Image.new("L", (W, H), 0)
        d = ImageDraw.Draw(img)
        d.rectangle((0, 0, W - 1, 8), fill=255)
        text(img, 3, 7, "elliot@fsociety", 0)
        x = 3
        for r, line in enumerate(lines[-6:]):
            x = text(img, 3, 18 + r * 9, line)
        if cursor:
            r = min(len(lines), 6) - 1
            d.rectangle((x + 1, 11 + r * 9, x + 5, 18 + r * 9), fill=255)
        frames.append(img)

    # "hello, friend" in big letters first
    phrase = "hello, friend."
    for n in [*range(0, len(phrase) + 1), *[len(phrase)] * 6]:
        img = Image.new("L", (W, H), 0)
        first, second = phrase[:6], phrase[7:]
        x = text(img, 8, 28, first[: min(n, 6)], 255, 2)
        y = 28
        if n > 6:
            x, y = text(img, 8, 50, second[: n - 7] if n > 7 else "", 255, 2), 50
        if n < len(phrase) or len(frames) % 2:
            ImageDraw.Draw(img).rectangle((x + 1, y - 14, x + 9, y + 1), fill=255)
        frames.append(img)
    done = []
    for command, answer in (("ls", "fsociety.dat"), ("./fsociety.dat", "")):
        for n in range(0, len(command) + 1, 3):
            show(done + ["$ " + command[:n]], True)
        done.append("$ " + command)
        if answer:
            done.append(answer)
    for n in (3, 7, 12, 16):
        show(done + ["[" + "#" * n + "." * (16 - n) + "]"])
    art, mask = mask_man((W, H), 94, 12, 0.72)
    for n in range(8):
        img = Image.new("L", (W, H), 0)
        img = put(img, art, mask)
        text(img, 4, 24, "we are")
        text(img, 4, 36, "fsociety")
        if n % 2 == 0:
            ImageDraw.Draw(img).rectangle((4, 42, 8, 49), fill=255)
        frames.append(glitch(img, random.Random(n), 6) if n < 2 else img)
    return frames, 6


def anim_arcade():
    """The arcade on the boardwalk. Two letters of its sign keep dying."""
    rng = random.Random(3)
    stars = [(rng.randrange(W), rng.randrange(20), rng.randrange(12)) for _ in range(22)]
    frames = []
    count = 24
    cx, cy, r = 104, 24, 20
    for n in range(count):
        big = Image.new("L", (W * S, H * S), 0)
        d = ImageDraw.Draw(big)
        turn = n / count * 2 * math.pi / 5

        def p(angle, radius):
            return ((cx + radius * math.cos(angle)) * S, (cy + radius * math.sin(angle)) * S)

        for radius, fill, width in ((r, 255, 4), (r - 6, 130, 3)):
            d.ellipse([(cx - radius) * S, (cy - radius) * S, (cx + radius) * S, (cy + radius) * S], outline=fill, width=width)
        for j in range(10):
            d.line([p(turn + j * math.pi / 5, 2), p(turn + j * math.pi / 5, r)], fill=150, width=2)
        for foot in (-11, 11):
            d.line([(cx * S, cy * S), ((cx + foot) * S, 54 * S)], fill=255, width=5)
        img = dither(np.asarray(big) / 255)
        for x, y, phase in stars:
            if (n + phase) % 12 > 1:
                img.putpixel((x, y), 255)
        d = ImageDraw.Draw(img)
        for j in range(10):
            a = turn + j * math.pi / 5
            gx, gy = round(cx + r * math.cos(a)), round(cy + r * math.sin(a))
            d.rectangle((gx - 2, gy, gx + 2, gy + 3), fill=0, outline=255)
        # the building
        d.rectangle((3, 8, 89, 54), fill=0, outline=255)
        d.rectangle((6, 11, 86, 33), fill=0, outline=255)
        for j in range(21):  # bulbs run round the sign
            if (j + n) % 3 == 0:
                d.point((8 + j * 4 - 2, 9), fill=255)
                d.point((8 + j * 4 - 2, 35), fill=255)
        dying = n in (0, 1, 3, 12, 14) or n >= 18
        for j, letter in enumerate("FUN"):
            if j == 0 or not dying:
                for bold in (0, 1):
                    text(img, 33 + j * 10 + bold, 21, letter)
        for j, letter in enumerate("SOCIETY"):
            for bold in (0, 1):
                text(img, 13 + j * 10 + bold, 31, letter)
        # shutters, the door stands ajar with light behind it
        for y in range(38, 54, 2):
            d.line((6, y, 34, y), fill=255)
            d.line((58, y, 86, y), fill=255)
        d.rectangle((38, 37, 54, 54), fill=0, outline=255)
        d.polygon([(41, 39), (50, 41), (50, 54), (41, 54)], fill=255)
        # boardwalk
        d.rectangle((0, 55, W, H), fill=0)
        d.line((0, 55, W, 55), fill=255)
        for x in range(-40, W + 40, 10):
            d.line((x, 55, 64 + (x - 64) * 2, 64), fill=255)
        # someone in a hood walks up to the door
        walk = min(n, 16)
        hx = 118 - walk * 4
        step_ = n % 2 if n < 16 else 0
        d.ellipse((hx - 4, 38, hx + 4, 47), fill=0, outline=255)
        d.rounded_rectangle((hx - 5, 45, hx + 5, 56), 2, fill=0, outline=255)
        d.rectangle((hx - 1, 47, hx + 4, 53), fill=0, outline=255)  # backpack
        d.line((hx - 2, 56, hx - 2 - 2 * step_, 61), fill=255)
        d.line((hx + 2, 56, hx + 2 + 2 * step_, 61), fill=255)
        frames.append(img)
    return frames, 5


def anim_subway():
    """The night train. When the light goes, the man beside him is gone."""
    frames = []
    count = 24
    X, Y = grid()
    for n in range(count):
        phase = n / count * 2 * math.pi
        dark = n in (10, 11, 12) or n in (21, 22)
        there = n < 11 or n >= 22
        light = np.full_like(X, 0.03 if dark else 0.16)
        for wx in (4, 46, 88):
            frame = (X > wx - 2) & (X < wx + 38) & (Y > 4) & (Y < 30)
            inside = (X > wx) & (X < wx + 36) & (Y > 6) & (Y < 28)
            lamp = ((X + n * 256 / count) % 64) / 64
            streak = np.exp(-(((lamp - 0.5) / 0.07) ** 2) - ((Y - 12) / 2.0) ** 2)
            tail = np.where(lamp > 0.5, np.exp(-(lamp - 0.5) * 9), 0) * np.exp(-(((Y - 12) / 1.1) ** 2))
            light = np.where(frame, 0.2 if dark else 0.75, light)
            light = np.where(inside, np.maximum(streak, tail * 0.8), light)
        light = np.where((Y > 1) & (Y < 2.2), 0.9, light)
        base = dither(light)
        glow = 0.4 if dark else 1.0
        if there:
            base = put(base, *robot((W, H), 92, 14, 0.98, glow))
        base = put(base, *elliot((W, H), 40, 10 + round(0.6 * math.sin(phase * 3)), 1.0, look=1 if 3 < n < 10 or 13 < n < 18 else 0,
                                 blink=n in (2, 19), light=glow, flat=not dark))
        frames.append(base)
    return frames, 6


def anim_signal():
    """Words that break through the noise."""
    rng = random.Random(5)
    frames = []
    for top, bottom in (("HELLO,", "FRIEND"), ("WE ARE", "FSOCIETY"), ("ARE YOU", "A 1 OR A 0")):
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
    "ROBOT_MASK": (anim_mask, 5),
    "ROBOT_ELLIOT": (anim_elliot, 5),
    "ROBOT_TERMINAL": (anim_terminal, 4),
    "ROBOT_ARCADE": (anim_arcade, 4),
    "ROBOT_SUBWAY": (anim_subway, 4),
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

    img = mask_badge((80, 58), 32, 1, 0.9)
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

    img = mask_badge((91, 55), 42, 1, 0.86)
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
    img.paste(mask_badge((W, H), 102, 8, 0.9).crop((66, 0, W, H)), (66, 0))
    out["Interface/Lockscreen"] = img

    img = badge((51, 64), 24, 6, 0.8)
    d = ImageDraw.Draw(img)
    gadget(d, 11, 49)
    waves(d, 38, 9, (4, 8))
    out["NFC/NFC_dolphin_emulation_51x64"] = img

    for name, mood in (("happy", "happy"), ("okay", "flat"), ("bad", "bad")):
        img = badge((46, 49), 23, 4, 0.94, mood)
        hatch = np.mgrid[0:49, 0:46].sum(0) % 4 == 0
        free = ~grown(elliot((46, 49), 23, 4, 0.94, mood, flat=True)[1])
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

    img = mask_badge((92, 55), 48, 1, 0.86)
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


def bits(img):
    """Picture data as the firmware expects it: a 0 for "not compressed", then rows."""
    drawn = np.array(img.convert("1", dither=0)) == 0
    return b"\0" + np.packbits(drawn, axis=1, bitorder="little").tobytes()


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
            (folder / f"frame_{i}.bm").write_bytes(bits(Image.frombytes("L", (W, H), key)))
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
        path = pack / "Icons" / f"{name}.bmx"
        path.parent.mkdir(parents=True, exist_ok=True)
        size = re.search(r"_(\d+)x(\d+)$", name)
        assert img.size == (tuple(map(int, size.groups())) if size else (W, H)), (name, img.size)
        path.write_bytes(struct.pack("<ii", *img.size) + bits(img))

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
