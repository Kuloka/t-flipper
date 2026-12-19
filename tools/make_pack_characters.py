#!/usr/bin/env python3
"""Put the character of a pack everywhere the pack left the dolphin.

WatchDogs: a spiked mask with lit eyes. Momentum: the capybara on the desktop.

The pack came with the stock dolphin in half of its pictures. This draws the mask
from shapes for every one of them and adds a desktop animation; the other
animations, the passport and the fonts of the pack stay as they are.

  python tools/make_pack_characters.py PACK_DIR [--preview sheet.png]
"""
import argparse
import random
import re
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from make_mrrobot_pack import bits, gadget, text_on, u8g2_font, waves
from mrrobot_art import H, W, Pen, glitch, grown, load_glyphs, put, text_width

# What the eyes show, as strokes around the middle of a lens about 11 x 9 wide.
# The mask is symmetric: x grows away from the nose.
EYES = {
    "happy": [[(-4.6, 3), (0, -3), (4.6, 3)]],
    "flat": [[(-4.6, 0), (4.6, 0)]],
    "x": [[(-3.8, -3.6), (3.8, 3.6)], [(-3.8, 3.6), (3.8, -3.6)]],
    "angry": [[(-4.6, 2.4), (4.6, -2.4)], [(-4.6, 3.6), (4.6, 3.6)]],
    "sad": [[(-4, -3), (4, 1)], [(2.6, 3), (2.6, 5)]],
    "wide": [[(-3.6, -3.4), (3.6, -3.4), (3.6, 3.4), (-3.6, 3.4), (-3.6, -3.4)]],
    "heart": [[(0, 4), (-4, 0), (-2.2, -3.2), (0, -1), (2.2, -3.2), (4, 0), (0, 4)]],
}


def wrench(size, cx, top, k, eyes="happy", tilt=0.0, flat=False, look=0.0):
    """Hood, studded mask, goggles, a respirator. About 72 units high."""
    p = Pen(size, cx, top, k, tilt)
    fine = k > 0.75
    # shoulders and hood
    p.shape([(0, 56), (14, 57), (26, 62), (35, 70), (38, 110), (0, 110)], 0, mirror=True, smooth=False)
    p.shape([(0, 2), (11, 4), (20, 12), (25, 25), (25, 44), (22, 58), (13, 66), (0, 68)], 70, mirror=True)
    p.line([(0, 2), (11, 4), (20, 12), (25, 25), (25, 44), (22, 58)], 255, 0.9, both=True)
    # mask
    p.shape([(0, 12), (10, 13), (17, 20), (19, 31), (18, 44), (13, 56), (6, 63), (0, 64)], 0, mirror=True)
    # spikes: a row over the brow, then down both cheeks
    long = 1.0 if fine else 1.25
    for x, y, dx, dy in [(0, 18, 0, -10), (6.6, 18.4, 2.4, -9), (12.6, 21.4, 5.4, -7.4),
                         (17.6, 39, 8, 1), (16.6, 46, 7.6, 3), (14, 53, 6.6, 5)]:
        dx, dy = dx * long, dy * long
        wx, wy = -dy * 0.26, dx * 0.26
        for side in (1, -1) if x else (1,):
            p.shape([(side * (x + wx), y + wy), (side * (x + dx), y + dy), (side * (x - wx), y - wy)],
                    255, smooth=False)
    # goggles
    p.shape([(0, 24), (9, 22.6), (17.6, 24), (18.6, 31), (16, 37.6), (8, 38.4), (3, 36), (0, 34)], 0, mirror=True)
    p.line([(0, 24), (9, 22.6), (17.6, 24), (18.6, 31), (16, 37.6), (8, 38.4), (3, 36), (0, 34)], 255, 1.0, both=True)
    for side in (1, -1):
        for stroke in EYES[eyes]:
            p.line([(side * (9.8 + x) + look, 30.6 + y) for x, y in stroke], 255, 1.7 if fine else 2.1, smooth=False)
    # respirator
    p.line([(0, 41), (7, 42), (11.4, 47), (9, 56), (4, 60.4), (0, 61)], 255, 1.0, both=True)
    for x, y0, y1 in ((0, 45, 57), (3.6, 45.6, 56), (7, 47.6, 53.6)):
        p.line([(x, y0), (x, y1)], 255, 1.2, both=x > 0, smooth=False)
    if fine:
        p.line([(18, 66), (15, 80)], 160, 0.9, both=True, smooth=False)
    return p.result(flat)


def badge(size, cx, top, k, eyes="happy", tilt=0.0):
    art, mask = wrench(size, cx, top, k, eyes, tilt, flat=True)
    return Image.fromarray(np.where(mask, art, np.where(grown(mask), 0, 255)).astype(np.uint8)).copy()


