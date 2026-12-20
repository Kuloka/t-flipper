import type { Device } from "./device/rig";
import type * as THREE from "three";
import { landscape, type Panel } from "./services/boardConfig";

/** How the device stands in the picture. */
export interface Pose {
  yaw: number;
  pitch: number;
  /** mm that have to fit in the free part of the window */
  width: number;
  height: number;
  explode: number;
  /** layers that fly out of the picture, as first and last layer that stay */
  keep: [number, number];
  look?: string;
}

export interface Part {
  anchor: string;
  title: string;
  chip: string;
  text: string;
  pose: Pose;
}

export interface Board {
  id: string;
  name: string;
  /** How to get into the bootloader when the device does not answer. */
  boot: string;
  load(screen: THREE.Texture, small: boolean): Promise<Device>;
  /** Pixels of the display. */
  screen: { width: number; height: number };
  /** Home-made: the screen and the pins are the user's choice. */
  custom?: boolean;
  /** Whose files are installed, if not its own. */
  files?: string;
  /** 16 unless said otherwise. */
  flashMB?: 8;
  /** The firmware reads its screen from a record next to it. */
  readsScreen?: boolean;
  pose: Pose;
  parts: Part[];
  /** Grouped by the thing you touch. */
  controls: { part: string; keys: [string, string][] }[];
  /** Flash partition that stands in for the SD card, if the board has no slot. */
  storage?: { offset: number; size: number };
}

const ALL: [number, number] = [0, 99];
const STORAGE = { offset: 0x520000, size: 0xae0000 };

/** An ESP32-S3 with a screen of one's own. It runs the files of the T-Display S3. */
export function customBoard(panel: Panel): Board {
  const { width, height } = landscape(panel);
  const w = Math.max(58, panel.mm + 42);
  const h = Math.max(34, (panel.mm * height) / width + 10);
  return {
    id: "custom",
    name: "Other screen",
    files: "t-display-s3",
    custom: true,
    screen: { width, height },
    boot: "Unplug the board, hold its BOOT button while you plug the cable back in, then press Install again.",
    load: (screen) => import("./device/custom").then((m) => m.buildCustom(screen, panel)),
    pose: { yaw: 0.34, pitch: 0.24, width: w * 1.25, height: h * 1.3, explode: 0, keep: ALL },
    parts: [
      {
        anchor: "screen",
        title: "Display",
        chip: panel.name,
        text: "The size is not compiled in. The firmware reads it when it starts and scales the picture to fit.",
        pose: { yaw: -0.6, pitch: 0.3, width: w * 1.5, height: h * 1.7, explode: 1, keep: ALL },
      },
      {
        anchor: "buttons",
        title: "Buttons",
        chip: "Two or six",
        text: "Six buttons work like on a Flipper. With two, a click moves up and down, a hold is Back and OK.",
        pose: { yaw: 0.55, pitch: 0.3, width: w * 1.1, height: h * 1.3, explode: 0.3, keep: ALL },
      },
      {
        anchor: "esp32",
        title: "Module",
        chip: "ESP32-S3 N16R8",
        text: "It has to be an S3 with 16 MB of flash and 8 MB of octal PSRAM. Other ESP32 chips cannot run this.",
        pose: { yaw: 2.75, pitch: 0.4, width: w * 1.2, height: h * 1.5, explode: 0.7, keep: ALL },
      },
    ],
    controls: [
      {
        part: "Six buttons",
        keys: [
          ["Up, down, left, right", "Arrows"],
          ["OK, Back", "The same"],
          ["Hold", "Long press"],
        ],
      },
      {
        part: "Two buttons",
        keys: [
          ["Click", "Up and down"],
          ["Hold", "Back and OK"],
          ["Click both", "Switch to left, right"],
        ],
      },
    ],
    storage: STORAGE,
    readsScreen: true,
  };
}

