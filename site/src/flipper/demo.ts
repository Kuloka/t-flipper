// What runs on the display of the 3D device: the menu of the firmware and a few
// small apps, made for this page. Nothing here talks to hardware.
import { PACKS, type Pack } from "../themes";
import { xmas } from "../xmas";
import { H, Lcd, W, type IconName } from "./lcd";

export type Key = "up" | "down" | "left" | "right" | "ok" | "back";

/** A screen of the demo. `key` returns a new screen, or "back" to leave. */
export interface Screen {
  draw(lcd: Lcd, time: number): void;
  key(key: Key): Screen | "back" | void;
}

export const COLORS = [
  ["Orange", "#ff8200"],
  ["Green", "#5fe36a"],
  ["Cyan", "#3fd0e6"],
  ["Pink", "#ff6fa5"],
  ["White", "#e9ecef"],
] as const;

/** Things outside the screen that the apps use. */
export const world = {
  color: 0,
  /** How fast the pointer moves over the page, 0..1. It plays the radio signal. */
  signal: 0,
  onColor: (_hex: string) => {},
};

/* ---------------------------------------------------------------- desktop */

const sheets: Record<Pack, { width: number; px: Uint8ClampedArray } | null> = { robot: null, christmas: null };
for (const pack of Object.keys(PACKS) as Pack[]) {
  const sheet = new Image();
  sheet.onload = () => {
  const canvas = document.createElement("canvas");
  canvas.width = sheet.width;
  canvas.height = sheet.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(sheet, 0, 0);
  sheets[pack] = { width: sheet.width, px: ctx.getImageData(0, 0, sheet.width, sheet.height).data };
  };
  sheet.src = PACKS[pack].sheet;
}

/** One frame of a theme animation. */
export function drawScene(lcd: Lcd, scene: number, time: number, pack: Pack = "robot") {
  const sheet = sheets[pack];
  if (!sheet) return;
  const { frames, rate } = PACKS[pack].scenes[scene];
  const x0 = (Math.floor((time / 1000) * rate) % frames) * W;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      lcd.px[y * W + x] = sheet.px[((scene * H + y) * sheet.width + x0 + x) * 4] < 128 ? 1 : 0;
    }
  }
}

class Desktop implements Screen {
  private scene = 0;
  draw(lcd: Lcd, time: number) {
    const pack = xmas.on ? "christmas" : "robot";
    drawScene(lcd, (this.scene + Math.floor(time / 9000)) % PACKS[pack].scenes.length, time, pack);
  }
  key(key: Key) {
    if (key === "ok") return new Menu();
    if (key === "left") this.scene += 29; // one back, for packs of five and of six
    if (key === "right" || key === "up" || key === "down") this.scene++;
  }
}

/* ------------------------------------------------------------------- menu */

const APPS: [IconName, () => Screen][] = [
  ["Applications", () => new List("Apps", [["PC Deck", () => new PcDeck()], ["Snake", () => new Snake()], ["Dice", () => new Dice()]])],
  ["Sub-GHz", () => new List("Sub-GHz", [["Read", () => new Scan()], ["Read RAW", () => new Raw()]])],
  ["NFC", () => new List("NFC", [["Read", () => new Nfc()]])],
  ["Infrared", () => new Remote()],
  ["Bad USB", () => new BadUsb()],
  ["Clock", () => new Clock()],
  ["Settings", () => new Settings()],
];

class Menu implements Screen {
  private at = 1;
  draw(lcd: Lcd, time: number) {
    for (let i = 0; i < 3; i++) {
      const [name] = APPS[(this.at + APPS.length + i - 1) % APPS.length];
      lcd.icon(4, 3 + 22 * i, name, i === 1 ? time : 0);
      lcd.text(22, 14 + 22 * i, name, i === 1 ? "primary" : "secondary");
    }
    lcd.frame(0, 21, W - 5, 21);
    lcd.box(2, 42, W - 8, 1);
    lcd.box(W - 5, 23, 1, 18);
    lcd.scrollbar(this.at, APPS.length);
  }
  key(key: Key) {
    if (key === "back") return "back" as const;
    if (key === "ok") return APPS[this.at][1]();
    if (key === "up" || key === "left") this.at = (this.at + APPS.length - 1) % APPS.length;
    else this.at = (this.at + 1) % APPS.length;
  }
}

