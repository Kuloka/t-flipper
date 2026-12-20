// The boot animation of the firmware, ported from main/boot_splash_render.c so
// the device on the page shows what the real one will. Keep the two in step.
import { DOLPHIN_FRAMES, DOLPHIN_SIZE, FUR_FRAMES, HAT_FRAMES } from "./dolphin";
import { HAT_FUR, HAT_RED } from "./hat";

export const SCREEN_W = 320;
export const SCREEN_H = 170;
export const SPLASH_MS = 1800;

// 5x7 glyphs as columns, bit 0 = top.
const GLYPHS: Record<string, number[]> = {
  A: [0x7e, 0x09, 0x09, 0x09, 0x7e],
  D: [0x7f, 0x41, 0x41, 0x41, 0x3e],
  E: [0x7f, 0x49, 0x49, 0x49, 0x41],
  F: [0x7f, 0x09, 0x09, 0x09, 0x01],
  G: [0x3e, 0x41, 0x49, 0x49, 0x3a],
  I: [0x41, 0x41, 0x7f, 0x41, 0x41],
  L: [0x7f, 0x40, 0x40, 0x40, 0x40],
  M: [0x7f, 0x02, 0x0c, 0x02, 0x7f],
  N: [0x7f, 0x04, 0x08, 0x10, 0x7f],
  O: [0x3e, 0x41, 0x41, 0x41, 0x3e],
  P: [0x7f, 0x09, 0x09, 0x09, 0x06],
  R: [0x7f, 0x09, 0x19, 0x29, 0x46],
  C: [0x3e, 0x41, 0x41, 0x41, 0x22],
  H: [0x7f, 0x08, 0x08, 0x08, 0x7f],
  S: [0x46, 0x49, 0x49, 0x49, 0x31],
  Y: [0x07, 0x08, 0x70, 0x08, 0x07],
  T: [0x01, 0x01, 0x7f, 0x01, 0x01],
  U: [0x3f, 0x40, 0x40, 0x40, 0x3f],
  W: [0x3f, 0x40, 0x38, 0x40, 0x3f],
  "0": [0x3e, 0x51, 0x49, 0x45, 0x3e],
  "1": [0x00, 0x42, 0x7f, 0x40, 0x00],
  "2": [0x42, 0x61, 0x51, 0x49, 0x46],
  "3": [0x21, 0x41, 0x45, 0x4b, 0x31],
  "4": [0x18, 0x14, 0x12, 0x7f, 0x10],
  "5": [0x27, 0x45, 0x45, 0x45, 0x39],
  "6": [0x3c, 0x4a, 0x49, 0x49, 0x30],
  "7": [0x01, 0x71, 0x09, 0x05, 0x03],
  "8": [0x36, 0x49, 0x49, 0x49, 0x36],
  "9": [0x06, 0x49, 0x49, 0x29, 0x1e],
  "-": [0x08, 0x08, 0x08, 0x08, 0x08],
  ".": [0x00, 0x60, 0x60, 0x00, 0x00],
  "%": [0x23, 0x13, 0x08, 0x64, 0x62],
};

/** Lit cells of a text in the dot font, 6 columns per character. */
export function dots(text: string): { x: number; y: number }[] {
  const cells: { x: number; y: number }[] = [];
  [...text.toUpperCase()].forEach((ch, i) =>
    (GLYPHS[ch] ?? []).forEach((bits, c) => {
      for (let r = 0; r < 7; r++) if ((bits >> r) & 1) cells.push({ x: i * 6 + c, y: r });
    }),
  );
  return cells;
}

const LOGO = dots("T-FLIPPER");
const CELL = 5;
const LOGO_X = Math.floor((SCREEN_W - 53 * CELL + 1) / 2);
const LOGO_Y = 30;
const CARRIER_Y = LOGO_Y + 17;
const SEA_Y = 140;
const FAIL = "#f0554a";

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const progress = (t: number, from: number, to: number) => clamp((t - from) / (to - from));

/** Amber at a brightness of 0..1; hot pushes it towards white. */
const amber = (level = 1, hot = 0) =>
  `rgb(${Math.round(255 * level)},${Math.round((130 + 105 * hot) * level)},${Math.round(200 * hot * level)})`;

