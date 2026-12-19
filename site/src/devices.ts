import type { Device } from "./device/rig";
import type * as THREE from "three";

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
  pose: Pose;
  parts: Part[];
  /** Grouped by the thing you touch. */
  controls: { part: string; keys: [string, string][] }[];
  /** Flash partition that stands in for the SD card, if the board has no slot. */
  storage?: { offset: number; size: number };
}

const ALL: [number, number] = [0, 99];

export const BOARDS: Board[] = [
  {
    id: "t-embed-cc1101",
    name: "T-Embed CC1101",
    boot: "Unplug the device, press the wheel in and hold it while you plug the cable back in, then press Install again.",
    load: (screen, small) => import("./device/tembed").then((m) => m.loadTEmbed(screen, small)),
    pose: { yaw: 0.3, pitch: 0.2, width: 112, height: 62, explode: 0, keep: ALL },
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
    load: (screen) => import("./device/tdisplay").then((m) => m.loadTDisplay(screen)),
    pose: { yaw: 0.34, pitch: 0.24, width: 80, height: 44, explode: 0, keep: ALL },
    parts: [
      {
        anchor: "screen",
        title: "Display",
        chip: "ST7789, 320 x 170",
        text: "1.9 inches, the same resolution as on the T-Embed, driven over a parallel bus.",
        pose: { yaw: -0.62, pitch: 0.3, width: 92, height: 60, explode: 1, keep: ALL },
      },
      {
        anchor: "buttons",
        title: "Two buttons",
        chip: "BOOT and KEY (GPIO 14)",
        text: "Clicks, holds and both together give all the keys of a Flipper. The list is under Controls.",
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
          ["Click", "Down"],
          ["Hold", "Up"],
        ],
      },
      {
        part: "KEY",
        keys: [
          ["Click", "OK"],
          ["Hold", "Back"],
        ],
      },
      {
        part: "Both",
        keys: [
          ["Hold BOOT, click KEY", "Right"],
          ["Hold KEY, click BOOT", "Left"],
          ["Hold both", "Long OK"],
        ],
      },
    ],
    storage: { offset: 0x520000, size: 0xae0000 },
  },
];