class List implements Screen {
  private at = 0;
  constructor(private title: string, private items: [string, () => Screen][]) {}
  draw(lcd: Lcd) {
    lcd.text(4, 11, this.title, "primary");
    this.items.forEach(([name], i) => {
      if (i === this.at) {
        lcd.slab(0, 17 + i * 16, W - 5, 14);
        lcd.ink = 0;
      }
      lcd.text(6, 28 + i * 16, name);
      lcd.ink = 1;
    });
    lcd.scrollbar(this.at, this.items.length);
  }
  key(key: Key) {
    if (key === "back") return "back" as const;
    if (key === "ok") return this.items[this.at][1]();
    this.at = (this.at + (key === "up" || key === "left" ? this.items.length - 1 : 1)) % this.items.length;
  }
}

/* ------------------------------------------------------------------- apps */

const leave = (key: Key) => (key === "back" ? ("back" as const) : undefined);

class Scan implements Screen {
  draw(lcd: Lcd, time: number) {
    lcd.icon(0, 0, "Scanning");
    lcd.text(63, 46, "Scanning" + ".".repeat(Math.floor(time / 400) % 4), "primary");
    lcd.box(0, 52, W, 1);
    lcd.text(1, 62, "Config");
    lcd.text(44, 62, "433.92");
    lcd.text(79, 62, "AM");
    lcd.text(96, 62, "0/50");
  }
  key = leave;
}

export class Raw implements Screen {
  private wave = Array<number>(115).fill(1);
  /** Strength of a made-up signal. Without it the pointer plays. */
  level: number | null = null;
  private last = 0;
  draw(lcd: Lcd, time: number) {
    const signal = this.level ?? world.signal;
    if (time - this.last > 45) {
      this.last = time;
      this.wave.shift();
      this.wave.push(1 + signal * 17 * (0.35 + 0.65 * Math.random()) + Math.random());
    }
    lcd.text(1, 9, "433.92");
    lcd.text(36, 9, "AM650");
    if (this.level === null) lcd.text(78, 9, "move mouse");
    lcd.box(0, 12, W, 1);
    this.wave.forEach((v, i) => lcd.box(i, 32 - Math.round(v), 1, Math.round(v) * 2));
    lcd.box(115, 14, 1, 38);
    lcd.box(119, 51 - Math.round(signal * 36), 6, 1 + Math.round(signal * 36));
    lcd.box(0, 52, W, 1);
    lcd.center(62, "REC  " + `${Math.round(-96 + signal * 60)} dBm`);
  }
  key = leave;
}

export class Nfc implements Screen {
  draw(lcd: Lcd, time: number) {
    lcd.icon(2, 8, "NfcManual");
    lcd.text(68, 24, "Reading", "primary");
    lcd.text(68, 38, "Apply card");
    lcd.text(68, 48, "to the back" + ".".repeat(Math.floor(time / 400) % 4));
  }
  key = leave;
}

export class Remote implements Screen {
  private at = 0;
  private sent = -1e9;
  private now = 0;
  draw(lcd: Lcd, time: number) {
    this.now = time;
    const buttons = ["Power", "Mute", "Vol +", "Vol -", "Ch +", "Ch -"];
    lcd.text(4, 11, "Universal TV remote", "primary");
    buttons.forEach((name, i) => {
      const x = 3 + (i % 3) * 41;
      const y = 17 + Math.floor(i / 3) * 18;
      if (i === this.at) lcd.slab(x, y, 39, 15);
      else lcd.frame(x, y, 39, 15);
      lcd.ink = i === this.at ? 0 : 1;
      lcd.text(x + Math.round((39 - lcd.width(name)) / 2), y + 11, name);
      lcd.ink = 1;
    });
    const t = time - this.sent;
    lcd.center(62, t < 900 ? "Sending " + ")".repeat(1 + Math.floor(t / 150)) : "OK to send");
  }
  key(key: Key) {
    if (key === "back") return "back" as const;
    if (key === "ok") this.sent = this.now;
    else this.at = (this.at + { left: 5, right: 1, up: 3, down: 3 }[key]) % 6;
  }
}