type Ctx = CanvasRenderingContext2D;

function rect(ctx: Ctx, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function text(ctx: Ctx, x: number, y: number, str: string, px: number, color: string, dot = px) {
  ctx.fillStyle = color;
  for (const c of dots(str)) ctx.fillRect(x + c.x * px, y + c.y * px, dot, dot);
}

function trace(ctx: Ctx, from: number, to: number, wave: (x: number) => number, color: string) {
  ctx.fillStyle = color;
  let prev: number | null = null;
  for (let x = Math.max(0, Math.floor(from)); x < Math.min(SCREEN_W, to); x++) {
    const y = Math.round(wave(x));
    const p: number = prev ?? y;
    ctx.fillRect(x, Math.min(p, y), 1, Math.abs(p - y) + 2);
    prev = y;
  }
}

function carrier(ms: number) {
  const gain = 40 * clamp((ms - 60) / 220);
  return (x: number) => CARRIER_Y + Math.sin(x * 0.021 - ms * 0.0075) ** 4 * gain * Math.sin(x * 0.36 - ms * 0.03);
}

/** Flakes of two sizes behind the picture, above the sea. */
function snow(ctx: Ctx, time: number) {
  const lit = progress(time, 200, 900);
  for (let i = 0; i < 70; i++) {
    const near = i % 3 === 0;
    const y = (((i * 7919) % SEA_Y) + (time * (near ? 40 : 24)) / 1000) % SEA_Y;
    const x = ((i * 5077) % SCREEN_W) + 5 * Math.sin(time * 0.002 + i);
    const level = Math.round((near ? 200 : 125) * lit);
    rect(ctx, Math.floor(x), Math.floor(y), near ? 2 : 1, near ? 2 : 1, `rgb(${level},${level},${level})`);
  }
}

/** `time` keeps running after SPLASH_MS: the sea moves, the rest stands still. */
export function drawSplash(ctx: Ctx, time: number, version: string, christmas = false) {
  const tagline = christmas ? "MERRY CHRISTMAS" : "MOMENTUM PORT";
  const tagX = Math.floor((SCREEN_W - (tagline.length * 12 - 2)) / 2);
  const t = Math.min(time, SPLASH_MS);
  rect(ctx, 0, 0, SCREEN_W, SCREEN_H, "#000");

  if (christmas) snow(ctx, time);

  const decode = progress(t, 380, 950);
  const front = Math.floor(decode * (SCREEN_W + 60)) - 10;

  // The bootloader leaves the letters on the panel, unlit.
  for (const { x: c, y: r } of LOGO) {
    const x = LOGO_X + c * CELL;
    if (x > front) rect(ctx, x, LOGO_Y + r * CELL, 4, 4, amber(0.28));
  }

  // A radio carrier, decoded from left to right, lights them.
  if (decode < 1) {
    const half = clamp(t / 160) * (SCREEN_W / 2);
    const from = Math.max(front + 1, SCREEN_W / 2 - half);
    if (t > 45) trace(ctx, from, SCREEN_W / 2 + half, carrier(t - 45), amber(0.28));
    trace(ctx, from, SCREEN_W / 2 + half, carrier(t), amber(1, 0.23));
    if (front >= 0 && front < SCREEN_W) rect(ctx, front, LOGO_Y - 12, 2, 7 * CELL + 24, amber(1, 1));
  }

  for (const { x: c, y: r } of LOGO) {
    const behind = front - (LOGO_X + c * CELL);
    if (behind < 0) continue;
    const settle = clamp(1 - behind / 70);
    const scatter = (settle * settle * 34 * Math.sin(c * 1.7 + t * 0.02) * (4 + ((r * 3 + c) % 5))) / 6;
    rect(ctx, LOGO_X + c * CELL, LOGO_Y + r * CELL + Math.trunc(scatter), 4, 4, amber(1, settle));
  }

  if (t >= 950) {
    const tag = progress(t, 950, 1370);
    const shown = Math.floor(tag * tagline.length + 0.01);
    text(ctx, tagX, 78, tagline.slice(0, shown), 2, "#969696");
    if (t < SPLASH_MS && (tag < 1 || Math.floor(t / 110) % 2)) rect(ctx, tagX + shown * 12, 78, 8, 14, amber());
    text(ctx, SCREEN_W - 4 - version.length * 6, 4, version, 1, "#5a5a5a");
  }

  const jump = progress(t, 950, SPLASH_MS);
  const eased = 1 - (1 - jump) ** 2;
  const age = (jump - 0.08) / 0.92;
  const sea = (x: number) => {
    let y = SEA_Y + 3 * Math.sin(x * 0.085 - time * 0.006);
    const d = Math.abs(x - 150);
    if (age > 0) y += 7 * (1 - age) * Math.exp(-((d - age * 70) ** 2) / 160) * Math.sin(d * 0.35);
    return Math.round(y);
  };

  if (jump > 0) {
    const left = 128 + Math.floor(eased * 104) - DOLPHIN_SIZE;
    const top = SEA_Y + 34 - Math.floor(Math.sin((eased * Math.PI) / 2) * 58) - DOLPHIN_SIZE;
    const n = Math.round(eased * (DOLPHIN_FRAMES.length - 1));
    const sprite = (frame: string, color: string) => {
      ctx.fillStyle = color;
      for (let sy = 0; sy < DOLPHIN_SIZE; sy++) {
        for (let sx = 0; sx < DOLPHIN_SIZE; sx++) {
          const at = (sy * 5 + (sx >> 3)) * 2;
          if (!((parseInt(frame.slice(at, at + 2), 16) >> (sx & 7)) & 1)) continue;
          const x = left + sx * 2;
          const y = top + sy * 2;
          const h = Math.min(2, sea(x) - y); // hidden under water
          if (h > 0) ctx.fillRect(x, y, 2, h);
        }
      }
    };
    sprite(DOLPHIN_FRAMES[n], amber());
    if (christmas) {
      sprite(HAT_FRAMES[n], HAT_RED);
      sprite(FUR_FRAMES[n], HAT_FUR);
    }
    const s = progress(t, 1010, 1590);
    if (s > 0 && s < 1) {
      for (let i = 0; i < 14; i++) {
        const y = SEA_Y - Math.floor(4 * (22 + ((i * 37) % 17)) * s * (1 - s));
        rect(ctx, 150 + Math.trunc((i - 6.5) * 9 * s), y, 2, 2, amber(1, 0.47));
      }
    }
  }

  const half = Math.floor((1 - (1 - progress(t, 820, 1140)) ** 2) * (SCREEN_W / 2 + 1));
  for (let x = Math.max(0, SCREEN_W / 2 - half); x < Math.min(SCREEN_W, SCREEN_W / 2 + half); x++) {
    rect(ctx, x, sea(x), 1, 2, amber());
    if ((Math.floor(x / 6) + 1) % 3) rect(ctx, x, sea((x + 40) % SCREEN_W) + 9, 1, 1, amber(0.43));
    if (Math.floor(x / 4) % 4 === 0) rect(ctx, x, sea((x + 90) % SCREEN_W) + 17, 1, 1, amber(0.24));
  }
}

/** Install progress in the same style: the wave lights up from the left. */
export function drawProgress(ctx: Ctx, time: number, value: string, label: string, fraction: number, failed: boolean) {
  rect(ctx, 0, 0, SCREEN_W, SCREEN_H, "#000");
  const cell = 7;
  text(ctx, Math.round((SCREEN_W - value.length * 6 * cell + cell) / 2), 32, value, cell, failed ? FAIL : amber(), 6);
  text(ctx, Math.round((SCREEN_W - label.length * 12 + 2) / 2), 98, label, 2, "#969696");
  const wave = (x: number) => SEA_Y + 7 * Math.sin(x * 0.12 - time * 0.006) * Math.sin(x * 0.021 - time * 0.002);
  trace(ctx, 0, SCREEN_W, wave, "#3a3a3a");
  if (fraction > 0) trace(ctx, 0, SCREEN_W * fraction, wave, failed ? FAIL : amber());
}
