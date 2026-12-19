"""Drawing helpers for make_mrrobot_pack.py: shading, text and the character."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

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


# --------------------------------------------------------------- the character

# Outlines in the figure's own units, right half only; x is mirrored.
HOOD = [(0, 0), (5, 2.2), (11, 8), (15.2, 16), (17.3, 25), (17.2, 33), (15.4, 40), (14.5, 46)]
SHOULDER = [(14.5, 43), (21, 45.5), (30, 49), (36.5, 55), (39.5, 64), (41, 90)]
OPENING = [(0, 8.5), (5.5, 11.5), (9.6, 18), (11.2, 26), (10.6, 34), (7.4, 41.5), (0, 47)]
# folds of the cloth, each a separate line
FOLDS = [
    [(0, 0.5), (0, 8)],
    [(7, 6.5), (11.5, 14), (13.9, 23), (14, 32)],
    [(13.2, 36), (12.2, 41), (9, 47), (4, 51)],
    [(24, 50), (26, 56), (26.5, 64)],
    [(31, 55), (32.5, 60), (32.6, 66)],
    [(15, 49), (17, 55), (17, 62)],
]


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


class Figure:
    """Masks of the hooded figure at one size and place, all supersampled."""

    def __init__(self, cx, top, k, w=W, h=H, sway=0.0):
        self.cx, self.top, self.k, self.size, self.sway = cx, top, k, (w * S, h * S), sway
        X, Y = grid(w, h)
        self.y = (Y - top) / k
        self.x = (X - cx) / k - sway * np.clip(1 - self.y / 50, 0, 1)
        self.opening = self.fill(OPENING)
        self.mask = self.fill(HOOD) | self.fill([(0, 43), *SHOULDER, (0, 90)], smooth=SHOULDER)

    def place(self, x, y):
        x += self.sway * min(max(1 - y / 50, 0), 1)
        return ((self.cx + x * self.k) * S, (self.top + y * self.k) * S)

    def fill(self, points, smooth=None):
        half = [points[0], *spline(smooth), points[-1]] if smooth else spline(points)
        outline = [self.place(x, y) for x, y in half] + [self.place(-x, y) for x, y in reversed(half)]
        img = Image.new("L", self.size, 0)
        ImageDraw.Draw(img).polygon(outline, fill=255)
        return np.array(img) > 0

    def lines(self, curves, width):
        img = Image.new("L", self.size, 0)
        d = ImageDraw.Draw(img)
        for curve in curves:
            for side in (1, -1):
                d.line([self.place(side * x, y) for x, y in spline(curve)], fill=255, width=round(width * S), joint="curve")
        return np.array(img) > 0

    def near(self, mask, radius):
        """Soft halo around a mask: 1 inside, falling to 0 over the radius."""
        img = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius * self.k * S))
        return np.array(img) / 255


def night(size, cx, top, k, light=1.0, sway=0.0, side=0.0, mood="plain", face=True):
    """The figure in the dark, lit by a screen; returns (image, mask) at device
    resolution. side moves the light (-1 left .. 1 right); without a face only
    the eyes show."""
    w, h = size
    f = Figure(cx, top, k, w, h, sway)
    lean = np.clip(0.55 + 0.75 * side * f.x / 16, 0, 1.3)
    glow = 0.85 * f.near(f.opening, 3.2) * step(4, 34, f.y) + 0.16 * (f.y > 44)
    glow = np.array(dither(np.where(f.mask & ~f.opening, glow * lean * light, 0)))

    art = np.array(badge(size, cx, top, k, mood, sway, face))
    mask = np.array(Image.fromarray((f.mask * 255).astype(np.uint8)).resize(size, Image.BOX)) > 127
    grown = mask.copy()
    for shift, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
        grown |= np.roll(mask, shift, axis)
    grown[: max(0, int(top) - 1)] = False  # np.roll wraps the bottom rows round
    lines = np.where(mask, art, 0)
    # a dark gap keeps the drawn lines apart from the halftone
    gap = lines > 0
    for shift, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
        gap = gap | (np.roll(lines, shift, axis) > 0)
    img = np.where(gap, lines, np.where(mask, glow, 0))
    img = np.where(grown & ~mask, 255, img)
    return img.astype(np.uint8), grown


def badge(size, cx, top, k, mood="plain", sway=0.0, skin=True):
    """The same figure as a flat black drawing on the lit background."""
    w, h = size
    f = Figure(cx, top, k, w, h, sway)
    x, y = f.x, f.y
    fine = 1 / k  # one device pixel
    out = np.where(f.mask, 0.0, 1.0)
    out = np.where(f.lines(FOLDS[1:], 0.9 * fine) & f.mask, 1.0, out)
    out = np.where(f.opening, 0.0, out)
    if skin:  # the hood's shadow ends just under the eyes
        out = np.where(f.opening & (y > 31 + 0.02 * x * x), 1.0, out)
        out = np.where((np.hypot(x / 1.5, (y - 31) / 4.2) < 1) & (y > 28), 1.0, out)  # nose
        out = np.where((np.abs(y - 35.4) < 0.5 * fine) & (np.abs(x) < 1.4), 0.0, out)
    out = np.where(f.lines([OPENING], 1.1 * fine), 1.0, out)
    out = np.where(f.lines([[(4.5, 49), (5.4, 55), (5.6, 60)]], 1.0 * fine) & f.mask, 1.0, out)
    img = Image.fromarray(np.where(out.reshape(h, S, w, S).mean((1, 3)) > 0.5, 255, 0).astype(np.uint8))

    d = ImageDraw.Draw(img)
    r = max(1, round(1.8 * k))
    cx += sway * k * 0.45
    ey = round(top + 27 * k)
    for side in (-1, 1):
        ex = round(cx + side * 4.4 * k)
        if mood == "happy":
            for dy in (0, 1):
                d.line([(ex - r, ey + dy), (ex, ey - 2 + dy), (ex + r, ey + dy)], fill=255)
        elif mood == "bad":
            d.line((ex - r, ey - r, ex + r, ey + r), fill=255)
            d.line((ex - r, ey + r, ex + r, ey - r), fill=255)
        elif mood == "flat":
            d.rectangle((ex - r, ey, ex + r, ey), fill=255)
        else:
            d.rectangle((ex - r, ey - 1, ex + r, ey), fill=255)
    if not skin:
        return img
    my, m = round(top + 38.5 * k), max(2, round(3 * k))
    bend = {"happy": -1, "bad": 1}.get(mood, 0)
    d.line([(cx - m, my + bend), (cx - m + 1, my), (cx + m - 1, my), (cx + m, my + bend)], fill=0)
    return img
