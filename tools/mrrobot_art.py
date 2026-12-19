"""Drawing helpers for make_mrrobot_pack.py: shading, text and the characters."""
import numpy as np
from PIL import Image, ImageDraw

W, H = 128, 64  # device screen
S = 4  # supersampling

BAYER = np.array([[0, 2], [3, 1]])
for _ in range(2):
    BAYER = np.block([[4 * BAYER, 4 * BAYER + 2], [4 * BAYER + 3, 4 * BAYER + 1]])
BAYER = (BAYER + 0.5) / 64


def grid(w=W, h=H):
    """Pixel coordinates of every supersample."""
    y, x = np.mgrid[0 : h * S, 0 : w * S]
    return (x + 0.5) / S, (y + 0.5) / S


def dither(light):
    """Supersampled light (0 dark .. 1 lit) to a black and white image."""
    h, w = light.shape[0] // S, light.shape[1] // S
    small = np.clip(light, 0, 1).reshape(h, S, w, S).mean((1, 3))
    threshold = np.tile(BAYER, (h // 8 + 1, w // 8 + 1))[:h, :w]
    return Image.fromarray(np.where(small > threshold, 255, 0).astype(np.uint8))


def step(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------------ text

GLYPHS = {}


def load_glyphs(data):
    """Decode the ASCII glyphs of a u8g2 font array."""
    zero_bits, one_bits, w_bits, h_bits, x_bits, y_bits, d_bits = data[2:9]
    pos = 23
    while data[pos + 1]:
        code, size = data[pos], data[pos + 1]
        stream = "".join(f"{b:08b}"[::-1] for b in data[pos + 2 : pos + size])
        at = 0

        def take(n, signed=False):
            nonlocal at
            value = int(stream[at : at + n][::-1] or "0", 2)
            at += n
            return value - (1 << (n - 1)) if signed else value

        w, h = take(w_bits), take(h_bits)
        ox, oy, advance = take(x_bits, True), take(y_bits, True), take(d_bits, True)
        cells = []
        while len(cells) < w * h:
            run = [0] * take(zero_bits) + [1] * take(one_bits)
            cells += run
            while take(1):
                cells += run
        GLYPHS[chr(code)] = (w, h, ox, oy, advance, cells[: w * h])
        pos += size


def text(img, x, y, string, fill=255, scale=1):
    """Draw with the baseline at y; returns the x after the last glyph."""
    px = img.load()
    for ch in string:
        w, h, ox, oy, advance, cells = GLYPHS[ch]
        for n, on in enumerate(cells):
            if not on:
                continue
            gx, gy = x + (ox + n % w) * scale, y + (n // w - h - oy) * scale
            for dy in range(scale):
                for dx in range(scale):
                    if 0 <= gx + dx < img.width and 0 <= gy + dy < img.height:
                        px[gx + dx, gy + dy] = fill
        x += advance * scale
    return x


def text_width(string, scale=1):
    return sum(GLYPHS[c][4] for c in string) * scale


def glitch(img, rng, strength):
    """Shift random bands of rows sideways, like a bad video signal."""
    a = np.array(img)
    for _ in range(strength):
        y, n = rng.randrange(a.shape[0] - 2), rng.randint(1, 6)
        a[y : y + n] = np.roll(a[y : y + n], rng.choice([-9, -6, -4, 4, 6, 9]), axis=1)
    return Image.fromarray(a)


# -------------------------------------------------------------- the characters


def spline(points, n=10):
    """Smooth curve through the points (Catmull-Rom)."""
    pts = [points[0], *points, points[-1]]
    out = []
    for a, b, c, d in zip(pts, pts[1:], pts[2:], pts[3:]):
        for i in range(n):
            t = i / n
            out.append(
                tuple(
                    0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t
                           + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t**3)
                    for j in (0, 1)
                )
            )
    return out + [points[-1]]


class Pen:
    """Supersampled drawing in the units of a character; x 0 is its middle."""

    Q = 8

    def __init__(self, size, cx, top, k, tilt=0.0):
        self.size, self.cx, self.top, self.k, self.tilt = size, cx, top, k, tilt
        self.img = Image.new("L", (size[0] * self.Q, size[1] * self.Q), 0)
        self.cover = Image.new("L", self.img.size, 0)
        self.grey = Image.new("L", self.img.size, 0)  # where the picture is halftone
        self.d, self.c, self.g = (ImageDraw.Draw(i) for i in (self.img, self.cover, self.grey))

    def at(self, x, y):
        # tilt leans the head about the neck
        r = 40 - y
        return ((self.cx + (x + self.tilt * r) * self.k) * self.Q, (self.top + (y + self.tilt * x * 0.8) * self.k) * self.Q)

    def shape(self, points, fill, mirror=False, smooth=True):
        half = spline(points) if smooth else points
        outline = [self.at(x, y) for x, y in half]
        if mirror:
            outline += [self.at(-x, y) for x, y in reversed(half)]
        self.d.polygon(outline, fill=fill)
        self.c.polygon(outline, fill=255)
        self.g.polygon(outline, fill=0 if fill in (0, 255) else 255)

    def oval(self, x, y, rx, ry, fill):
        self.shape([(x + rx * np.cos(a), y + ry * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 40)], fill, smooth=False)

    def line(self, points, fill, width, both=False, smooth=True):
        """`width` is in device pixels, so thin lines survive at any size."""
        for side in (1, -1) if both else (1,):
            curve = spline(points) if smooth else points
            pts = [self.at(side * x, y) for x, y in curve]
            thick = max(1, round(width * self.Q))
            self.d.line(pts, fill=fill, width=thick, joint="curve")
            self.g.line(pts, fill=0 if fill in (0, 255) else 255, width=thick, joint="curve")

    def result(self, flat=False):
        """(picture, mask) at device resolution."""
        small = np.array(self.img.resize(self.size, Image.BOX)) / 255
        mask = np.array(self.cover.resize(self.size, Image.BOX)) > 127
        if flat:
            art = np.where(small > 0.5, 255, 0)
        else:
            h, w = small.shape
            soft = np.array(self.grey.resize(self.size, Image.BOX)) > 127
            art = np.where(small > np.where(soft, np.tile(BAYER, (h // 8 + 1, w // 8 + 1))[:h, :w], 0.5), 255, 0)
        return art.astype(np.uint8), mask


def grown(mask, n=1):
    for _ in range(n):
        wide = mask.copy()
        wide[1:] |= mask[:-1]
        wide[:-1] |= mask[1:]
        wide[:, 1:] |= mask[:, :-1]
        wide[:, :-1] |= mask[:, 1:]
        mask = wide
    return mask


def put(img, figure, mask, rim=True):
    """Lay a figure over a dark picture, with a lit edge that sets it apart."""
    a = np.array(img)
    if rim:
        a[grown(mask, 2)] = 0
        a[grown(mask)] = 255
    return Image.fromarray(np.where(mask, figure, a).astype(np.uint8)).copy()


def elliot(size, cx, top, k, mood="plain", look=0.0, blink=False, tilt=0.0, light=1.0, flat=False):
    """The boy in the black hoodie: pale narrow face, wide tired eyes. About 64 units high."""
    p = Pen(size, cx, top, k, tilt)
    big = k > 1.3
    skin = int(255 * min(light, 1))
    shade = 0 if flat else int(95 * light)
    cloth = 0 if flat else int(34 * light)
    p.shape([(0, 44), (14, 44), (22, 47), (33, 52), (39, 60), (42, 92), (0, 92)], cloth, mirror=True, smooth=False)
    p.shape([(0, 0), (6, 1.4), (12.5, 6.5), (16.6, 15), (18, 26), (17.4, 37), (15, 46), (9, 52), (0, 54)], cloth, mirror=True)
    # seams of the hood and the two cords
    seam = 255 if flat else int(150 * light)
    p.line([(0, 3), (7, 5), (12.6, 12), (14.8, 22), (14.8, 34), (12, 44), (6, 51), (0, 54)], seam, 1.0, both=True)
    p.line([(4.4, 53), (5, 60), (5, 68)], 255, 1.0, both=True)
    if big or flat:
        p.line([(15, 48), (18, 54), (18.6, 66)], seam, 0.9, both=True)
        p.line([(27, 52), (29, 58), (29, 66)], seam, 0.9, both=True)
    # neck, face, hollow cheeks
    p.shape([(0, 38), (5.6, 38), (6, 50), (0, 52)], shade, mirror=True, smooth=False)
    p.shape([(0, 9), (6.6, 10), (10.4, 15), (11.2, 24), (10.4, 32), (7.6, 39), (3.8, 44), (0, 45)], skin, mirror=True)
    if big:
        for side in (1, -1):
            p.shape([(side * x, y) for x, y in [(11, 27), (8.6, 31), (6.4, 37), (5.6, 41.6), (9, 37.4)]], int(150 * light))
            p.shape([(side * x, y) for x, y in [(11, 13), (9.2, 20), (9.8, 27), (11.4, 27), (11.6, 18)]], int(120 * light))
    # short dark hair under the hood
    p.shape([(-11, 20), (-9.6, 15.6), (-6, 16.8), (-2, 14.6), (2, 16.4), (6, 14.4), (9.4, 16), (11, 20), (11.4, 9), (0, 6), (-11.4, 9)], 0, smooth=False)
    for side in (1, -1):
        e = side * 5.0
        lift = {"bad": 1.4, "happy": -0.8}.get(mood, 0)
        p.line([(e - side * 3.2, 20.6 - lift * 0.8), (e, 19.4), (e + side * 3.4, 20.6 + lift)], 0, 1.5 if big else 1.1)
        if blink or mood == "happy":
            dip = -1.4 if mood == "happy" else 0.8
            p.line([(e - 3, 25), (e, 25 + dip), (e + 3, 25)], 0, 1.3 if big else 1.0)
        elif mood == "bad" and not big:
            p.line([(e - 2, 23), (e + 2, 27)], 0, 1.0)
            p.line([(e - 2, 27), (e + 2, 23)], 0, 1.0)
        elif big:
            p.shape([(e - 3.7, 25), (e - 1.6, 22.8), (e + 1.6, 22.8), (e + 3.7, 25), (e + 1.4, 27.2), (e - 1.4, 27.2), (e - 3.7, 25)], 255)
            p.line([(e - 3.9, 25), (e - 1.6, 22.7), (e + 1.6, 22.7), (e + 3.9, 25)], 0, 1.4)
            p.line([(e - 3, 26.4), (e, 27.6), (e + 3, 26.4)], 0, 0.8)
            p.oval(e + look * 1.5, 25, 1.75, 2.0, 0)
            p.oval(e + look * 1.5 + 0.6, 24.2, 0.45, 0.45, 255)
        else:
            p.oval(e + look, 24.8, 1.7 if k > 0.7 else 2.0, 1.8 if k > 0.7 else 2.0, 0)
        if big:  # he has not slept for days
            p.line([(e - 2.4, 29.4), (e + 0.4, 30.4), (e + 2.8, 29.4)], 0, 1.1)
    if big:
        p.line([(1.4, 27), (1.9, 30), (2.6, 32.4), (0.4, 33.6), (-1.8, 33.0)], 0, 1.1)
    else:
        p.line([(1, 29), (1.6, 32), (-0.6, 32.2)], 0, 0.9)
    bend = {"happy": -1.4, "bad": 1.2}.get(mood, 0)
    p.line([(-3.4, 37.6 + bend), (0, 37.6), (3.4, 37.6 + bend)], 0, 1.6 if big else 1.0)
    if big:
        p.line([(-1.4, 40.2), (1.4, 40.2)], 0, 1.0)
    return p.result(flat)


def mask_man(size, cx, top, k, tilt=0.0, blink=False, flat=False, jaw=0.0):
    """The masked showman: top hat, curled moustache, a grin that is too wide. About 72 units high."""
    p = Pen(size, cx, top, k, tilt)
    edge = 255
    # coat, wing collar, bow tie
    p.shape([(0, 58), (12, 60), (27, 64), (36, 72), (38, 100), (0, 100)], 0, mirror=True, smooth=False)
    p.shape([(0, 70), (3, 59), (11, 58), (12, 64), (3, 78), (0, 78)], 255, mirror=True, smooth=False)
    p.shape([(0, 65.5), (8, 62), (8, 71), (0, 67.5)], 0, mirror=True, smooth=False)
    p.line([(12, 62), (16, 74), (4, 90)], edge, 0.9, both=True, smooth=False)
    # face
    p.shape([(0, 18), (12, 19), (18, 26), (19.4, 36), (18, 47), (12.6, 56.4), (5, 60.6), (0, 61.4)], 255, mirror=True)
    p.line([(18, 26), (19.4, 36), (18, 47), (12.6, 56.4), (5, 60.6), (0, 61.4)], 0, 1.0, both=True)
    # hat
    p.shape([(0, -1), (13.6, -1), (12.6, 8), (13, 19), (0, 19)], 0, mirror=True, smooth=False)
    p.shape([(0, 12), (12.7, 12), (13, 16.6), (0, 16.6)], 255, mirror=True, smooth=False)
    p.shape([(0, 18), (13, 17.6), (21, 15.6), (25, 16.4), (21, 20.6), (12, 22.8), (0, 23.4)], 0, mirror=True)
    for side in (1, -1):
        # raised brows, laughing eye holes, round cheeks
        p.line([(side * x, y) for x, y in [(3.6, 29), (7, 25.6), (11.6, 25.8), (14.4, 29.4)]], 0, 1.9 if k > 1 else 1.2)
        if blink:
            p.line([(side * x, y) for x, y in [(4, 34), (8.4, 32.6), (13, 34)]], 0, 1.2)
        else:
            p.shape([(side * x, y) for x, y in [(3.8, 34.6), (6, 31.6), (9, 30.8), (12, 32), (13.6, 35), (9, 33.9), (3.8, 34.6)]], 0)
        if k > 0.9:
            p.line([(side * x, y) for x, y in [(11, 37.4), (14.4, 37.6), (16.4, 40.4)]], 0, 0.9)
    p.line([(-2, 34), (-3.2, 39), (-1.6, 41), (1.6, 41), (3.2, 39), (2, 34)], 0, 1.0)
    # moustache
    for side in (1, -1):
        p.shape([(side * x, y) for x, y in [
            (0, 42.2), (4, 41.6), (8.6, 43.8), (13, 43.2), (15.6, 39.6), (14.6, 37.4), (17.4, 38), (17, 43),
            (13, 46.8), (7.6, 47), (3, 45), (0, 44.6)]], 0)
    # grin
    drop = 5.6 + jaw
    p.shape([(0, 47.6), (6, 48.4), (11.6, 46.8), (10, 50.6), (5.4, 47.6 + drop), (0, 48.6 + drop)], 0, mirror=True)
    p.shape([(0, 48.8), (6, 49.4), (9.4, 48.6), (8, 50.6), (5, 46.2 + drop), (0, 47 + drop)], 255, mirror=True)
    if k > 0.9:
        for x in (0, 3.4, 6.6):
            p.line([(x, 49), (x, 47 + drop)], 0, 0.7, both=x > 0, smooth=False)
        p.line([(-2.6, 57.4), (0, 58), (2.6, 57.4)], 0, 0.8)
    return p.result(flat)


def robot(size, cx, top, k, light=1.0):
    """The man himself: cap, glasses, stubble, the jacket with the patch."""
    p = Pen(size, cx, top, k)
    p.shape([(0, 45), (11, 46), (25, 50), (33, 56), (36, 92), (0, 92)], int(70 * light), mirror=True, smooth=False)
    p.line([(0, 52), (0, 80)], 255, 0.9)
    p.line([(4, 46), (10, 52), (5, 58)], 255, 0.9, both=True, smooth=False)
    p.shape([(0, 14), (10.6, 15), (11.6, 26), (10.4, 36), (6.4, 43.4), (0, 45.4)], int(255 * light), mirror=True)
    p.shape([(0, 36), (4, 34.8), (10.6, 32), (9.6, 38), (6, 43.6), (0, 45.6)], int(110 * light), mirror=True)
    p.shape([(0, 2), (9, 4), (12.6, 10), (13, 17), (0, 17)], 0, mirror=True)
    p.line([(0, 2), (9, 4), (12.6, 10), (13, 17)], 255, 1.0, both=True)
    p.shape([(-14, 16), (0, 14.6), (14, 16), (12.6, 20.6), (0, 19.2), (-12.6, 20.6)], 0)
    p.line([(-12.6, 20.6), (-14, 16), (0, 14.4), (14, 16), (12.6, 20.6)], 255, 1.0)
    for side in (1, -1):
        p.shape([(side * x, y) for x, y in [(1.6, 22), (9.4, 22), (9, 28), (2.4, 28)]], 0, smooth=False)
        p.oval(side * 5.4, 25, 1, 1, 255)
    p.line([(-11, 23), (11, 23)], 0, 1.0)
    p.line([(-3.2, 38.4), (3.2, 38.4)], 0, 1.0)
    return p.result()


def badge(size, cx, top, k, mood="plain"):
    """Elliot as a flat black drawing on the lit background, for the icons."""
    art, mask = elliot(size, cx, top, k, mood, flat=True)
    return Image.fromarray(np.where(mask, art, 255).astype(np.uint8))


def mask_badge(size, cx, top, k):
    art, mask = mask_man(size, cx, top, k, flat=True)
    return Image.fromarray(np.where(mask, art, np.where(grown(mask), 0, 255)).astype(np.uint8)).copy()
