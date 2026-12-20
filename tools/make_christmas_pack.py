#!/usr/bin/env python3
"""Draw the Christmas asset pack: the dolphin with a hat, the tree, the sleigh, the fire.

  python tools/make_christmas_pack.py OUT_DIR [--preview sheet.png]

writes OUT_DIR/Christmas/{Anims,Icons}. The scenes are drawn here; the pictures
are the dolphins of the firmware with a hat on. The format is that of
make_mrrobot_pack.py.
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

import gen_boot_splash as splash
from make_mrrobot_pack import bits, u8g2_font
from make_site_ui import unpack
from mrrobot_art import H, S, W, dither, grid, load_glyphs, text, text_width

ROOT = Path(__file__).resolve().parent.parent


def canvas():
    img = Image.new("L", (W, H), 0)
    return img, ImageDraw.Draw(img)


def snow(img, n, count, seed=1, flakes=34, fill=255, below=H):
    """Flakes that are back where they began after `count` frames."""
    rng = random.Random(seed)
    for _ in range(flakes):
        x, y, rounds, phase = rng.randrange(W), rng.random(), rng.choice([1, 1, 2]), rng.random() * 6.28
        turn = n / count
        py = int((y + rounds * turn) % 1 * H)
        px = int(x + 3 * math.sin(phase + 2 * math.pi * turn)) % W
        if py >= below:
            continue
        img.putpixel((px, py), fill)
        if rounds == 2 and px + 1 < W and py + 1 < H:  # a near one
            ImageDraw.Draw(img).rectangle((px, py, px + 1, py + 1), fill=fill)


def big_text(img, y, string, scale=2, x=None, fill=255):
    text(img, (W - text_width(string, scale)) // 2 if x is None else x, y, string, fill, scale)


# ------------------------------------------------------------------ animations


def anim_dolphin():
    """It jumps out of a winter sea and keeps its hat on."""
    frames, count = [], 24
    for n in range(count):
        img, d = canvas()
        turn = 2 * math.pi * n / count
        d.ellipse((92, 5, 110, 23), fill=255)  # the moon
        d.ellipse((98, 2, 114, 18), fill=0)
        snow(img, n, count, 3, 26)
        sea = [53 + 1.6 * math.sin(x * 0.11 + turn) + 1.2 * math.sin(x * 0.05 - turn) for x in range(W)]
        t = (n - 3) / 15
        if 0 <= t <= 1:
            angle = -58 + 116 * t
            body, hat, trim = splash.render(angle), *splash.render_hat(angle)
            cx, cy = 30 + 66 * t, 56 - 36 * math.sin(math.pi * t)
            left, top = round(cx - splash.SIZE / 2), round(cy - splash.SIZE / 2)
            mark = np.array(hat) > 0
            edge = np.array(trim) > 0
            for y in range(splash.SIZE):
                for x in range(splash.SIZE):
                    px, py = left + x, top + y
                    if not (0 <= px < W and 0 <= py < sea[px]):
                        continue
                    if edge[y, x]:
                        img.putpixel((px, py), 255)
                    elif mark[y, x]:
                        img.putpixel((px, py), 255 if (px + py) % 2 else 0)
                    elif body.getpixel((x, y)):
                        img.putpixel((px, py), 255)
        for x in range(W):
            top = round(sea[x])
            d.line((x, top, x, top + 1), fill=255)
            if (x // 5 + 1) % 3:
                img.putpixel((x, min(H - 1, top + 5)), 255)
            if x // 4 % 4 == 0:
                img.putpixel((x, min(H - 1, top + 8)), 255)
        for at, x0 in ((3, 30), (18, 96)):  # spray
            age = (n - at) / 5
            if 0 <= age < 1:
                for k in range(10):
                    x = x0 + (k - 4.5) * 4 * age
                    y = 52 - (30 + k * 37 % 17) * age * (1 - age)
                    d.rectangle((x, y, x + 1, y + 1), fill=255)
        frames.append(img)
    return frames, 7


def anim_tree():
    frames, count = [], 16
    rng = random.Random(5)
    lamps = []
    for y in range(15, 50, 5):
        tier = (y - 11) % 14
        half = 4 + (y - 11) * 0.42 + tier * 0.22 - 2
        for k in range(-3, 4):
            x = k * 6 + (y // 5 % 2) * 3
            if abs(x) <= half - 1:
                lamps.append((94 + x, y + (x * x) // 90, rng.randrange(4)))
    for n in range(count):
        img, d = canvas()
        snow(img, n, count, 8, 30, below=54)
        X, Y = grid()
        light = np.zeros_like(X)
        for k in range(3):  # three skirts, lit from the left
            top, bottom = 9 + k * 12, 25 + k * 13
            half = (Y - top) / (bottom - top) * (10 + k * 5.5)
            inside = (Y > top) & (Y < bottom) & (np.abs(X - 94) < half)
            shade = 0.42 - 0.30 * (X - 94) / (12 + k * 6) - 0.28 * ((Y - top) / (bottom - top)) ** 3
            light = np.where(inside, np.clip(shade, 0.07, 0.6), light)
        tree = np.array(dither(light))
        mask = light.reshape(H, S, W, S).mean((1, 3)) > 0.02
        arr = np.array(img)
        arr[mask] = tree[mask]
        img = Image.fromarray(arr)
        d = ImageDraw.Draw(img)
        d.rectangle((91, 50, 97, 56), fill=0)
        d.line((92, 51, 92, 56), fill=255)
        for x, y, group in lamps:
            if (n // 2 + group) % 4 < 2:
                d.rectangle((x - 2, y - 2, x + 2, y + 2), fill=0)
                d.rectangle((x - 1, y - 1, x + 1, y + 1), fill=255)
            else:
                d.rectangle((x - 1, y - 1, x + 1, y + 1), fill=0)
                d.point((x, y), fill=255)
        long = 6 if n % 8 < 4 else 4
        d.rectangle((90, 4, 98, 11), fill=0)
        for a in range(5):
            b = -math.pi / 2 + a * 2 * math.pi / 5
            d.line((94, 7, 94 + long * math.cos(b), 7 + long * math.sin(b)), fill=255, width=2)
        for x in range(W):  # the ground
            d.line((x, round(56 + 1.5 * math.sin(x * 0.06)), x, H), fill=255)
        for x, y, w, h in ((66, 50, 13, 10), (108, 49, 12, 11)):
            d.rectangle((x, y, x + w, y + h), fill=0, outline=255)
            d.rectangle((x - 1, y - 1, x + w + 1, y + h + 1), outline=0)
            d.line((x + w // 2, y, x + w // 2, y + h), fill=255)
            d.line((x, y + 4, x + w, y + 4), fill=255)
            d.line([(x + w // 2 - 3, y - 4), (x + w // 2, y - 1), (x + w // 2 + 3, y - 4)], fill=255)
        for word, y in (("MERRY", 24), ("X-MAS", 44)):
            x = 5
            ImageDraw.Draw(img).rectangle((x - 2, y - 15, x + text_width(word, 2), y + 2), fill=0)
            big_text(img, y, word, 2, x)
        frames.append(img)
    return frames, 6


DEER = [
    ".........X.X.", ".........XXX.", "..........XX.", "X.........XXX", ".XXXXXXXXXXX.", ".XXXXXXXXX...", "..XXXXXXX....",
]
LEGS = (["..X.X...X.X..", ".X...X.X...X."], ["...XX...XX...", "...X.X..X.X.."])
SLEIGH = [
    "....XX...............", "...XXXX..............", "...XXX...............", ".XXXXXX..............", "XXXXXXXX..........X..",
    "XXXXXXXXXXXXXXXXXXX..", ".XXXXXXXXXXXXXXXXX...", "..XXXXXXXXXXXXXXX....", "...X........X.......X", "XXXXXXXXXXXXXXXXXXXX.",
]


def anim_sleigh():
    """Past the moon, over the roofs."""
    frames, count = [], 28
    rng = random.Random(2)
    stars = [(rng.randrange(W), rng.randrange(34), rng.randrange(14)) for _ in range(26)]
    for n in range(count):
        img, d = canvas()
        for x, y, phase in stars:
            if (n + phase) % 14 > 2:
                img.putpixel((x, y), 255)
        d.ellipse((40, 1, 88, 49), fill=0)
        d.ellipse((42, 3, 86, 47), fill=255)
        for x, y, r in ((55, 14, 4), (72, 32, 5), (62, 36, 2), (74, 14, 2)):
            for yy in range(y - r, y + r + 1):
                for xx in range(x - r, x + r + 1):
                    if (xx - x) ** 2 + (yy - y) ** 2 <= r * r and (xx + yy) % 2 == 0:
                        img.putpixel((xx, yy), 0)
        px = img.load()

        def put(rows, x, y):
            for j, row in enumerate(rows):
                for i, c in enumerate(row):
                    if c == "X" and 0 <= x + i < W and 0 <= y + j < H:
                        near = (x + i - 64) ** 2 + (y + j - 25) ** 2 <= 22 * 22
                        px[x + i, y + j] = 0 if near else 255

        def height(x):
            return round(26 - 9 * math.sin(math.pi * np.clip((x + 20) / (W + 40), 0, 1)))

        head = -70 + n * (W + 78) // (count - 1)
        put(SLEIGH, head, height(head + 10))
        for k in range(3):
            x = head + 25 + k * 15
            y = height(x + 6) + [0, 1][(n + k) % 2]
            put(DEER + LEGS[(n + k) % 2], x, y)
            put(["XXXX"], x - 4, y + 4)
        for k in range(5):  # the trail glitters
            x, y = head - 4 - k * 6, height(head) + 5 + (k * 7 + n * 3) % 6 - 2
            put(["X"], x, y)
        # roofs under snow, with people still up
        d.rectangle((0, 58, W, H), fill=255)
        for x, w, h, lit in ((2, 22, 12, 0), (30, 17, 9, 5), (82, 18, 10, 9), (104, 22, 13, 3)):
            y = 60 - h
            d.rectangle((x, y, x + w, 61), fill=0, outline=255)
            d.polygon([(x - 3, y), (x + w // 2, y - 8), (x + w + 3, y)], fill=255)
            for wx in (x + 4, x + w - 7):
                on = (n + lit + wx) % 20 > 2
                d.rectangle((wx, y + 3, wx + 3, y + 6), fill=255 if on else 0, outline=255)
        snow(img, n, count, 4, 16)
        frames.append(img)
    return frames, 7


def anim_fire():
    """Stockings over the fire."""
    frames, count = [], 12
    X, Y = grid()
    for n in range(count):
        img, d = canvas()
        for y in range(0, H, 6):  # bricks
            d.line((0, y, W, y), fill=255)
            for x in range((y // 6 % 2) * 7, W, 14):
                d.line((x, y, x, y + 5), fill=255)
        d.rectangle((18, 0, 109, 5), fill=0)
        d.rectangle((14, 5, 113, 9), fill=255, outline=0)  # the shelf
        d.rounded_rectangle((26, 18, 101, 70), 10, fill=0, outline=255)
        turn = 2 * math.pi * n / count
        light = np.zeros_like(X)
        for cx, wide, tall, speed, phase in ((46, 9, 20, 1, 0), (58, 10, 30, 2, 2), (68, 11, 27, 1, 4), (80, 9, 19, 2, 1)):
            up = (59 - Y) / (tall * (1 + 0.16 * math.sin(speed * turn + phase)))
            lean = 3.2 * np.sin(up * 4 + phase - speed * turn) * up
            body = 1 - np.abs(X - cx - lean) / (wide * np.sqrt(np.clip(1 - up, 0, 1)) + 0.01)
            light = np.maximum(light, np.where((up > 0) & (up < 1), np.clip(body * 1.9, 0, 1) * (1.05 - 0.35 * up), 0))
        flames = np.array(dither(light))
        arr = np.array(img)
        hole = np.zeros((H, W), bool)
        hole[20:60, 29:99] = True
        arr[hole] = flames[hole]
        img = Image.fromarray(arr)
        d = ImageDraw.Draw(img)
        for k in range(6):  # sparks
            x = 42 + (k * 17) % 46
            y = 50 - ((n + k * 5) % count) * 2.4
            if y > 22:
                d.point((x + round(2 * math.sin(turn + k)), y), fill=255)
        d.line((38, 60, 90, 57), fill=255, width=3)
        d.line((38, 57, 90, 61), fill=255, width=3)
        for x in (36, 60, 84):  # stockings
            swing = round(0.8 * math.sin(turn + x))
            d.polygon([(x, 9), (x + 9, 9), (x + 9 + swing, 22), (x + 14 + swing, 25), (x + 13 + swing, 29), (x + 3 + swing, 29),
                       (x + swing, 25)], fill=0, outline=255)
            d.rectangle((x - 1, 8, x + 10, 13), fill=255, outline=0)
        for x in (19, 102):  # candles
            d.rectangle((x, 0, x + 3, 4), fill=255)
        for x in range(26, 100, 8):  # the garland on the shelf
            on = (x // 8 + n // 2) % 3 == 0
            d.rectangle((x, 1, x + (2 if on else 0), 3 if on else 1), fill=255)
        frames.append(img)
    return frames, 7


def anim_lights():
    """Two strings of lamps, and the wish between them."""
    frames = []
    words = (("MERRY", "CHRISTMAS"), ("HAPPY", "NEW YEAR"))
    for n in range(24):
        img, d = canvas()
        snow(img, n, 24, 12, 24)
        for base, way in ((2, 1), (61, -1)):
            line = [base + way * 6 * math.sin(math.pi * (x % 43) / 43) for x in range(W)]
            for x in range(W):
                img.putpixel((x, round(line[x])), 255)
            for k, x in enumerate(range(5, W, 11)):
                y = round(line[x]) + way * 4
                on = (k + n // 2) % 3 == 0
                d.ellipse((x - 2, y - 3, x + 2, y + 3), fill=255 if on else 0, outline=255)
        top, bottom = words[n // 12]
        shown = n % 12
        for word, y in ((top, 31), (bottom, 50)):
            wide = text_width(word, 2)
            part = word[: max(0, shown * 2 - (0 if word == top else 3))]
            x = (W - wide) // 2
            d.rectangle((x - 3, y - 15, x + wide + 1, y + 2), fill=0)
            big_text(img, y, part, 2, x)
        frames.append(img)
    return frames, 5


ANIMS = {
    "XMAS_DOLPHIN": (anim_dolphin, 5),
    "XMAS_TREE": (anim_tree, 5),
    "XMAS_SLEIGH": (anim_sleigh, 4),
    "XMAS_FIRE": (anim_fire, 4),
    "XMAS_LIGHTS": (anim_lights, 3),
}


# ----------------------------------------------------------------------- icons

# name: (how far the dolphin moves down, middle of the forehead, width of the hat, the side it falls to)
HATS = {
    "Dolphin/DolphinDone_80x58": (11, 50, 34, -1),
    "Dolphin/DolphinReadingSuccess_59x63": (11, 19, 30, -1),
    "Dolphin/DolphinSaved_92x58": (11, 62, 34, 1),
    "Dolphin/DolphinSuccess_91x55": (11, 36, 34, -1),
    "Dolphin/DolphinWait_59x54": (11, 27, 33, -1),
    "Dolphin/WarningDolphin_45x42": (9, 20, 25, -1),
    "Dolphin/WarningDolphinFlip_45x42": (9, 24, 25, 1),
    "NFC/NFC_dolphin_emulation_51x64": (11, 22, 31, -1),
    "Passport/passport_happy_46x49": (10, 21, 27, -1),
    "Passport/passport_okay_46x49": (10, 25, 30, 1),
    "Passport/passport_bad_46x49": (10, 20, 30, -1),
    "RFID/RFIDDolphinSend_97x61": (11, 22, 31, -1),
    "RFID/RFIDDolphinReceive_97x61": (11, 22, 31, -1),
    "Settings/dolph_cry_49x54": (11, 24, 33, -1),
    "iButton/iButtonDolphinVerySuccess_92x55": (11, 35, 34, -1),
    "Interface/Lockscreen": (0, 102, 36, 1),
}


def stock(source, name):
    short = name.split("/")[1]
    size = re.search(r"_(\d+)x(\d+)$", name)
    w, h = map(int, size.groups()) if size else (W, H)
    raw = re.search(rf"_I_{short}_0\[\] = \{{([^}}]*)\}}", source).group(1)
    rows = np.frombuffer(unpack(bytes(int(b, 16) for b in raw.split(",") if b.strip()), (w + 7) // 8 * h), np.uint8)
    drawn = np.unpackbits(rows.reshape(h, -1), axis=1, bitorder="little")[:, :w]
    return Image.fromarray(np.where(drawn, 0, 255).astype(np.uint8))


def put_hat(img, x, y, wide, side, on_black=False):
    """The brim is centred on x, y. On black the cloth gets an outline."""
    k = 8
    big = Image.new("L", (img.width * k, img.height * k), 128)
    d = ImageDraw.Draw(big)
    half = wide / 2

    def p(u, v):
        return ((x + side * u * half) * k, (y - v * half) * k)

    def blob(points, fill):
        d.polygon([p(*q) for q in splash.smooth(points)], fill=fill)

    blob([(-0.86, 0.1), (-0.72, 0.5), (-0.3, 0.86), (0.3, 0.92), (0.85, 0.66), (1.12, 0.36), (0.94, 0.28), (0.78, 0.36), (0.84, 0.1)], 0)
    d.line([p(0.3, 0.62), p(0.62, 0.52), p(0.8, 0.4)], fill=255, width=k)
    for grow, fill in ((1.0, 0), (0.0, 255)):
        r = half * 0.19 + grow
        cx, cy = p(1.12, 0.3)
        d.ellipse((cx - r * k, cy - r * k, cx + r * k, cy + r * k), fill=fill)
        left, top = p(-1, 0.2) if side > 0 else p(1, 0.2)
        right, bottom = p(1, -0.2) if side > 0 else p(-1, -0.2)
        g = grow * k
        d.rounded_rectangle((left - g, top - g, right + g, bottom + g), half * 0.22 * k, fill=fill)
    small = np.array(big.resize(img.size, Image.BOX), int)
    out = np.array(img)
    cloth = small < 100
    if on_black:
        around = np.pad(cloth, 1)
        around = around[1:-1, :-2] | around[1:-1, 2:] | around[:-2, 1:-1] | around[2:, 1:-1]
        out[around] = 255
    out[cloth] = 0
    out[small > 170] = 255
    return Image.fromarray(out)


def icons():
    source = (ROOT / "components/assets/assets_icons.c").read_text(encoding="latin-1")
    out = {}
    for name, (down, x, wide, side) in HATS.items():
        old = stock(source, name)
        img = Image.new("L", old.size, 0 if "passport" in name else 255)
        img.paste(old, (0, down))
        y = down + 3 if down else 27
        img = put_hat(img, x, y, wide, side, "passport" in name)
        if "passport" in name:
            ImageDraw.Draw(img).rounded_rectangle((0, 0, img.width - 1, img.height - 1), 3, outline=0)
        if name.endswith("Lockscreen"):  # it snows on the beach
            rng = random.Random(6)
            for _ in range(60):
                fx, fy = rng.randrange(W), rng.randrange(26, H)
                if img.getpixel((fx, fy)) and fx < 66:
                    img.putpixel((fx, fy), 0)
        out[name] = img
    return out


# ------------------------------------------------------------------------ main


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--preview", type=Path)
    args = ap.parse_args()
    load_glyphs(u8g2_font((ROOT / "components/u8g2/u8g2_fonts.c").read_text(encoding="latin-1"), "u8g2_font_5x8_mr"))

    pack = args.out / "Christmas"
    if pack.exists():
        shutil.rmtree(pack)
    sheet, manifest, files = [], ["Filetype: Flipper Animation Manifest", "Version: 1", ""], 0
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
        files += len(unique)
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
        path.write_bytes(struct.pack("<ii", *img.size) + bits(img))

    if args.preview:
        page = Image.new("L", (6 * 132, (len(sheet) + 3) * 68), 128)
        for r, shots in enumerate(sheet):
            for c, frame in enumerate(shots):
                page.paste(frame, (c * 132 + 2, r * 68 + 2))
        for i, img in enumerate(drawn.values()):
            page.paste(img, (i % 6 * 132 + 2, (len(sheet) + i // 6) * 68 + 2))
        page.resize((page.width * 2, page.height * 2), 0).save(args.preview)
    print(f"{pack}: {len(ANIMS)} animations, {files} frames, {len(drawn)} icons")


if __name__ == "__main__":
    main()
