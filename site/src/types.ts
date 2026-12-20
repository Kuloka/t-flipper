export type Channel = "stable" | "beta" | "development";

export interface FlashFile {
  name: string;
  /** Offset in flash memory, hex string like "0x0000" */
  offset: string;
  url: string;
  sha256: string;
  size: number;
  description?: string;
  /** Ready-made contents of the flash partition that replaces the SD card: overwrites what the user saved. */
  storage?: boolean;
}

export interface Release {
  version: string;
  /** Id from src/devices.ts */
  board: string;
  channel: Channel;
  date: string;
  notes: string[];
  /** true when binaries in this repo are placeholder artifacts (no bootable app) */
  placeholder?: boolean;
  hardware: string[];
  /** Optional URL (relative to releases/) of SD card files */
  sdcard?: string;
  sdcardSize?: number;
  files: FlashFile[];
}

export interface Manifest {
  project: string;
  codename: string;
  updated: string;
  releases: Release[];
}

export type ConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "flashing"
  | "verifying"
  | "error";

export interface DeviceInfo {
  chipName: string;
  chipDescription: string;
  mac: string;
  flashId: number;
  flashSizeBytes: number;
  /** Firmware version parsed from esp_app_desc, null if not readable */
  installedProject: string | null;
  installedVersion: string | null;
  portLabel: string;
  /** Id from src/devices.ts, when the contents of the flash tell the board. */
  board: string | null;
  compatible: boolean;
}

export type LogLevel = "info" | "success" | "warn" | "error" | "debug";

export interface LogEntry {
  id: number;
  time: string;
  level: LogLevel;
  text: string;
}

export interface FileProgress {
  name: string;
  offset: string;
  written: number;
  total: number;
}

export interface FlashState {
  phase: "idle" | "downloading" | "hashing" | "writing" | "verifying" | "resetting" | "done" | "failed";
  files: FileProgress[];
  currentFile: number;
  message: string;
  error?: string;
}
