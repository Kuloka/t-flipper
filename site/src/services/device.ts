// A connected device: its screen, live, its buttons and the files on its card. The
// protocol is the one of qFlipper: length-delimited protobuf after "start_rpc_session".
import type { Key } from "../flipper/demo";
import { H, W } from "../flipper/lcd";

const FLIPPER_PORT = { usbVendorId: 0x0483, usbProductId: 0x5740 };

// Field numbers of PB.Main, see components/flipper_protobuf.
const LIST = 7;
const WRITE = 11;
const DELETE = 12;
const MKDIR = 13;
const START_STREAM = 20;
const SCREEN_FRAME = 22;
const SEND_INPUT = 23;
const INFO = 28;
const DEVICE_INFO = 32;
const POWER_INFO = 44;

const ERRORS: Record<number, string> = {
  3: "The device is busy. Close the app that runs on it.",
  5: "The device finds no SD card.",
  9: "The device does not allow to write there.",
  11: "The card could not be written. It may be full or damaged.",
  13: "The file is in use. Close the app on the device first.",
};
const EXIST = 6;
const NOT_EXIST = 7;

const KEYS: Key[] = ["up", "down", "right", "left", "ok", "back"];
const [PRESS, RELEASE, SHORT] = [0, 1, 2];
const CHUNK = 512; // the most the device takes in one message
const PATIENCE_MS = 20000;

/* --------------------------------------------------------------- protobuf */

const varint = (n: number) => {
  const out = [];
  for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 128);
  return [...out, n];
};
const join = (...parts: ArrayLike<number>[]) => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const int = (field: number, value: number) => [...varint(field << 3), ...varint(value)];
const bytes = (field: number, value: Uint8Array) => join(varint((field << 3) | 2), varint(value.length), value);
const text = (field: number, value: string) => bytes(field, new TextEncoder().encode(value));

/** A PB.Main with one message inside, length in front. */
export function encodeMain(id: number, field: number, body: Uint8Array = new Uint8Array(0), more = false): Uint8Array {
  const main = join(int(1, id), more ? int(3, 1) : [], bytes(field, body));
  return join(varint(main.length), main);
}

type Field = [field: number, value: number | Uint8Array];

/** Splits protobuf fields; only the two wire types the device sends. */
function* fields(data: Uint8Array): Generator<Field> {
  let at = 0;
  const number = () => {
    let value = 0;
    for (let scale = 1; at < data.length; scale *= 128) {
      const byte = data[at++];
      value += (byte & 127) * scale;
      if (byte < 128) break;
    }
    return value;
  };
  while (at < data.length) {
    const tag = number();
    const type = tag & 7;
    if (type === 0) yield [tag >>> 3, number()];
    else if (type === 2) {
      const size = number();
      yield [tag >>> 3, data.subarray(at, (at += size))];
    } else return;
  }
}

/** Whole messages out of a byte stream that arrives in pieces. */
export class MessageReader {
  private rest: Uint8Array = new Uint8Array(0);

  push(chunk: Uint8Array): Uint8Array[] {
    const data = join(this.rest, chunk);
    const out = [];
    let at = 0;
    for (;;) {
      let size = 0;
      let p = at;
      let scale = 1;
      while (p < data.length && data[p] > 127) (size += (data[p++] & 127) * scale), (scale *= 128);
      if (p >= data.length) break;
      size += data[p++] * scale;
      if (p + size > data.length) break;
      out.push(data.slice(p, (at = p + size)));
    }
    this.rest = data.slice(at);
    return out;
  }
}

/** Eight rows per byte, the lowest bit on top. */
function untile(tiles: Uint8Array) {
  const px = new Uint8Array(W * H);
  for (let i = 0; i < px.length; i++) px[i] = (tiles[(i >> 10) * W + (i % W)] >> ((i >> 7) & 7)) & 1;
  return px;
}

/* ------------------------------------------------------------------ device */

export interface RemoteFile {
  name: string;
  dir: boolean;
  size: number;
}
interface Pending {
  parts: Uint8Array[];
  seen: () => void;
  resolve: (parts: Uint8Array[]) => void;
  reject: (e: Error) => void;
}
class DeviceError extends Error {
  constructor(public code: number) {
    super(ERRORS[code] ?? `The device refused, code ${code}.`);
  }
}

