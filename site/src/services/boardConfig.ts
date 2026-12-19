// The record that tells the firmware which screen and buttons it has:
// FuriHalScreen in components/furi_hal/furi_hal_screen.h, partition "boardcfg".

export const BOARD_CONFIG_OFFSET = "0x12000";
const SECTOR = 0x1000;

const SWAP_XY = 1;
const MIRROR_X = 2;
const MIRROR_Y = 4;
const INVERT = 8;
const BGR = 16;
const BACKLIGHT_LOW = 32;

export const PINS = ["mosi", "sclk", "cs", "dc", "rst", "bl"] as const;
export const BUTTONS = ["up", "down", "left", "right", "ok", "back"] as const;
type PinName = (typeof PINS)[number];
type ButtonName = (typeof BUTTONS)[number];

export interface Panel {
  name: string;
  /** As mounted by the factory, upright. */
  width: number;
  height: number;
  /** Long side of the glass. */
  mm: number;
  /** Where the glass starts in the memory of the controller. */
  offsetX: number;
  offsetY: number;
  /** Size of that memory, if it is larger than the glass: turned round, the picture starts at its other end. */
  memory?: [number, number];
  /** The glass is mounted mirrored. */
  mirrored?: boolean;
  invert: boolean;
  bgr: boolean;
  mhz: number;
}

const ST7789: [number, number] = [240, 320];
export const PANELS: Panel[] = [
  { name: "ST7789, 240 x 320", width: 240, height: 320, mm: 49, offsetX: 0, offsetY: 0, memory: ST7789, invert: true, bgr: false, mhz: 40 },
  { name: "ST7789, 240 x 240", width: 240, height: 240, mm: 27.7, offsetX: 0, offsetY: 0, memory: ST7789, invert: true, bgr: false, mhz: 40 },
  { name: "ST7789, 170 x 320", width: 170, height: 320, mm: 43, offsetX: 35, offsetY: 0, memory: ST7789, invert: true, bgr: false, mhz: 40 },
  { name: "ST7789, 172 x 320", width: 172, height: 320, mm: 33, offsetX: 34, offsetY: 0, memory: ST7789, invert: true, bgr: false, mhz: 40 },
  { name: "ST7789, 135 x 240", width: 135, height: 240, mm: 25, offsetX: 52, offsetY: 40, memory: ST7789, invert: true, bgr: false, mhz: 40 },
  { name: "ILI9341, 240 x 320", width: 240, height: 320, mm: 49, offsetX: 0, offsetY: 0, mirrored: true, invert: false, bgr: true, mhz: 40 },
  { name: "ST7796, 320 x 480", width: 320, height: 480, mm: 73.4, offsetX: 0, offsetY: 0, mirrored: true, invert: false, bgr: true, mhz: 40 },
  { name: "ST7735, 128 x 160", width: 128, height: 160, mm: 35, offsetX: 0, offsetY: 0, invert: false, bgr: false, mhz: 20 },
];

export interface BoardConfig {
  panel: number;
  /** USB socket or pin row on the other side. */
  flip: boolean;
  invert: boolean;
  bgr: boolean;
  backlightLow: boolean;
  pins: Record<PinName, number>;
  buttons: Record<ButtonName, number>;
}

export const DEFAULT_CONFIG: BoardConfig = {
  panel: 0,
  flip: false,
  invert: PANELS[0].invert,
  bgr: PANELS[0].bgr,
  backlightLow: false,
  pins: { mosi: 11, sclk: 12, cs: 10, dc: 9, rst: 8, bl: 7 },
  buttons: { up: 4, down: 5, left: 6, right: 15, ok: 16, back: 0 },
};

/** Size of the picture, sideways. */
export const landscape = (p: Panel) => ({ width: Math.max(p.width, p.height), height: Math.min(p.width, p.height) });

/** @returns what is wrong with the pins, or null */
export function checkConfig({ pins, buttons }: BoardConfig): string | null {
  const used = new Map<number, string>();
  for (const [name, pin] of [...Object.entries(pins), ...Object.entries(buttons)]) {
    const label = name.toUpperCase();
    if (pin === -1) {
      if (["mosi", "sclk", "dc", "up", "down"].includes(name)) return `${label} needs a pin.`;
      continue;
    }
    if (!Number.isInteger(pin) || pin < 0 || pin > 48 || (pin > 21 && pin < 26)) return `${label}: the ESP32-S3 has no GPIO ${pin}.`;
    if (pin >= 26 && pin <= 37) return `${label}: GPIO 26 to 37 belong to the flash and the PSRAM.`;
    if (pin === 19 || pin === 20) return `${label}: GPIO 19 and 20 are the USB port.`;
    if (used.has(pin)) return `GPIO ${pin} is used by both ${used.get(pin)} and ${label}.`;
    used.set(pin, label);
  }
  const extra = [buttons.left, buttons.right, buttons.ok, buttons.back];
  if (extra.some((p) => p >= 0) && extra.some((p) => p < 0)) return "Give a pin to all six buttons, or only to Up and Down.";
  return null;
}

function crc32(data: Uint8Array) {
  let crc = ~0;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** The contents of the partition; null leaves it blank, which means a T-Display S3. */
export function buildBoardConfig(config: BoardConfig | null): Uint8Array {
  const sector = new Uint8Array(SECTOR).fill(0xff);
  if (!config) return sector;
  const panel = PANELS[config.panel];
  const { width, height } = landscape(panel);
  // Sideways the controller swaps the axes. One of them has to be mirrored, or
  // none or both on mirrored glass; which one decides what end is up.
  const mirrorY = config.flip;
  const mirrorX = config.flip === Boolean(panel.mirrored);
  const [memoryW, memoryH] = panel.memory ?? [panel.width, panel.height];
  const gapX = mirrorY ? memoryH - panel.height - panel.offsetY : panel.offsetY;
  const gapY = mirrorX ? memoryW - panel.width - panel.offsetX : panel.offsetX;
  let flags = SWAP_XY | (mirrorX ? MIRROR_X : 0) | (mirrorY ? MIRROR_Y : 0);
  if (config.invert) flags |= INVERT;
  if (config.bgr) flags |= BGR;
  if (config.backlightLow) flags |= BACKLIGHT_LOW;

  const bytes = sector.subarray(0, 48);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x43534654, true);
  view.setUint8(4, 1);
  view.setUint8(5, flags);
  view.setUint16(6, width, true);
  view.setUint16(8, height, true);
  view.setInt16(10, gapX, true);
  view.setInt16(12, gapY, true);
  view.setUint16(14, panel.mhz, true);
  PINS.forEach((p, i) => view.setInt8(16 + i, config.pins[p]));
  BUTTONS.forEach((b, i) => view.setInt8(22 + i, config.buttons[b]));
  bytes.fill(0, 28, 44);
  bytes.set(new TextEncoder().encode(panel.name).slice(0, 15), 28);
  view.setUint32(44, crc32(bytes.subarray(0, 44)), true);
  return sector;
}