def anim():
    """He looks around, and the eyes tell what he thinks."""
    rng = random.Random(7)
    script = [("flat", 0, 0)] * 3 + [("happy", 0, 0)] * 5 + [("flat", -2, -.04)] * 3 + [("flat", 2, .04)] * 3 + \
        [("wide", 0, 0)] * 4 + [(None, 0, 0)] * 2 + [("x", 0, 0)] * 5 + [("angry", 0, .03)] * 5 + \
        [("heart", 0, -.04)] * 4 + [("happy", 0, 0)] * 2
    frames = []
    for n, (eyes, look, tilt) in enumerate(script):
        light = np.full((H, W), 0.0)
        light[::2] = 0.16
        light[(n * 5) % 80 % H:][:3] = 0.4
        back = Image.fromarray(np.where(np.random.default_rng(n).random((H, W)) < light, 255, 0).astype(np.uint8))
        if eyes is None:
            ImageDraw.Draw(back).rectangle((8, 21, 119, 43), fill=0)
            frames.append(glitch(text_on(back, (W - text_width("DEDSEC", 2)) // 2, 39, "DEDSEC", 2), rng, 3))
            continue
        art, mask = wrench((W, H), 64, 1, 0.98, eyes, tilt, look=look)
        img = put(back, art, mask)
        changed = n and script[n - 1][0] != eyes
        frames.append(glitch(img, rng, 5) if changed else img)
    return frames, 5


def icons():
    out = {}

    def new(name, size, *args):
        img = badge(size, *args)
        out[name] = img
        return ImageDraw.Draw(img)

    def tick(d, x, y, r=9):
        d.ellipse((x - r, y - r, x + r, y + r), fill=255, outline=0)
        d.line([(x - 5, y), (x - 1, y + 4), (x + 5, y - 4)], fill=0, width=2)

    tick(new("Dolphin/DolphinDone_80x58", (80, 58), 34, 1, 0.92), 68, 11)

    # "Deleted" is written at x 80, up to y 19
    d = new("Dolphin/DolphinMafia_119x62", (119, 62), 42, 1, 0.98, "x")
    d.rectangle((95, 30, 103, 33), outline=0)
    d.rectangle((88, 33, 110, 36), fill=0)
    d.polygon([(90, 38), (108, 38), (106, 59), (92, 59)], fill=255, outline=0)
    for x in (95, 99, 103):
        d.line((x, 41, x, 56), fill=0)

    gadget(new("Dolphin/DolphinReadingSuccess_59x63", (59, 63), 29, 1, 0.92), 17, 47)

    # drawn at x 36; "Saved" takes the top left corner of the screen
    d = new("Dolphin/DolphinSaved_92x58", (92, 58), 38, 3, 0.92)
    d.polygon([(64, 30), (84, 30), (87, 33), (87, 53), (64, 53)], fill=255, outline=0)
    d.rectangle((69, 30, 81, 38), fill=0)
    d.rectangle((77, 32, 79, 36), fill=255)
    d.rectangle((68, 42, 83, 53), outline=0)
    d.line((71, 45, 80, 45), fill=0)
    d.line((71, 48, 80, 48), fill=0)

    d = new("Dolphin/DolphinSuccess_91x55", (91, 55), 44, 1, 0.9, "heart")
    for x, y, r in ((8, 10, 4), (80, 9, 5), (85, 26, 3), (5, 27, 3)):
        d.line((x - r, y, x + r, y), fill=0)
        d.line((x, y - r, x, y + r), fill=0)

    new("Dolphin/DolphinWait_59x54", (59, 54), 29, 1, 0.88, "flat")

    for name, cx, sign in (("WarningDolphin", 17, 30), ("WarningDolphinFlip", 28, 0)):
        d = new(f"Dolphin/{name}_45x42", (45, 42), cx, 1, 0.64, "x")
        d.polygon([(sign + 7, 0), (sign + 14, 14), (sign, 14)], fill=255, outline=0)
        d.line((sign + 7, 5, sign + 7, 9), fill=0)
        d.point((sign + 7, 11), fill=0)

    d = new("iButton/iButtonDolphinVerySuccess_92x55", (92, 55), 52, 1, 0.9)
    d.ellipse((3, 18, 17, 32), outline=0, width=2)
    d.ellipse((8, 23, 12, 27), fill=0)

    d = new("Settings/dolph_cry_49x54", (49, 54), 24, 1, 0.9, "sad")

    d = new("NFC/NFC_dolphin_emulation_51x64", (51, 64), 25, 6, 0.8)
    gadget(d, 13, 49)

    for name, way in (("Send", 1), ("Receive", -1)):
        d = new(f"RFID/RFIDDolphin{name}_97x61", (97, 61), 27, 3, 0.9)
        gadget(d, 36, 40)
        waves(d, 62, 47, (6, 11))
        tip = 93 if way > 0 else 80
        d.line((80, 47, 93, 47), fill=0)
        d.line((tip, 47, tip - 4 * way, 43), fill=0)
        d.line((tip, 47, tip - 4 * way, 51), fill=0)

    rng = random.Random(2)
    d = new("SubGhz/Scanning_123x52", (123, 52), 28, 1, 0.9, "flat")
    for x in range(62, 120, 4):
        top = 48 - rng.randint(3, 10) - (18 if x in (86, 90) else 0)
        d.rectangle((x, top, x + 2, 48), fill=0)
    d.line((60, 50, 122, 50), fill=0)

    d = new("SubGhz/Fishing_123x52", (123, 52), 28, 1, 0.9, "wide")
    for x in (84, 92, 100):
        d.line((92, 16, x, 50), fill=0)
    waves(d, 92, 14, (6, 11, 16))
    waves(d, 92, 14, (6, 11, 16), -1)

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
    img.paste(badge((W, H), 101, 3, 0.96, "flat").crop((66, 0, W, H)), (66, 0))
    out["Interface/Lockscreen"] = img

    # the pairing code is written above, in the top 20 rows
    img = Image.new("L", (W, H), 255)
    img.paste(badge((60, 42), 28, 1, 0.8), (0, 22))
    d = ImageDraw.Draw(img)
    x, y = 84, 46
    d.line([(x - 6, y - 6), (x + 6, y + 6), (x, y + 12), (x, y - 12), (x + 6, y - 6), (x - 6, y + 6)], fill=0, width=2)
    waves(d, x + 4, y, (12, 18))
    out["BLE/BLE_Pairing_128x64"] = img

    # U2F: a small mask on the left, a sign on the right
    for name, eyes in (("Connect_me", "flat"), ("Connected", "happy"), ("Auth", "wide"), ("Error", "x")):
        d = new(f"U2F/{name}_62x31", (62, 31), 18, 0, 0.56, eyes)
        if name == "Connect_me":
            d.line((38, 15, 46, 15), fill=0)
            d.rectangle((46, 11, 54, 19), fill=0)
            d.rectangle((55, 13, 59, 17), outline=0)
        elif name == "Auth":
            d.ellipse((38, 10, 47, 19), outline=0, width=2)
            d.line((47, 15, 59, 15), fill=0, width=2)
            d.line((55, 15, 55, 19), fill=0)
            d.line((59, 15, 59, 19), fill=0)
        elif name == "Connected":
            d.line([(40, 15), (46, 21), (58, 9)], fill=0, width=3)
        else:
            d.line((42, 8, 56, 22), fill=0, width=3)
            d.line((56, 8, 42, 22), fill=0, width=3)
    return out


def levelup():
    frames = []
    for n, eyes in enumerate(["flat", "flat", "wide", "wide", "heart", "heart", "happy", "happy", "happy", "happy", "happy"]):
        img = badge((W, H), 64, 1, 0.98, eyes)
        d = ImageDraw.Draw(img)
        for side in (1, -1):
            for lane, x in enumerate((36, 46, 56)):
                y = 60 - (n * 8 + lane * 18) % 72
                x = 64 + side * x
                d.line([(x - 4, y + 4), (x, y), (x + 4, y + 4)], fill=0, width=2)
        frames.append(img)
    return frames


def write_anim(pack, name, frames, rate, weight):
    """Frames into the pack, first in its list."""
    folder = pack / "Anims" / name
    folder.mkdir(exist_ok=True)
    for i, img in enumerate(frames):
        (folder / f"frame_{i}.bm").write_bytes(bits(img))
    (folder / "meta.txt").write_text(
        f"Filetype: Flipper Animation\nVersion: 1\n\nWidth: {W}\nHeight: {H}\nPassive frames: {len(frames)}\n"
        f"Active frames: 0\nFrames order: {' '.join(map(str, range(len(frames))))}\nActive cycles: 0\n"
        f"Frame rate: {rate}\nDuration: 360\nActive cooldown: 0\n\nBubble slots: 0\n", newline="\n")
    manifest = pack / "Anims/manifest.txt"
    text = manifest.read_text(encoding="utf-8")
    if f"Name: {name}\n" not in text:
        head, rest = text.split("Name: ", 1)
        manifest.write_text(f"{head}Name: {name}\nMin butthurt: 0\nMax butthurt: 18\nMin level: 1\nMax level: 30\n"
                            f"Weight: {weight}\n\nName: {rest}", encoding="utf-8", newline="\n")


def capybara(pack):
    """The Momentum pack has its capybara in the menus; this brings it to the desktop.
    Made of the pack's own pictures: it fishes, then shows off."""
    def art(name):
        return Image.open(pack / "Icons" / f"{name}.png").convert("L")

    rod, cool = art("SubGhz/Fishing_123x52"), art("Dolphin/DolphinDone_80x58")
    fishing = []
    for n in range(24):
        img = Image.new("L", (W, H), 255)
        bite = 12 <= n < 18
        img.paste(rod, (2, 4 - (n % 2 if bite else 0)))
        d = ImageDraw.Draw(img)
        # water from the right edge to the bank, the float on it
        for x in range(50, W):
            y = 57 + round(1.6 * np.sin(x / 5 + n * np.pi / 6))
            d.point((x, y), fill=0)
            if (x + 2 * n) % 12 < 5:
                d.point((x, y + 4), fill=0)
        level = 54 + (2 if bite and n % 2 else 0)
        d.ellipse((108, level, 113, level + 4), fill=255, outline=0)
        d.line((110, 42, 110, level), fill=0)
        if bite:
            text_on(img, 112, 2, "!!", 2, 0)
        fishing.append(img)
    proud = []
    for n in range(16):
        img = Image.new("L", (W, H), 255)
        d = ImageDraw.Draw(img)
        for k in range(16):
            # rays that turn behind it
            a = (k + n / 8) * np.pi / 8
            if k % 2 == 0:
                d.polygon([(64, 40), (64 + 130 * np.cos(a), 40 + 130 * np.sin(a)),
                           (64 + 130 * np.cos(a + .16), 40 + 130 * np.sin(a + .16))], fill=0)
        a = np.array(cool)
        ink = a < 128
        # everything the outside cannot reach belongs to the figure
        outside = np.zeros_like(ink)
        outside[0] = ~ink[0]
        outside[:, 0] |= ~ink[:, 0]
        outside[:, -1] |= ~ink[:, -1]
        while True:
            wider = grown(outside) & ~ink
            if (wider == outside).all():
                break
            outside = wider
        mask = np.zeros((H, W), bool)
        figure = np.full((H, W), 255, np.uint8)
        mask[H - a.shape[0]:, 24:24 + a.shape[1]] = ~outside
        figure[H - a.shape[0]:, 24:24 + a.shape[1]] = a
        back = np.array(img)
        back[grown(mask, 2)] = 255
        proud.append(Image.fromarray(np.where(mask, figure, back).astype(np.uint8)))
    write_anim(pack, "CAPYBARA_PROUD", proud, 4, 14)
    write_anim(pack, "CAPYBARA_FISHING", fishing, 4, 14)
    return fishing[::4] + proud[::4]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pack", type=Path)
    ap.add_argument("--preview", type=Path)
    args = ap.parse_args()
    source = Path(__file__).resolve().parent.parent / "components/u8g2/u8g2_fonts.c"
    load_glyphs(u8g2_font(source.read_text(encoding="latin-1"), "u8g2_font_5x8_mr"))

    if args.pack.name == "Momentum":
        sheet = capybara(args.pack)
        if args.preview:
            page = Image.new("L", (5 * 132, (len(sheet) + 4) // 5 * 68), 128)
            for i, img in enumerate(sheet):
                page.paste(img, (i % 5 * 132 + 2, i // 5 * 68 + 2))
            page.resize((page.width * 2, page.height * 2), 0).save(args.preview)
        return

    def write(name, img):
        size = re.search(r"_(\d+)x(\d+)$", name)
        assert img.size == (tuple(map(int, size.groups())) if size else (W, H)), (name, img.size)
        path = args.pack / "Icons" / f"{name}.bmx"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(struct.pack("<ii", *img.size) + bits(img))
        path.with_suffix(".png").unlink(missing_ok=True)

    drawn = icons()
    for name, img in drawn.items():
        write(name, img)
    up = levelup()
    folder = args.pack / "Icons/Animations/Levelup_128x64"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "meta").write_bytes(struct.pack("<iiii", W, H, 4, len(up)))
    for i, img in enumerate(up):
        (folder / f"frame_{i:02d}.bm").write_bytes(bits(img))

    frames, rate = anim()
    # 20 other animations: this one comes up about every third time
    write_anim(args.pack, "WRENCH", frames, rate, 40)

    if args.preview:
        sheet = frames[1:36:4] + up[::5] + list(drawn.values())
        page = Image.new("L", (5 * 132, (len(sheet) + 4) // 5 * 68), 128)
        for i, img in enumerate(sheet):
            page.paste(img, (i % 5 * 132 + 2, i // 5 * 68 + 2))
        page.resize((page.width * 2, page.height * 2), 0).save(args.preview)
    print(f"{args.pack}: {len(frames)} frames, {len(drawn)} icons")


if __name__ == "__main__":
    main()
