import * as THREE from "three";
import { label, MONO, Rig, solid, type Device } from "./rig";

const W = 48;
const H = 24;
/** Centre of the display and of the M5 button, along the long side. */
const SCREEN_X = -6.9;
const KEY_X = 13.8;

function rounded<T extends THREE.Path>(path: T, x: number, y: number, w: number, h: number, r: number): T {
  path.moveTo(x - w / 2 + r, y - h / 2);
  path.lineTo(x + w / 2 - r, y - h / 2);
  path.quadraticCurveTo(x + w / 2, y - h / 2, x + w / 2, y - h / 2 + r);
  path.lineTo(x + w / 2, y + h / 2 - r);
  path.quadraticCurveTo(x + w / 2, y + h / 2, x + w / 2 - r, y + h / 2);
  path.lineTo(x - w / 2 + r, y + h / 2);
  path.quadraticCurveTo(x - w / 2, y + h / 2, x - w / 2, y + h / 2 - r);
  path.lineTo(x - w / 2, y - h / 2 + r);
  path.quadraticCurveTo(x - w / 2, y - h / 2, x - w / 2 + r, y - h / 2);
  return path;
}

/**
 * M5Stack StickS3, 48 x 24 x 15 mm, drawn after the maker's size and photos. It
 * lies on its side as the firmware turns the picture: the M5 button on the right,
 * KEY2 on the top edge, the socket for hats on the left.
 */