type State = "off" | "starting" | "on";

export class Device {
  /** The last picture of its screen, or null while there is none. */
  px: Uint8Array | null = null;
  state: State = "off";
  private port: SerialPort | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private id = 0;
  private pending = new Map<number, Pending>();
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  private become(state: State) {
    this.state = state;
    this.listeners.forEach((l) => l());
  }

  /** Must run in a click: the browser asks which device. */
  async connect() {
    if (this.state !== "off") return;
    this.become("starting");
    try {
      const port = await navigator.serial.requestPort({ filters: [FLIPPER_PORT] });
      try {
        await port.open({ baudRate: 115200 });
      } catch {
        throw new Error("The port is taken. Close qFlipper and t-flipper-pc, then try again.");
      }
      this.port = port;
      await port.setSignals({ dataTerminalReady: true });
      this.reader = port.readable!.getReader() as ReadableStreamDefaultReader<Uint8Array>;
      this.writer = port.writable!.getWriter() as WritableStreamDefaultWriter<Uint8Array>;
      await this.writer.write(new TextEncoder().encode("start_rpc_session\r"));
      if (!(await this.waitForSession())) throw new Error("The device did not answer. Unlock it and try again.");
      await this.writer.write(encodeMain(++this.id, START_STREAM));
    } catch (e) {
      await this.disconnect();
      throw e;
    }
    this.become("on");
    this.pump();
  }

