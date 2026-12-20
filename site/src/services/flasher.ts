import { ESPLoader, Transport, ESPRESSIF_VID, USB_JTAG_SERIAL_PID } from "esptool-js";
import { BOARD_CONFIG_OFFSET } from "./boardConfig";
import type { DeviceInfo, FlashFile, LogEntry, LogLevel } from "../types";

type Listener = (entry: LogEntry) => void;
type StateListener = (state: string) => void;

let logId = 0;
function ts(): string {
  return new Date().toLocaleTimeString("en-GB", { hour12: false });
}

/** ESP32-S3 native USB-JTAG/Serial, the way into the bootloader. */
const NATIVE_PORT = { usbVendorId: ESPRESSIF_VID, usbProductId: USB_JTAG_SERIAL_PID };
/** What the running firmware shows to the computer, the IDs of a Flipper Zero. */
const FLIPPER_PORT = { usbVendorId: 0x0483, usbProductId: 0x5740 };
/** QFLIPPER_BRIDGE_RELEASE_BAUD in the firmware. */
const RELEASE_BAUD = 1200;

/** USB IDs of the boards and of common serial bridges. */
const PORT_FILTERS = [
  NATIVE_PORT,
  FLIPPER_PORT,
  { usbVendorId: 0x10c4, usbProductId: 0xea60 }, // CP210x
  { usbVendorId: 0x1a86, usbProductId: 0x7523 }, // CH340
  { usbVendorId: 0x1a86, usbProductId: 0x55d4 }, // CH343
  { usbVendorId: 0x0403, usbProductId: 0x6001 }, // FT232
];

/** Where the firmware image starts (0x10000 holds the OTA data). */
const APP_OFFSET = 0x20000;
const APP_DESC_OFFSET = 32;
const TABLE_OFFSET = 0x8000;

const COMPATIBLE_CHIPS = ["ESP32-S3"];

export interface PortEntry {
  index: number;
  label: string;
  port: SerialPort;
}

export function portLabelOf(port: SerialPort): string {
  const info = port.getInfo();
  const vid = info.usbVendorId?.toString(16).padStart(4, "0") ?? "????";
  const pid = info.usbProductId?.toString(16).padStart(4, "0") ?? "????";
  return `USB ${vid}:${pid}`;
}

function isPort(port: SerialPort, id: typeof NATIVE_PORT): boolean {
  const info = port.getInfo();
  return info.usbVendorId === id.usbVendorId && info.usbProductId === id.usbProductId;
}

/** The device has come back under another name, which the browser has to be allowed to use. */
export class PortChangedError extends Error {
  constructor() {
    super("The device has switched to its installation port.");
  }
}

export function serialSupported(): boolean {
  return typeof navigator !== "undefined" && "serial" in navigator && window.isSecureContext;
}

export class FlasherService {
  private transport: Transport | null = null;
  private loader: ESPLoader | null = null;
  private connecting = false;
  /** What the last connection found. */
  info: DeviceInfo | null = null;
  private logListeners = new Set<Listener>();
  private stateListeners = new Set<StateListener>();
  private logBuffer: LogEntry[] = [];

  onLog(l: Listener): () => void {
    this.logListeners.add(l);
    for (const e of this.logBuffer.slice(-300)) l(e);
    return () => this.logListeners.delete(l);
  }
  onState(l: StateListener): () => void {
    this.stateListeners.add(l);
    return () => this.stateListeners.delete(l);
  }

  private setState(s: string) {
    for (const l of this.stateListeners) l(s);
  }

  log(level: LogLevel, text: string) {
    const entry: LogEntry = { id: ++logId, time: ts(), level, text };
    this.logBuffer.push(entry);
    if (this.logBuffer.length > 500) this.logBuffer.shift();
    for (const l of this.logListeners) l(entry);
  }

  get connected(): boolean {
    return this.loader !== null;
  }

