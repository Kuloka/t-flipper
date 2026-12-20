// The one screen everything on the page shows: the demo, or a real device.
import { device } from "../services/device";
import { Demo, type Key, type Screen } from "./demo";

const IDLE_MS = 25000;
// Until someone takes over, the demo walks through the menu by itself.
const TOUR: [pause: number, key: Key][] = [
  [5200, "ok"], [1100, "down"], [700, "down"], [700, "down"], [900, "ok"], [900, "right"], [500, "right"],
  [700, "ok"], [1900, "back"], [800, "down"], [700, "ok"], [5200, "back"], [800, "down"], [700, "ok"],
  [3600, "back"], [900, "back"],
];

type Listener = (key: Key) => void;

class Console {
  /** A picture that is being made on the page goes first. */
  guest: ((time: number) => Uint8Array) | null = null;
  private demo = new Demo();
  private listeners = new Set<Listener>();
  private touched = -1e9;
  private step = -1;
  private stepAt = 0;
  private drawn = -1;
  private px = new Uint8Array(128 * 64);

  onKey(l: Listener) {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  }

  press(key: Key) {
    this.touched = performance.now();
    this.send(key);
  }
  /** Starts an app of the demo. A real device goes on with what it does. */
  open(screen: Screen) {
    this.touched = performance.now();
    this.demo.open(screen);
    this.listeners.forEach((l) => l("ok"));
  }
  private send(key: Key) {
    if (device.px) device.key(key);
    else this.demo.key(key);
    this.listeners.forEach((l) => l(key));
  }

  /** The picture at `time`, one byte per pixel. Cheap to call more than once per frame. */
  frame(time: number, still: boolean) {
    if (this.guest) return this.guest(time);
    if (device.px) return device.px;
    if (time === this.drawn) return this.px;
    this.drawn = time;
    if (time - this.touched > IDLE_MS && !still) this.tour(time);
    else this.step = -1;
    return (this.px = this.demo.draw(time));
  }

  private tour(time: number) {
    if (this.step < 0) {
      // someone was here before: back to the desktop
      this.demo = new Demo();
      this.step = 0;
      this.stepAt = time;
    }
    const [pause, key] = TOUR[this.step];
    if (time - this.stepAt < pause) return;
    this.stepAt = time;
    this.step = (this.step + 1) % TOUR.length;
    this.send(key);
  }
}

export const lcdConsole = new Console();