export const BOARDS: Board[] = [
  {
    id: "t-embed-cc1101",
    name: "T-Embed",
    boot: "Unplug the device, press the wheel in and hold it while you plug the cable back in, then press Install again.",
    screen: { width: 320, height: 170 },
    load: (screen, small) => import("./device/tembed").then((m) => m.loadTEmbed(screen, small)),
    pose: { yaw: 0.3, pitch: 0.2, width: 118, height: 55, explode: 0, keep: ALL },
    parts: [
      {
        anchor: "wheel",
        title: "Wheel",
        chip: "Encoder, 8 LEDs",
        text: "Turn to scroll, press to select. It stands in for the five buttons of a Flipper.",
        pose: { yaw: -0.85, pitch: 0.24, width: 192, height: 104, explode: 1, keep: ALL },
      },
      {
        anchor: "nfc",
        title: "NFC",
        chip: "PN532",
        text: "Reads 13.56 MHz cards and tags. The antenna is the copper loop around the end of the case.",
        pose: { yaw: 2.38, pitch: 0.26, width: 162, height: 92, explode: 0.55, keep: [0, 7], look: "case" },
      },
      {
        anchor: "nrf24",
        title: "2.4 GHz",
        chip: "nRF24L01+",
        text: "Scans the band that wireless mice, keyboards and toys use. Only the Plus model has this module.",
        pose: { yaw: 2.73, pitch: 0.3, width: 130, height: 78, explode: 0.8, keep: [0, 6], look: "nrf24" },
      },
      {
        anchor: "cc1101",
        title: "Sub-GHz",
        chip: "CC1101",
        text: "Reads, saves and sends remote control signals at 315, 433, 868 and 915 MHz.",
        pose: { yaw: 2.68, pitch: 0.34, width: 130, height: 78, explode: 0.8, keep: [0, 4], look: "board" },
      },
      {
        anchor: "esp32",
        title: "Wi-Fi, Bluetooth",
        chip: "ESP32-S3",
        text: "Runs the whole system. The two radios do not fit in memory together, so the firmware switches between them.",
        pose: { yaw: 2.88, pitch: 0.42, width: 128, height: 76, explode: 0.8, keep: [0, 3], look: "board" },
      },
    ],
    controls: [
      {
        part: "Wheel",
        keys: [
          ["Turn", "Up, down"],
          ["Press", "OK"],
          ["Hold", "Long OK"],
          ["Hold and turn", "Left, right"],
        ],
      },
      { part: "Side key", keys: [["Press", "Back"]] },
    ],
  },
  {
    id: "t-display-s3",
    name: "T-Display S3",
    boot: "Unplug the board, hold the BOOT button while you plug the cable back in, then press Install again.",
    screen: { width: 320, height: 170 },
    load: (screen) => import("./device/tdisplay").then((m) => m.loadTDisplay(screen)),
    pose: { yaw: 0.34, pitch: 0.24, width: 80, height: 44, explode: 0, keep: ALL },
    parts: [
      {
        anchor: "screen",
        title: "Display",
        chip: "ST7789, 320 x 170",
        text: "1.9 inches, the same resolution as on the T-Embed, on a parallel bus. The touch version is found by itself.",
        pose: { yaw: -0.62, pitch: 0.3, width: 92, height: 60, explode: 1, keep: ALL },
      },
      {
        anchor: "buttons",
        title: "Two buttons",
        chip: "BOOT and KEY (GPIO 14)",
        text: "Click for up and down, hold for Back and OK, click both to switch to left and right.",
        pose: { yaw: 0.5, pitch: 0.3, width: 86, height: 48, explode: 0.5, keep: [2, 99], look: "board" },
      },
      {
        anchor: "esp32",
        title: "Wi-Fi, Bluetooth",
        chip: "ESP32-S3",
        text: "The same chip as in the T-Embed, so the wireless apps work without extra parts.",
        pose: { yaw: 2.75, pitch: 0.4, width: 82, height: 52, explode: 0.5, keep: ALL, look: "board" },
      },
      {
        anchor: "flash",
        title: "Storage",
        chip: "16 MB flash",
        text: "There is no SD slot. 11.4 MB of the flash hold themes, apps and everything you save.",
        pose: { yaw: 3.45, pitch: 0.4, width: 82, height: 52, explode: 0.5, keep: ALL, look: "board" },
      },
      {
        anchor: "pins",
        title: "Pins",
        chip: "For your own modules",
        text: "Sub-GHz, NFC and infrared are not on the board. Wire up a CC1101, a PN532 or an IR LED and they work.",
        pose: { yaw: 0.35, pitch: -0.5, width: 82, height: 50, explode: 0.5, keep: [2, 99], look: "board" },
      },
    ],
    controls: [
      {
        part: "BOOT",
        keys: [
          ["Click", "Up"],
          ["Hold", "Back"],
        ],
      },
      {
        part: "KEY",
        keys: [
          ["Click", "Down"],
          ["Hold", "OK"],
        ],
      },
      {
        part: "Both",
        keys: [
          ["Click", "Switch up, down to left, right"],
          ["Hold", "Long OK"],
        ],
      },
      {
        part: "Touch version",
        keys: [
          ["Edges", "Arrows"],
          ["Middle", "OK"],
          ["Top left corner", "Back"],
        ],
      },
    ],
    storage: STORAGE,
    readsScreen: true,
  },
  {
    id: "m5stick-s3",
    name: "StickS3",
    boot: "Hold the power button until the green light blinks, then press Install again.",
    flashMB: 8,
    screen: { width: 240, height: 135 },
    load: (screen) => import("./device/stick").then((m) => m.buildStick(screen)),
    pose: { yaw: 0.36, pitch: 0.26, width: 64, height: 35, explode: 0, keep: ALL },
    parts: [
      {
        anchor: "screen",
        title: "Display",
        chip: "ST7789, 240 x 135",
        text: "1.14 inches, the smallest screen so far. The picture is scaled to it, the letters stay even.",
        pose: { yaw: -0.62, pitch: 0.3, width: 92, height: 56, explode: 1, keep: ALL },
      },
      {
        anchor: "buttons",
        title: "Two buttons",
        chip: "KEY1 and KEY2",
        text: "The blue one is down, held it is OK. The one on the upper edge is up, held it is Back.",
        pose: { yaw: 0.5, pitch: 0.42, width: 78, height: 46, explode: 0.35, keep: ALL, look: "buttons" },
      },
      {
        anchor: "infrared",
        title: "Infrared",
        chip: "LED and receiver",
        text: "Both are built in. It learns a remote control and switches the TV without any extra parts.",
        pose: { yaw: 0.95, pitch: 0.3, width: 66, height: 40, explode: 0.6, keep: [2, 99], look: "infrared" },
      },
      {
        anchor: "esp32",
        title: "Wi-Fi, Bluetooth",
        chip: "ESP32-S3-PICO-1",
        text: "8 MB of flash and 8 MB of memory in one chip. 3.9 MB of the flash hold themes, apps and what you save.",
        pose: { yaw: -0.3, pitch: 0.36, width: 62, height: 40, explode: 0.6, keep: [2, 99], look: "esp32" },
      },
      {
        anchor: "power",
        title: "Battery",
        chip: "250 mAh",
        text: "A click on the power button turns it on, a double click off. The level shows in the menu.",
        pose: { yaw: 2.7, pitch: 0.36, width: 76, height: 46, explode: 1, keep: [0, 3], look: "power" },
      },
      {
        anchor: "pins",
        title: "Pins",
        chip: "Hat2 and Grove",
        text: "Sub-GHz and NFC are not inside. A CC1101 goes into the hat socket, a PN532 into the Grove socket.",
        pose: { yaw: 0.95, pitch: -0.34, width: 68, height: 42, explode: 0.6, keep: [2, 99], look: "pins" },
      },
    ],
    controls: [
      { part: "Blue button, KEY1", keys: [["Click", "Down"], ["Hold", "OK"]] },
      { part: "Side button, KEY2", keys: [["Click", "Up"], ["Hold", "Back"]] },
      { part: "Both", keys: [["Click", "Switch up, down to left, right"], ["Hold", "Long OK"]] },
    ],
    storage: { offset: 0x420000, size: 0x3e0000 },
  },
];