export function buildStick(screen: THREE.Texture): Device {
  const rig = new Rig({
    center: new THREE.Vector3(0, 0, 0),
    layers: { front: -30, display: -17, board: -2, battery: 12, back: 22 },
    middle: -3,
    anchors: {
      screen: { layer: "display", at: [SCREEN_X, 0, -6.4] },
      buttons: { layer: "front", at: [KEY_X, 0, -8] },
      infrared: { layer: "board", at: [-20.5, 6.5, -3.4] },
      esp32: { layer: "board", at: [4, 0, -2.6] },
      power: { layer: "battery", at: [2, 0, 3] },
      pins: { layer: "board", at: [-20.5, 0, 2.6] },
    },
  });
  const shell = solid("#47494c", 0.72);
  const black = solid("#0c0d0f", 0.5);
  const pcb = solid("#17191c", 0.45);
  const chip = solid("#0f1013", 0.3);
  const metal = solid("#c3c7cc", 0.3, 1);
  const gold = solid("#e0b25c", 0.28, 1);
  const blue = solid("#0a8fe0", 0.4);
  const white = solid("#e9e7e0", 0.55);

  const plate = (layer: "front" | "back", holes: THREE.Path[], depth: number, z: number, bevel = 0) => {
    const shape = rounded(new THREE.Shape(), 0, 0, W - bevel * 2, H - bevel * 2, 2.6);
    shape.holes.push(...holes);
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: depth - bevel * 2,
      bevelEnabled: bevel > 0,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 3,
      curveSegments: 10,
    });
    return rig.add(layer, new THREE.Mesh(geometry, shell), 0, 0, z + bevel);
  };
  const cavity = () => rounded(new THREE.Path(), 0, 0, W - 3, H - 3, 1.6);

  // Front: a frame with a window and the blue button, then the side walls.
  plate("front", [rounded(new THREE.Path(), SCREEN_X, 0, 25.6, 15.7, 0.6), rounded(new THREE.Path(), KEY_X, 0, 3.4, 12.2, 1.2)], 1.6, -7.5, 0.5);
  plate("front", [cavity()], 6, -5.95);
  const key = rig.block("front", blue, [2.5, 11.3, 2.4], [KEY_X, 0, -7.1], 1.1);
  const side = rig.block("front", shell, [10, 1.6, 6], [0, -11.7, -2.6], 0.7); // KEY2
  rig.block("front", black, [10.6, 0.5, 6.6], [0, -11.8, -2.6], 0.2);
  const power = rig.block("front", shell, [4, 1.5, 6.4], [15.7, 11.7, -2.6], 0.6);
  rig.block("front", black, [4.5, 0.5, 6.9], [15.7, 11.8, -2.6], 0.2);
  // KEY1 is down, hold for OK; KEY2 is up, hold for Back.
  rig.touch.push([key, "down"], [side, "up"], [power, "back"]);
  const plaque = label(21, 5, (c) => {
    c.fillStyle = "#0a8fe0";
    c.fillRect(13.6, 0, 7.4, 5);
    c.fillStyle = "#eceef0";
    c.font = `500 3.2px ${MONO}`;
    c.fillText("STICK", 2.6, 3.65);
    c.font = `800 3.4px ${MONO}`;
    c.fillText("S3", 15.2, 3.7);
  });
  plaque.rotation.set(-Math.PI / 2, 0, 0); // on the lower edge, read from below
  rig.add("front", plaque, 0, 12.03, -3.3);

  // Display.
  rig.block("display", solid("#b9c0c5", 0.35, 0.6), [29, 17.6, 1.4], [SCREEN_X + 0.6, 0, -5], 0.3);
  rig.block("display", solid("#050506", 0.08), [26.6, 16.6, 0.7], [SCREEN_X, 0, -6.1], 0.15);
  const picture = new THREE.Mesh(
    new THREE.PlaneGeometry(24.9, 14),
    new THREE.MeshBasicMaterial({ map: screen, toneMapped: false }),
  );
  picture.rotation.x = Math.PI;
  rig.add("display", picture, SCREEN_X, 0, -6.47);
  rig.touch.push([picture, "ok"]);
  rig.block("display", solid("#b5722c", 0.5), [5, 9, 0.2], [10, 0, -4.6], 0.05); // ribbon

  // Board: the module with its antenna, codec, power chip, infrared, sockets.
  rig.block("board", pcb, [44, 20.4, 1], [0, 0, -1.4], 0.3);
  rig.block("board", chip, [7, 7, 1], [4, 0, -2.4], 0.15);
  rig.block("board", chip, [3, 3, 0.8], [-6, 5, -2.3], 0.1);
  rig.block("board", chip, [3.4, 3.4, 0.8], [-6, -4.6, -2.3], 0.1);
  rig.block("board", chip, [2.5, 3, 0.8], [11.6, -6, -2.3], 0.1);
  rig.block("board", metal, [6, 3.2, 1.6], [13.8, 0, -2.6], 0.3); // switch under the button
  for (let i = 0; i < 9; i++) rig.block("board", solid("#a58f72", 0.5), [1, 0.6, 0.5], [-1.6 + (i % 3) * 1.7, 6 + Math.floor(i / 3) * 1.2, -2.1], 0.08);
  for (let i = 0; i < 5; i++) rig.block("board", gold, [0.35, 2.2, 0.08], [17.4 + i * 0.8, 7 + (i % 2) * 1.4, -1.94], 0.03);
  rig.block("board", solid("#e8eef2", 0.1), [2.4, 2, 1.8], [-21, 6.5, -3], 0.8); // infrared LED
  rig.block("board", solid("#17080c", 0.2), [2.4, 2.4, 2], [-21, 3.2, -3], 0.5); // and its receiver
  for (const y of [-6.6, -5, -3.4]) rig.block("front", black, [0.4, 0.8, 1.9], [-23.95, y, -4.4], 0.15); // the speaker
  rig.block("board", black, [7, 20.4, 5.2], [-20.4, 0, 2.2], 0.2); // hat socket
  for (let i = 0; i < 16; i++)
    rig.block("board", solid("#000000", 0.9), [0.2, 1.1, 1.1], [-23.95, -8.9 + (i % 8) * 2.54, 0.95 + Math.floor(i / 8) * 2.54], 0.05);
  rig.block("board", metal, [7, 9, 3.2], [20.7, 0, -3.1], 1.4); // USB-C
  rig.block("board", black, [0.4, 7.4, 1.4], [24.1, 0, -3.1], 0.15);
  rig.block("board", white, [6.4, 10, 5], [20.6, 0, 2.4], 0.3); // Grove
  rig.block("board", black, [0.4, 7.6, 2.8], [23.7, 0, 2.3], 0.2);
  for (let i = 0; i < 4; i++) rig.block("board", gold, [0.6, 0.5, 0.5], [23.75, -3 + i * 2, 2.3], 0.05);
  rig.add("board", label(6.4, 4, (c) => {
    c.fillStyle = "#8b8f94";
    c.font = `600 1.25px ${MONO}`;
    c.fillText("ESP32-S3", 0.2, 1.6);
    c.fillText("PICO-1", 0.2, 3.2);
  }), 4, 0, -2.92).rotation.set(Math.PI, 0, 0); // printed on the front

  // Battery.
  rig.block("battery", solid("#8d9399", 0.38, 0.5), [27, 17, 3.6], [-1.6, 0, 2.2], 0.8);
  rig.add("battery", label(22, 6, (c) => {
    c.fillStyle = "#23262a";
    c.font = `600 2.4px ${MONO}`;
    c.fillText("3.7V 250mAh", 2, 3.8);
  }), -1.6, 0, 4.04);

  // Back with the pins printed on it.
  plate("back", [cavity()], 4.6, 0.1);
  plate("back", [], 1.6, 4.4, 0.4);
  const pins = ["G5", "G4", "G6", "G7", "G43", "G44", "G2", "G3"];
  const colors = ["#e05a3c", "#3f9b57", "#e0b42c", "#6d62c9", "#0a8fe0", "#3f9b57", "#c93d82", "#e05a3c"];
  const sticker = label(35, 20.6, (c) => {
    c.fillStyle = "#e6e7e8";
    c.fillRect(0, 0, 35, 20.6);
    c.save();
    c.translate(0, 20.6);
    c.rotate(-Math.PI / 2);
    c.textAlign = "center";
    pins.forEach((pin, i) => {
      c.fillStyle = colors[i];
      c.fillRect(0.3 + i * 2.5, 32.3, 2.3, 2.3);
      c.fillStyle = "#fff";
      c.font = `700 0.95px ${MONO}`;
      c.fillText(pin, 1.45 + i * 2.5, 33.8);
    });
    c.restore();
    c.fillStyle = "#16181a";
    c.font = `800 3px ${MONO}`;
    c.fillText("STICK S3", 3, 6);
    c.font = `500 1.5px ${MONO}`;
    ["ESP32-S3-PICO-1", "8 MB flash, 8 MB PSRAM", "IR  G46, G42", "Grove  G9, G10"].forEach((line, i) => c.fillText(line, 3, 9.6 + i * 2.6));
  });
  rig.add("back", sticker, -5.4, 0, 6.02);
  for (const y of [-9, 9]) {
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.5, 24), metal);
    screw.rotation.x = Math.PI / 2;
    rig.add("back", screw, 20.6, y, 6);
  }
  return rig.device(screen);
}