export class BadUsb implements Screen {
  private start = -1;
  draw(lcd: Lcd, time: number) {
    if (this.start < 0) this.start = time;
    const script = ["GUI r", "STRING notepad", "ENTER", "STRING Hello from", "STRING T-FLIPPER"];
    const done = Math.min(script.length, (time - this.start) / 900);
    lcd.text(2, 10, "hello.txt", "primary");
    const last = Math.min(script.length - 1, Math.floor(done));
    for (let i = Math.max(0, last - 2); i <= last; i++) {
      const part = i < last || done >= script.length ? 1 : done - i;
      lcd.text(2, 23 + (i - Math.max(0, last - 2)) * 10, script[i].slice(0, Math.ceil(script[i].length * part * 1.3)));
    }
    lcd.frame(2, 50, 92, 9);
    lcd.box(4, 52, Math.round((88 * done) / script.length), 5);
    lcd.text(99, 58, done >= script.length ? "Done" : `${Math.round((done / script.length) * 100)}%`);
  }
  key(key: Key) {
    if (key === "back") return "back" as const;
    if (key === "ok") this.start = -1;
  }
}

/** applications/main/pc_deck, with made-up numbers. */
export function drawPcDeck(lcd: Lcd, time: number) {
  for (let i = 0; i < 4; i++) lcd.box(2 + i, 2 + i, 1, 7 - 2 * i);
  lcd.text(13, 9, "Whatever you play");
  lcd.text(13, 21, "on the computer");
  lcd.box(0, 26, W, 1);
  const wave = (speed: number) => Math.sin(time / speed) + Math.sin(time / (speed * 2.7));
  const rows: [string, number, number][] = [
    ["CPU", 34 + 12 * wave(700), 56],
    ["GPU", 62 + 15 * wave(1100), 64],
    ["RAM", 48 + wave(4000), 0],
  ];
  rows.forEach(([name, value, degrees], i) => {
    const y = 30 + i * 12;
    const load = Math.round(value);
    lcd.text(0, y + 8, name);
    lcd.frame(20, y + 1, 56, 7);
    lcd.box(21, y + 2, Math.floor((load * 54) / 100), 5);
    const right = (x: number, text: string) => lcd.text(x - lcd.width(text), y + 8, text);
    right(101, `${load}%`);
    if (degrees) right(127, `${degrees}C`);
  });
}

class PcDeck implements Screen {
  private message = "";
  private at = -1e9;
  private now = 0;
  draw(lcd: Lcd, time: number) {
    this.now = time;
    drawPcDeck(lcd, time);
    if (time - this.at > 900) return;
    for (let i = 0; i < W * 26; i++) lcd.px[i] = 0;
    lcd.center(16, this.message, "primary");
  }
  key(key: Key) {
    if (key === "back") return "back" as const;
    this.message = { up: "Volume +", down: "Volume -", left: "Previous track", right: "Next track", ok: "Play / pause" }[key];
    this.at = this.now;
  }
}

export class Clock implements Screen {
  draw(lcd: Lcd) {
    const now = new Date();
    const two = (n: number) => String(n).padStart(2, "0");
    lcd.center(38, `${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`, "primary", 3);
    lcd.center(56, now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }));
  }
  key = leave;
}

class Dice implements Screen {
  private value = 6;
  private rolled = -1e9;
  private now = 0;
  draw(lcd: Lcd, time: number) {
    this.now = time;
    const rolling = time - this.rolled < 700;
    const v = rolling ? 1 + (Math.floor(time / 70) % 6) : this.value;
    lcd.slab(44, 6, 40, 40);
    lcd.ink = 0;
    const at = (x: number, y: number) => lcd.slab(61 + x * 11, 23 + y * 11, 6, 6);
    if (v % 2) at(0, 0);
    if (v > 1) (at(-1, -1), at(1, 1));
    if (v > 3) (at(1, -1), at(-1, 1));
    if (v === 6) (at(-1, 0), at(1, 0));
    lcd.ink = 1;
    lcd.center(60, "OK to roll");
  }
  key(key: Key) {
    if (key === "back") return "back" as const;
    this.value = 1 + Math.floor(Math.random() * 6);
    this.rolled = this.now;
  }
}

