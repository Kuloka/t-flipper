// A picture or an animation becomes frames of the device: one bit per pixel.
import { H, W } from "../flipper/lcd";
import type { ZipFile } from "./zip";

/** More would fill the memory of the device. */
const MAX_FRAMES = 60;
const MAX_RATE = 12;
/** A long animation gets slower down to this, then it is cut. */
const MIN_RATE = 6;
/** In the page: enough for MAX_FRAMES at any speed. */
const MAX_SOURCE = 240;
const MIN_MS = 50;
export const BOOT_W = 320;
export const BOOT_H = 170;

export interface Look {
  light: number; // -100..100
  contrast: number; // -100..100
  dots: boolean; // shades as a pattern
  invert: boolean;
  fill: boolean; // cut the edges off instead of leaving them empty
  speed: number; // 1 = as in the file
}
export const DEFAULT_LOOK: Look = { light: 0, contrast: 0, dots: true, invert: false, fill: true, speed: 1 };

export interface Clip {
  id: number;
  name: string;
  source: { image: ImageBitmap; ms: number }[];
  look: Look;
}
export interface Animation {
  /** One byte per pixel, 1 = dark */
  frames: Uint8Array[];
  order: number[];
  rate: number;
  /** Only the beginning fits. */
  cut: boolean;
}

let lastId = 0;

export async function readClip(file: File): Promise<Clip> {
  const source: Clip["source"] = [];
  // Wide enough for the boot screen, small enough for a hundred frames.
  const shrink = async (image: ImageBitmapSource, width: number, height: number) => {
    const scale = Math.min(1, Math.max(400 / width, 220 / height));
    return createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: "high",
    });
  };
  try {
    if (typeof ImageDecoder !== "undefined" && (await ImageDecoder.isTypeSupported(file.type))) {
      const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
      await decoder.tracks.ready;
      await decoder.completed;
      const count = decoder.tracks.selectedTrack?.frameCount ?? 1;
      for (let i = 0; i < count && source.length < MAX_SOURCE; i++) {
        const { image } = await decoder.decode({ frameIndex: i });
        const ms = (image.duration ?? 100000) / 1000;
        const last = source[source.length - 1];
        if (last && last.ms < MIN_MS) last.ms += ms;
        else source.push({ image: await shrink(image, image.displayWidth, image.displayHeight), ms });
        image.close();
      }
      decoder.close();
    } else {
      const image = await createImageBitmap(file);
      source.push({ image: await shrink(image, image.width, image.height), ms: 100 });
    }
  } catch {
    throw new Error(`${file.name} is not a picture this browser can read. GIF, WebP, PNG and JPEG work.`);
  }
  const name = file.name.replace(/\.[^.]*$/, "").slice(0, 24) || "Picture";
  return { id: ++lastId, name, source, look: DEFAULT_LOOK };
}

// An ordered pattern stays in place from frame to frame, error diffusion would boil.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const canvas = document.createElement("canvas");

/** @returns one byte per pixel, 1 = dark */
export function toPixels(image: ImageBitmap, look: Look, w = W, h = H): Uint8Array {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  const scale = (look.fill ? Math.max : Math.min)(w / image.width, h / image.height);
  const [dw, dh] = [image.width * scale, image.height * scale];
  ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
  const { data } = ctx.getImageData(0, 0, w, h);
  const out = new Uint8Array(w * h);
  const gain = look.contrast < 0 ? 1 + look.contrast / 125 : 1 + look.contrast / 20;
  for (let i = 0; i < out.length; i++) {
    const alpha = data[i * 4 + 3];
    if (alpha < 128) continue; // nothing there: the bare screen, also when inverted
    let v = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 255;
    if (look.invert) v = 1 - v;
    v = (v - 0.5) * gain + 0.5 + look.light / 150;
    const limit = look.dots ? (BAYER[(Math.floor(i / w) % 4) * 4 + ((i % w) % 4)] + 0.5) / 16 : 0.5;
    out[i] = v < limit ? 1 : 0;
  }
  return out;
}

