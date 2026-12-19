// A 128x64 one-bit screen with the fonts and icons of the firmware
// (tools/make_site_ui.py), drawn the way the firmware's canvas draws.
import ui from "./ui.json";

export const W = 128;
export const H = 64;

type Glyph = [w: number, h: number, x: number, y: number, advance: number, rows: number[]];
export type Font = "primary" | "secondary";
export type IconName = keyof typeof ui.icons;

const FONTS = ui.fonts as unknown as Record<Font, Record<string, Glyph>>;
const icons = Object.fromEntries(
  Object.entries(ui.icons).map(([name, icon]) => [
    name,
    { ...icon, frames: icon.frames.map((f) => Uint8Array.from(atob(f), (c) => c.charCodeAt(0))) },
  ]),
) as Record<IconName, { w: number; h: number; rate: number; frames: Uint8Array[] }>;

export class Lcd {
  readonly px = new Uint8Array(W * H);
  /** Drawing colour: 1 dark, 0 background. */
  ink = 1;

  clear() {
    this.px.fill(0);
    this.ink = 1;
  }
  dot(x: number, y: number) {
    if (x >= 0 && y >= 0 && x < W && y < H) this.px[(y | 0) * W + (x | 0)] = this.ink;
  }
  box(x: number, y: number, w: number, h: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.dot(x + i, y + j);
  }
  /** Filled, without the corner pixels. */
  slab(x: number, y: number, w: number, h: number) {
    this.box(x + 1, y, w - 2, h);
    this.box(x, y + 1, 1, h - 2);
    this.box(x + w - 1, y + 1, 1, h - 2);
  }
  frame(x: number, y: number, w: number, h: number) {
    this.box(x + 1, y, w - 2, 1);
    this.box(x + 1, y + h - 1, w - 2, 1);
    this.box(x, y + 1, 1, h - 2);
    this.box(x + w - 1, y + 1, 1, h - 2);
  }
  width(text: string, font: Font = "secondary") {
    return [...text].reduce((sum, c) => sum + (FONTS[font][c]?.[4] ?? 0), 0);
  }
  /** `y` is the baseline. */
  text(x: number, y: number, text: string, font: Font = "secondary", scale = 1) {
    for (const c of text) {
      const glyph = FONTS[font][c];
      if (!glyph) continue;
      const [, h, gx, gy, advance, rows] = glyph;
      rows.forEach((row, r) => {
        for (let i = 0; row >> i; i++) {
          if ((row >> i) & 1) this.box(x + (gx + i) * scale, y + (r - gy - h) * scale, scale, scale);
        }
      });
      x += advance * scale;
    }
    return x;
  }
  center(y: number, text: string, font: Font = "secondary", scale = 1) {
    this.text(Math.round((W - this.width(text, font) * scale) / 2), y, text, font, scale);
  }
  icon(x: number, y: number, name: IconName, time = 0) {
    const { w, h, rate, frames } = icons[name];
    const data = frames[rate ? Math.floor((time / 1000) * rate) % frames.length : 0];
    const stride = (w + 7) >> 3;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) if ((data[j * stride + (i >> 3)] >> (i & 7)) & 1) this.dot(x + i, y + j);
    }
  }
  scrollbar(position: number, total: number) {
    for (let y = 0; y < H; y += 2) this.dot(W - 2, y);
    const size = Math.max(3, Math.floor(H / total));
    this.box(W - 3, Math.round((position / Math.max(1, total - 1)) * (H - size)), 3, size);
  }
}

/** BOARD_LCD_SIDE_MARGIN of the firmware. */
const MARGIN = 4;

/** The same fit as furi_hal_display_init_geometry() in the firmware. */
export function fit(width: number, height: number, margin = MARGIN) {
  const usable = width - 2 * margin;
  const byWidth = usable * H <= height * W;
  const w = byWidth ? usable : Math.floor((height * W) / H);
  const h = byWidth ? Math.floor((usable * H) / W) : height;
  return { w, h, x: (width - w) >> 1, y: (height - h) >> 1 };
}

/** Which part of each panel pixel belongs to which picture pixel, see
 *  furi_hal_display_scale.h: every line gets the same amount of ink. */
function shares(panel: number, picture: number) {
  return Array.from({ length: panel }, (_, i) => {
    const first = Math.floor((i * picture) / panel);
    return [first, Math.min(1, ((first + 1) * panel) / picture - i)] as const;
  });
}

/** Puts a picture on a panel of any size: dark pixels on `color`. */
export function present(ctx: CanvasRenderingContext2D, px: Uint8Array, color: string, margin = MARGIN) {
  const { width, height } = ctx.canvas;
  const to = fit(width, height, margin);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  const image = ctx.getImageData(to.x, to.y, to.w, to.h);
  const columns = shares(to.w, W);
  const ink = new Float32Array(W + 1);
  shares(to.h, H).forEach(([row, part], y) => {
    const next = Math.min(H - 1, row + 1);
    for (let x = 0; x < W; x++) ink[x] = px[row * W + x] * part + px[next * W + x] * (1 - part);
    ink[W] = ink[W - 1];
    for (let x = 0; x < to.w; x++) {
      const [first, share] = columns[x];
      const paper = 1 - ink[first] * share - ink[first + 1] * (1 - share);
      const at = (y * to.w + x) * 4;
      for (let c = 0; c < 3; c++) image.data[at + c] *= paper;
    }
  });
  ctx.putImageData(image, to.x, to.y);
}
