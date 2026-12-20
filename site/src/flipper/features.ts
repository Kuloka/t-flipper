// What the firmware can do, each with a small screen that runs by itself.
// The pictures are made for this page, the numbers on them are made up.
import { BadUsb, Clock, Nfc, Raw, Remote, Snake, type Screen } from "./demo";
import { H, W, type Lcd } from "./lcd";

export interface Feature {
  name: string;
  text: string;
  /** What a board without it needs, by board id. */
  needs?: Record<string, string>;
  make(): Screen;
  /** Called before every picture: presses the keys nobody presses. */
  play?(screen: Screen, time: number): void;
}

/** Presses the next key of a round every `ms`. */
const round = (ms: number, keys: Parameters<Screen["key"]>[0][]) => {
  let last = -1;
  return (screen: Screen, time: number) => {
    const step = Math.floor(time / ms);
    if (last >= 0 && step !== last) screen.key(keys[step % keys.length]);
    last = step;
  };
};

/** The device on the left, the same picture on a phone. */
class Phone implements Screen {
  draw(lcd: Lcd, time: number) {
    const at = Math.floor(time / 900) % 3;
    const menu = (x: number, y: number, w: number, row: number) => {
      for (let i = 0; i < 3; i++) {
        if (i === at) lcd.slab(x, y + i * row, w, row - 1);
        else lcd.box(x + 3, y + i * row + (row >> 1) - 1, w - 14 + i * 4, 1);
      }
    };
    lcd.frame(3, 14, 50, 32);
    menu(8, 19, 28, 8);
    lcd.frame(40, 22, 10, 10);
    lcd.box(44, 26, 2, 2);
    for (let i = 0; i < 3; i++) if (Math.floor(time / 250) % 4 > i) lcd.box(60 + i * 6, 28 - i * 3, 2, 4 + i * 6);
    lcd.frame(84, 1, 36, 62);
    lcd.frame(85, 2, 34, 60);
    lcd.box(97, 4, 10, 1);
    menu(89, 10, 26, 8);
    for (const [x, y] of [[100, 38], [100, 52], [93, 45], [107, 45], [100, 45]]) lcd.slab(x, y, 5, 5);
    lcd.text(3, 60, "Same Wi-Fi");
  }
  key(key: string) {
    if (key === "back") return "back" as const;
  }
}

/** Sixteen achievements that fill up. */
class Pet implements Screen {
  draw(lcd: Lcd, time: number) {
    const got = Math.min(16, Math.floor((time / 420) % 22));
    lcd.text(4, 11, "Passport", "primary");
    lcd.text(4, 28, `${got + 3} days in a row`);
    lcd.text(4, 42, `${got} of 16`);
    lcd.frame(4, 50, 56, 8);
    lcd.box(6, 52, Math.round((52 * got) / 16), 4);
    for (let i = 0; i < 16; i++) {
      const x = 74 + (i % 4) * 13;
      const y = 8 + Math.floor(i / 4) * 13;
      if (i < got) {
        lcd.slab(x, y, 11, 11);
        lcd.ink = 0;
        for (const [dx, dy] of [[2, 5], [3, 6], [4, 7], [5, 6], [6, 5], [7, 4], [8, 3]]) lcd.dot(x + dx, y + dy);
        lcd.ink = 1;
      } else lcd.frame(x, y, 11, 11);
    }
  }
  key(key: string) {
    if (key === "back") return "back" as const;
  }
}

/** The card comes, the card is read. */
class Card implements Screen {
  private reading = new Nfc();
  draw(lcd: Lcd, time: number) {
    if (time % 6000 < 4000) return this.reading.draw(lcd, time);
    lcd.icon(W - 91, H - 55, "Success");
    lcd.text(2, 12, "Card", "primary");
    lcd.text(2, 25, "read", "primary");
  }
  key(key: string) {
    if (key === "back") return "back" as const;
  }
}

/** The bursts of a remote control. */
const burst = (time: number) => (time % 2600 < 1500 ? (Math.floor(time / 110) % 3 ? 0.85 : 0.2) : 0.04);

const CC1101 = "Needs a CC1101 module";
const PN532 = "Needs a PN532 module";
const LED = "Needs an infrared LED";
export const FEATURES: Feature[] = [
  {
    name: "Sub-GHz",
    text: "Listens to remotes, sensors and gates, shows the signal and saves it.",
    needs: { "t-display-s3": CC1101, "m5stick-s3": CC1101, custom: CC1101 },
    make: () => new Raw(),
    play: (screen, time) => void ((screen as Raw).level = burst(time)),
  },
  {
    name: "NFC",
    text: "Reads 13.56 MHz cards and tags and keeps them in a list.",
    needs: { "t-display-s3": PN532, "m5stick-s3": PN532, custom: PN532 },
    make: () => new Card(),
  },
  {
    name: "Infrared",
    text: "A remote for every TV in the house. Teach it the buttons of any other.",
    needs: { "t-display-s3": LED, custom: LED },
    make: () => new Remote(),
    play: round(800, ["ok", "right", "ok", "right", "ok", "down"]),
  },
  {
    name: "Bad USB",
    text: "Types your own scripts into your computer, as a keyboard would.",
    make: () => new BadUsb(),
    play: round(8000, ["ok"]),
  },
  {
    name: "Phone Screen",
    text: "Scan a code and use the device from the browser of your phone.",
    make: () => new Phone(),
  },
  {
    name: "A pet that remembers",
    text: "Days in a row and 16 achievements, all in its passport.",
    make: () => new Pet(),
  },
  {
    name: "Desk clock",
    text: "Fills the screen while the device charges and nobody touches it.",
    make: () => new Clock(),
  },
  {
    name: "Games",
    text: "Snake and more in the menu. The T-Embed runs Doom and Wolf3D too.",
    make: () => new Snake(),
    play: (screen) => (screen as Snake).pilot(),
  },
];