  /** Ports the browser already granted to this origin (no chooser needed). */
  async listPorts(): Promise<PortEntry[]> {
    if (!serialSupported()) return [];
    const ports = await navigator.serial.getPorts();
    return ports.map((port, index) => ({
      index,
      port,
      label: `${index + 1}: ${isPort(port, FLIPPER_PORT) ? "Flipper" : isPort(port, NATIVE_PORT) ? "ESP32-S3" : "USB"}, ${portLabelOf(port)}`,
    }));
  }

  private async pickPort(port?: SerialPort | null): Promise<SerialPort> {
    if (port) return port;
    if (!("serial" in navigator)) {
      throw new Error("Web Serial API is not supported by this browser. Use Chrome/Edge 89+ over HTTPS.");
    }
    try {
      return await navigator.serial.requestPort({ filters: PORT_FILTERS });
    } catch {
      throw new Error("Port access was denied or no device was selected. Allow the serial port in the browser dialog.");
    }
  }

  /**
   * Since 2.4.0-own.7 the device shows up as a Flipper Zero, so that qFlipper
   * finds it. Opening that port at 1200 baud and closing it makes the firmware
   * return to the USB-JTAG/Serial port, the only one that reaches the bootloader.
   */
  private async leaveFlipperMode(port: SerialPort): Promise<SerialPort> {
    this.log("info", "The device is in qFlipper mode, asking it for the serial port…");
    try {
      await port.open({ baudRate: RELEASE_BAUD });
      await port.setSignals({ dataTerminalReady: true });
      await new Promise((r) => setTimeout(r, 200));
      await port.setSignals({ dataTerminalReady: false });
      await port.close();
    } catch (e) {
      // It may be gone before the port is closed. That is fine, unless it never opened.
      const msg = e instanceof Error ? e.message : String(e);
      this.log("warn", msg);
      if (/open/i.test(msg) && !port.readable) {
        throw new Error("The port is in use. Close qFlipper and try again.");
      }
    }
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 300));
      const found = (await navigator.serial.getPorts()).find((p) => isPort(p, NATIVE_PORT));
      if (found) return found;
    }
    throw new PortChangedError();
  }

  /** Parse esp_app_desc_t, which follows the 32 bytes of image and segment headers. */
  private parseAppDesc(data: Uint8Array): { project: string | null; version: string | null } {
    if (data.length < APP_DESC_OFFSET + 80) return { project: null, version: null };
    data = data.subarray(APP_DESC_OFFSET);
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const magic = dv.getUint32(0, true);
    if (magic !== 0xabcd5432) return { project: null, version: null };
    const readStr = (off: number, len: number) => {
      let s = "";
      for (let i = 0; i < len; i++) {
        const c = data[off + i];
        if (c === 0) break;
        s += String.fromCharCode(c);
      }
      return s.trim();
    };
    // esp_app_desc_t: magic(4) secure_version(4) reserv1[8] version[32] project_name[32] ...
    return { version: readStr(16, 32) || null, project: readStr(48, 32) || null };
  }

  async connect(baudrate: number, port?: SerialPort | null): Promise<DeviceInfo> {
    if (this.connecting) {
      throw new Error("A connection attempt is already running. Wait for it to finish or reload the page.");
    }
    this.connecting = true;
    try {
      return await this.doConnect(baudrate, port);
    } finally {
      this.connecting = false;
    }
  }

  private async doConnect(baudrate: number, port?: SerialPort | null): Promise<DeviceInfo> {
    // Close any previous port so a failed attempt cannot block the next one.
    if (this.transport || this.loader) await this.cleanup();
    this.setState("connecting");
    this.log("info", "Requesting USB/Serial port access…");
    let chosen = await this.pickPort(port);
    if (isPort(chosen, FLIPPER_PORT)) chosen = await this.leaveFlipperMode(chosen);
    const portLabel = portLabelOf(chosen);
    this.log("info", `Port selected: ${portLabel}`);

    const transport = new Transport(chosen, true);
    this.transport = transport;
    const terminal = {
      clean: () => {},
      writeLine: (d: string) => this.log("debug", d),
      write: (d: string) => this.log("debug", d),
    };
    const loader = new ESPLoader({
      transport,
      baudrate,
      romBaudrate: 115200,
      terminal,
      debugLogging: false,
    });
    this.loader = loader;

    this.log("info", `Connecting to the bootloader (ROM 115200, then ${baudrate} baud)…`);
    let chipName: string;
    try {
      chipName = await loader.main("default_reset");
    } catch (e) {
      await this.cleanup();
      const msg = e instanceof Error ? e.message : String(e);
      if (/timeout|timed out|no serial data/i.test(msg)) {
        throw new Error(
          "The device does not answer.",
        );
      }
      throw new Error(`Connection failed: ${msg}`);
    }
    this.setState("connecting");
    this.log("success", `Chip detected: ${chipName}`);

    try {
      // Commands must run one by one: the serial link cannot serve parallel requests.
      const chip = loader.chip;
      const description = await chip.getChipDescription(loader);
      const mac = await chip.readMac(loader);
      let flashId = 0;
      try {
        flashId = await loader.readFlashId();
      } catch {
        /* keep 0 */
      }
      // The third byte of the JEDEC id is the size as a power of two.
      const flashSizeBytes = flashId ? 2 ** ((flashId >> 16) & 0xff) : 0;
      this.log("info", `MAC: ${mac} · Flash ID: 0x${flashId.toString(16)}`);

      // Read installed firmware descriptor from the app partition
      let installedProject: string | null = null;
      let installedVersion: string | null = null;
      try {
        const head = await loader.readFlash(APP_OFFSET, 256);
        const desc = this.parseAppDesc(head);
        installedProject = desc.project;
        installedVersion = desc.version;
        if (desc.project || desc.version) {
          this.log("info", `Installed firmware: ${desc.project ?? "?"} v${desc.version ?? "?"}`);
        } else {
          this.log("warn", "No app descriptor found: no valid firmware on the device, or it is erased.");
        }
      } catch (e) {
        this.log("warn", `Could not read the firmware descriptor: ${e instanceof Error ? e.message : e}`);
      }

      const compatible = COMPATIBLE_CHIPS.some((c) => chipName.toUpperCase().includes(c));
      if (!compatible) {
        throw new Error(
          `Detected chip ${chipName}, but this firmware is for ${COMPATIBLE_CHIPS.join(", ")}. Connection closed to protect the device.`,
        );
      }

      const board = await this.identify(loader, installedProject, flashSizeBytes);
      this.log("info", `Flash: ${flashSizeBytes / 1048576} MB. Board: ${board ?? "not known"}`);

      this.setState("connected");
      this.log("success", "Device connected and ready to flash.");
      return (this.info = {
        chipName,
        chipDescription: description,
        mac,
        flashId,
        flashSizeBytes,
        installedProject,
        installedVersion,
        portLabel,
        compatible,
        board,
      });
    } catch (e) {
      await this.cleanup();
      this.setState("disconnected");
      throw e;
    }
  }

  /**
   * The chip is the same on every board, so the board is told by what is in its
   * flash: each firmware of ours has its own partition table. Only the StickS3
   * has 8 MB.
   */
  private async identify(loader: ESPLoader, project: string | null, flashSize: number): Promise<string | null> {
    if (flashSize === 8 * 1024 * 1024) return "m5stick-s3";
    if (project !== "furi_esp32") return null;
    try {
      const table = await loader.readFlash(TABLE_OFFSET, 0xc00);
      const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
      let own = false;
      for (let at = 0; at + 32 <= table.length && view.getUint16(at, true) === 0x50aa; at += 32) {
        const name = new TextDecoder().decode(table.subarray(at + 12, at + 28)).replace(/\0.*$/, "");
        if (name === "storage") own = true;
      }
      if (!own) return "t-embed-cc1101";
      const record = await loader.readFlash(Number(BOARD_CONFIG_OFFSET), 16);
      return new TextDecoder().decode(record.subarray(0, 4)) === "TFSC" ? "custom" : "t-display-s3";
    } catch {
      return null;
    }
  }

  /**
   * Real flash: writes every verified artifact to its offset via esptool-js
   * writeFlash (which verifies each image with an MD5 read-back from the chip).
   */
  async flash(
    files: { file: FlashFile; data: Uint8Array }[],
    opts: { eraseAll: boolean; baudrate: number; flashMB: 8 | 16; onProgress: (fileIndex: number, written: number, total: number) => void },
  ): Promise<void> {
    if (!this.loader || !this.transport) throw new Error("No active connection");
    const loader = this.loader;
    this.setState("flashing");

    if (opts.baudrate !== (this.loader as unknown as { baudrate: number }).baudrate) {
      this.log("info", `Switching baud rate to ${opts.baudrate}…`);
      await loader.changeBaud();
    }

    const sorted = [...files].sort((a, b) => parseInt(a.file.offset, 16) - parseInt(b.file.offset, 16));
    const fileArray = sorted.map((f) => ({ data: f.data, address: parseInt(f.file.offset, 16) }));

    for (const f of sorted) {
      this.log("info", `Image ${f.file.name} -> offset ${f.file.offset} (${f.data.length} bytes)`);
    }

    this.log("info", `Writing ${fileArray.length} images to flash (DIO, 80MHz, ${opts.flashMB}MB)…`);
    await loader.writeFlash({
      fileArray,
      flashMode: "dio",
      flashFreq: "80m",
      flashSize: `${opts.flashMB}MB`,
      eraseAll: opts.eraseAll,
      compress: true,
      reportProgress: (fileIndex, written, total) => opts.onProgress(fileIndex, written, total),
    });
    this.log("success", "Write complete. esptool verified the MD5 of every image by reading it back from the chip.");

    this.setState("verifying");
    this.log("info", "Reading the app descriptor again to confirm the version…");
    try {
      const head = await loader.readFlash(APP_OFFSET, 256);
      const desc = this.parseAppDesc(head);
      if (desc.version) this.log("success", `Now on device: ${desc.project ?? "?"} v${desc.version}`);
    } catch {
      this.log("warn", "Descriptor read-back failed (the device may have rebooted already).");
    }

    this.log("info", "Hard reset…");
    await loader.after("hard_reset");
    this.setState("connected");
    this.log("success", "Done. The device rebooted with the new firmware.");
    await this.cleanup();
  }

  /**
   * Whether the storage partition already holds a file system made by the
   * firmware. Its last sector is the wear levelling header, with the partition
   * size as the second word.
   */
  async hasStorage(partition: { offset: number; size: number }): Promise<boolean> {
    if (!this.loader) throw new Error("Not connected");
    const head = await this.loader.readFlash(partition.offset + partition.size - 0x1000, 16);
    return new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(4, true) === partition.size;
  }

  async readInstalledVersion(): Promise<{ project: string | null; version: string | null }> {
    if (!this.loader) throw new Error("Not connected");
    const head = await this.loader.readFlash(APP_OFFSET, 256);
    return this.parseAppDesc(head);
  }

  async disconnect(): Promise<void> {
    this.log("info", "Disconnecting…");
    await this.cleanup();
    this.setState("disconnected");
    this.log("info", "Disconnected.");
  }

  /** Release the transport without logging (used to switch modes). */
  async release(): Promise<void> {
    await this.cleanup();
  }

  private async cleanup() {
    try {
      await this.transport?.disconnect();
    } catch {
      /* port may already be gone */
    }
    this.transport = null;
    this.loader = null;
  }
}

export const flasher = new FlasherService();