  /** Skips the text of the command line up to its echo of the command. */
  private async waitForSession() {
    let seen = "";
    const timeout = setTimeout(() => this.reader?.cancel().catch(() => {}), 3000);
    try {
      while (!seen.includes("start_rpc_session\r\n")) {
        const { value, done } = await this.reader!.read();
        if (done) return false;
        seen += new TextDecoder("latin1").decode(value);
      }
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async pump() {
    const messages = new MessageReader();
    try {
      for (;;) {
        const { value, done } = await this.reader!.read();
        if (done) break;
        for (const message of messages.push(value)) this.receive(message);
      }
    } catch {
      /* unplugged */
    }
    await this.disconnect();
  }

  private receive(message: Uint8Array) {
    let [id, status, more] = [0, 0, 0];
    let body: Uint8Array | null = null;
    for (const [field, value] of fields(message)) {
      if (typeof value === "number") {
        if (field === 1) id = value;
        else if (field === 2) status = value;
        else if (field === 3) more = value;
      } else if (field === SCREEN_FRAME) {
        for (const [inner, tiles] of fields(value)) {
          if (inner === 1 && typeof tiles !== "number" && tiles.length === (W * H) / 8) this.px = untile(tiles);
        }
        return;
      } else body = value;
    }
    const request = this.pending.get(id);
    if (!request) return;
    request.seen();
    if (status) {
      this.pending.delete(id);
      return request.reject(new DeviceError(status));
    }
    if (body) request.parts.push(body);
    if (more) return;
    this.pending.delete(id);
    request.resolve(request.parts);
  }

  /** One command at a time: the device drops a file when another command comes between its pieces. */
  private request(field: number, bodies: Iterable<Uint8Array>, count = 1, onSent?: (messages: number) => void) {
    const run = async () => {
      const { writer } = this;
      if (!writer || this.state !== "on") throw new Error("The device is not connected.");
      const id = ++this.id;
      let timer = 0;
      const answer = new Promise<Uint8Array[]>((resolve, reject) => {
        const seen = () => {
          clearTimeout(timer);
          timer = window.setTimeout(() => {
            this.pending.delete(id);
            reject(new Error("The device stopped answering. Plug it in again."));
          }, PATIENCE_MS);
        };
        seen();
        this.pending.set(id, { parts: [], seen, resolve, reject });
      });
      answer.catch(() => {}); // it is awaited below, after the writes
      try {
        let sent = 0;
        let batch: Uint8Array[] = [];
        for (const body of bodies) {
          batch.push(encodeMain(id, field, body, ++sent < count));
          if (batch.length < 8 && sent < count) continue;
          const request = this.pending.get(id);
          if (!request) break; // refused already
          await writer.write(join(...batch));
          request.seen();
          batch = [];
          onSent?.(sent);
        }
        return await answer;
      } finally {
        clearTimeout(timer);
      }
    };
    const result = this.queue.then(run);
    this.queue = result.catch(() => {});
    return result;
  }

  /** @returns null when there is no such folder */
  async list(path: string): Promise<RemoteFile[] | null> {
    try {
      const files: RemoteFile[] = [];
      for (const part of await this.request(LIST, [text(1, path)])) {
        for (const [field, value] of fields(part)) {
          if (field !== 1 || typeof value === "number") continue;
          const file: RemoteFile = { name: "", dir: false, size: 0 };
          for (const [inner, v] of fields(value)) {
            if (inner === 1) file.dir = v === 1;
            else if (inner === 2 && typeof v !== "number") file.name = new TextDecoder().decode(v);
            else if (inner === 3 && typeof v === "number") file.size = v;
          }
          files.push(file);
        }
      }
      return files;
    } catch (e) {
      if (e instanceof DeviceError && e.code === NOT_EXIST) return null;
      throw e;
    }
  }

  /** What the device says about itself, or about its battery. */
  async info(power = false): Promise<Record<string, string>> {
    const all: Record<string, string> = {};
    for (const part of await this.request(power ? POWER_INFO : DEVICE_INFO, [new Uint8Array(0)])) {
      const pair = ["", ""];
      for (const [field, value] of fields(part)) if (typeof value !== "number") pair[field - 1] = new TextDecoder().decode(value);
      all[pair[0]] = pair[1];
    }
    return all;
  }

  async freeSpace() {
    for (const part of await this.request(INFO, [text(1, "/ext")])) {
      for (const [field, value] of fields(part)) if (field === 2 && typeof value === "number") return value;
    }
    return 0;
  }

  /** The folder and those around it. */
  async mkdir(path: string) {
    const names = path.split("/").slice(2); // "/ext" is there
    for (let i = 1; i <= names.length; i++) {
      try {
        await this.request(MKDIR, [text(1, `/ext/${names.slice(0, i).join("/")}`)]);
      } catch (e) {
        if (!(e instanceof DeviceError && e.code === EXIST)) throw e;
      }
    }
  }

  async write(path: string, data: Uint8Array, onSent?: (bytes: number) => void) {
    const count = Math.max(1, Math.ceil(data.length / CHUNK));
    const name = text(1, path);
    function* pieces() {
      for (let i = 0; i < count; i++) yield join(name, bytes(2, bytes(4, data.subarray(i * CHUNK, (i + 1) * CHUNK))));
    }
    await this.request(WRITE, pieces(), count, (sent) => onSent?.(Math.min(data.length, sent * CHUNK)));
  }

  async remove(path: string) {
    try {
      await this.request(DELETE, [join(text(1, path), int(2, 1))]);
    } catch (e) {
      if (!(e instanceof DeviceError && e.code === NOT_EXIST)) throw e;
    }
  }

  /** Several files with their folders. The bar counts bytes. */
  async writeAll(files: { path: string; data: Uint8Array }[], onProgress: (fraction: number) => void) {
    const total = files.reduce((sum, f) => sum + f.data.length, 0);
    if (total > (await this.freeSpace())) throw new Error("There is not enough space on the device.");
    for (const dir of new Set(files.map((f) => f.path.slice(0, f.path.lastIndexOf("/"))))) await this.mkdir(dir);
    let done = 0;
    for (const { path, data } of files) {
      await this.write(path, data, (sent) => onProgress((done + sent) / total));
      done += data.length;
    }
  }

  async key(key: Key) {
    for (const type of [PRESS, SHORT, RELEASE]) {
      const body = Uint8Array.from([...int(1, KEYS.indexOf(key)), ...int(2, type)]);
      await this.writer?.write(encodeMain(++this.id, SEND_INPUT, body)).catch(() => {});
    }
  }

  async disconnect() {
    const { port, reader, writer } = this;
    this.port = this.reader = this.writer = null;
    this.px = null;
    for (const { reject } of this.pending.values()) reject(new Error("The device was disconnected."));
    this.pending.clear();
    await reader?.cancel().catch(() => {});
    reader?.releaseLock();
    writer?.releaseLock();
    await port?.close().catch(() => {});
    if (this.state !== "off") this.become("off");
  }
}

export const device = new Device();