class Settings implements Screen {
  draw(lcd: Lcd) {
    lcd.text(4, 11, "Settings", "primary");
    lcd.slab(0, 17, W, 14);
    lcd.ink = 0;
    lcd.text(6, 28, "LCD colour");
    const name = `< ${COLORS[world.color][0]} >`;
    lcd.text(W - 6 - lcd.width(name), 28, name);
    lcd.ink = 1;
    lcd.text(6, 44, "Firmware");
    lcd.text(W - 6 - lcd.width("T-FLIPPER"), 44, "T-FLIPPER");
    lcd.text(6, 58, "left, right to change");
  }
  key(key: Key) {
    if (key === "back") return "back" as const;
    const step = key === "left" || key === "up" ? COLORS.length - 1 : 1;
    world.color = (world.color + step) % COLORS.length;
    world.onColor(COLORS[world.color][1]);
  }
}

export class Snake implements Screen {
  private body = [5, 4, 3].map((x) => ({ x, y: 7 }));
  private way: Key = "right";
  private next: Key = "right";
  private fruit = { x: 20, y: 7 };
  private over = false;
  private last = 0;
  draw(lcd: Lcd, time: number) {
    if (time - this.last > Math.max(80, 170 - this.body.length * 4)) {
      this.last = time;
      if (!this.over) this.step();
    }
    lcd.frame(0, 0, W, H);
    for (const { x, y } of this.body) lcd.box(2 + x * 4, 2 + y * 4, 3, 3);
    lcd.frame(2 + this.fruit.x * 4, 2 + this.fruit.y * 4, 3, 3);
    if (!this.over) return;
    lcd.ink = 0;
    lcd.box(26, 17, 76, 30);
    lcd.ink = 1;
    lcd.frame(26, 17, 76, 30);
    lcd.center(30, "Game over", "primary");
    lcd.center(42, `Score ${this.body.length - 3}, OK again`);
  }
  /** Plays by itself: towards the fruit, round its own body. */
  pilot() {
    if (this.over) return void Object.assign(this, new Snake());
    const [head] = this.body;
    const ways: [Key, number, number][] = [["right", 1, 0], ["left", -1, 0], ["down", 0, 1], ["up", 0, -1]];
    const far = (dx: number, dy: number) => Math.abs(head.x + dx - this.fruit.x) + Math.abs(head.y + dy - this.fruit.y);
    const free = ways.filter(([, dx, dy]) => {
      const [x, y] = [head.x + dx, head.y + dy];
      return x >= 0 && y >= 0 && x <= 30 && y <= 14 && !this.body.some((b) => b.x === x && b.y === y);
    });
    free.sort((a, b) => far(a[1], a[2]) - far(b[1], b[2]));
    if (free[0]) this.next = free[0][0];
  }
  private step() {
    this.way = this.next;
    const head = { ...this.body[0] };
    if (this.way === "left") head.x--;
    if (this.way === "right") head.x++;
    if (this.way === "up") head.y--;
    if (this.way === "down") head.y++;
    const hit = this.body.some((b) => b.x === head.x && b.y === head.y);
    if (hit || head.x < 0 || head.y < 0 || head.x > 30 || head.y > 14) {
      this.over = true;
      return;
    }
    this.body.unshift(head);
    if (head.x !== this.fruit.x || head.y !== this.fruit.y) {
      this.body.pop();
      return;
    }
    do this.fruit = { x: Math.floor(Math.random() * 31), y: Math.floor(Math.random() * 15) };
    while (this.body.some((b) => b.x === this.fruit.x && b.y === this.fruit.y));
  }
  key(key: Key) {
    if (key === "back") return "back" as const;
    if (key === "ok") return this.over ? Object.assign(this, new Snake()) && undefined : undefined;
    const opposite: Record<string, Key> = { up: "down", down: "up", left: "right", right: "left" };
    if (this.way !== opposite[key]) this.next = key;
  }
}

/** The whole demo: a stack of screens, the desktop at the bottom. */
export class Demo {
  readonly lcd = new Lcd();
  private stack: Screen[] = [new Desktop()];

  key(key: Key) {
    const next = this.stack[this.stack.length - 1].key(key);
    if (next === "back") this.stack.pop();
    else if (next) this.stack.push(next);
  }
  open(screen: Screen) {
    this.stack = [this.stack[0], screen];
  }
  draw(time: number) {
    this.lcd.clear();
    this.stack[this.stack.length - 1].draw(this.lcd, time);
    return this.lcd.px;
  }
}