export function render(clip: Clip): Animation {
  const { speed } = clip.look;
  let total = clip.source.reduce((sum, f) => sum + f.ms, 0) / speed;
  const still = clip.source.length === 1;
  let rate = still ? 1 : Math.min(MAX_RATE, Math.max(1, Math.round((clip.source.length * 1000) / total)));
  while (rate > MIN_RATE && (total / 1000) * rate > MAX_FRAMES) rate--;
  const cut = (total / 1000) * rate > MAX_FRAMES;
  if (cut) total = (MAX_FRAMES / rate) * 1000;
  const count = still ? 1 : Math.min(MAX_FRAMES, Math.max(1, Math.round((total / 1000) * rate)));

  const frames: Uint8Array[] = [];
  const order: number[] = [];
  const known = new Map<string, number>();
  const drawn = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    let ms = ((i + 0.5) / count) * total * speed;
    let at = 0;
    while (at < clip.source.length - 1 && ms >= clip.source[at].ms) ms -= clip.source[at++].ms;
    let index = drawn.get(at);
    if (index === undefined) {
      const px = toPixels(clip.source[at].image, clip.look);
      const key = px.join("");
      index = known.get(key) ?? frames.push(px) - 1;
      known.set(key, index);
      drawn.set(at, index);
    }
    order.push(index);
  }
  return { frames, order, rate, cut };
}

/** Rows of whole bytes, the lowest bit on the left. */
function pack(px: Uint8Array, value: number) {
  const out = new Uint8Array(px.length / 8);
  for (let i = 0; i < px.length; i++) if (px[i] === value) out[i >> 3] |= 1 << (i & 7);
  return out;
}

/** A name that works as a folder on every card. */
export const safeName = (name: string) => name.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24);

/** The files of an asset pack, below asset_packs/. */
export function makePack(name: string, animations: { name: string; animation: Animation }[]): ZipFile[] {
  const encoder = new TextEncoder();
  const files: ZipFile[] = [];
  const used = new Set<string>();
  let manifest = "Filetype: Flipper Animation Manifest\nVersion: 1\n";
  for (const { name: title, animation } of animations) {
    const base = safeName(title) || "Animation";
    let folder = base;
    for (let n = 2; used.has(folder.toLowerCase()); n++) folder = `${base}_${n}`;
    used.add(folder.toLowerCase());
    manifest += `\nName: ${folder}\nMin butthurt: 0\nMax butthurt: 18\nMin level: 1\nMax level: 30\nWeight: 5\n`;
    const dir = `${name}/Anims/${folder}`;
    const meta = [
      "Filetype: Flipper Animation",
      "Version: 1",
      "",
      `Width: ${W}`,
      `Height: ${H}`,
      `Passive frames: ${animation.order.length}`,
      "Active frames: 0",
      `Frames order: ${animation.order.join(" ")}`,
      "Active cycles: 0",
      `Frame rate: ${animation.rate}`,
      "Duration: 360",
      "Active cooldown: 0",
      "",
      "Bubble slots: 0",
      "",
    ];
    files.push({ path: `${dir}/meta.txt`, data: encoder.encode(meta.join("\n")) });
    animation.frames.forEach((px, i) => {
      const data = new Uint8Array(1 + (W * H) / 8); // a zero in front: not compressed
      data.set(pack(px, 1), 1);
      files.push({ path: `${dir}/frame_${i}.bm`, data });
    });
  }
  // Last, so that a transfer that breaks off leaves no theme with missing pictures.
  files.push({ path: `${name}/Anims/manifest.txt`, data: encoder.encode(manifest) });
  return files;
}

/** boot_screen.bin, see lib/momentum/boot_screen.h: lit pixels are ones. */
export function makeBootScreen(px: Uint8Array): Uint8Array {
  const bits = pack(px, 0);
  const out = new Uint8Array(4 + bits.length);
  out.set(new TextEncoder().encode("TFBS"));
  out.set(bits, 4);
  return out;
}
