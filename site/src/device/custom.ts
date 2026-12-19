import * as THREE from "three";
import type { Panel } from "../services/boardConfig";
import { landscape } from "../services/boardConfig";
import { label, MONO, Rig, solid, type Device } from "./rig";

/** A home-made board in mm: the chosen panel, six buttons and an ESP32-S3 on one PCB. */
export function buildCustom(screen: THREE.Texture, panel: Panel): Device {
  const { width, height } = landscape(panel);
  const w = panel.mm;
  const h = (w * height) / width;
  const pad = 22; // room for the buttons
  const board = { w: Math.max(58, w + 14 + pad + 6), h: Math.max(34, h + 10) };
  const left = -board.w / 2 + 7 + w / 2;
  const right = board.w / 2 - 4 - pad / 2;

  const rig = new Rig({
    center: new THREE.Vector3(0, 0, 0),
    layers: { display: -26, board: 0, chip: 22 },
    middle: 0,
    anchors: {
      screen: { layer: "display", at: [left, 0, -5] },
      buttons: { layer: "board", at: [right, 0, -3] },
      esp32: { layer: "chip", at: [0, 0, 5] },
    },
  });
  const pcb = solid("#1c4034", 0.45);
  const gold = solid("#e0b25c", 0.28, 1);
  const metal = solid("#c3c7cc", 0.3, 1);
  const black = solid("#0f1013", 0.4);

  rig.block("board", pcb, [board.w, board.h, 1.6], [0, 0, 0], 0.4);
  rig.block("display", solid("#16263a", 0.5), [w + 7, h + 6, 1.2], [left, 0, -2.6], 0.4);
  rig.block("display", solid("#050506", 0.1), [w + 2.4, h + 2.4, 1.6], [left, 0, -4], 0.4);
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: screen, toneMapped: false }));
  picture.rotation.x = Math.PI;
  rig.add("display", picture, left, 0, -4.86);
  rig.touch.push([picture, "ok"]);

  const button = (x: number, y: number, key: "up" | "down" | "left" | "right" | "ok" | "back") => {
    rig.block("board", metal, [5, 5, 1.6], [x, y, -1.6], 0.3);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1.8, 28), solid(key === "ok" ? "#ff8200" : "#1b1c1f", 0.4));
    cap.rotation.x = Math.PI / 2;
    rig.add("board", cap, x, y, -3);
    rig.touch.push([cap, key]);
  };
  button(right, -6.6, "up");
  button(right, 6.6, "down");
  button(right - 6.6, 0, "left");
  button(right + 6.6, 0, "right");
  button(right, 0, "ok");
  button(right + 6.6, 11.6, "back");

  // The module on the back: printed antenna, metal can.
  rig.block("chip", pcb, [25.5, 18, 0.8], [0, 0, 1.6], 0.2);
  rig.block("chip", metal, [18, 15.8, 2.2], [-2.6, 0, 3], 0.4);
  for (let i = 0; i < 5; i++) rig.block("chip", gold, [0.5, 2.4, 0.1], [8.2 + i * 0.9, -5.5 + (i % 2) * 2, 2.05], 0.03);
  for (let i = 0; i < 12; i++) {
    for (const y of [-8.6, 8.6]) rig.block("chip", gold, [0.9, 1, 0.9], [-10.6 + i * 1.27, y, 1.6], 0.05);
  }
  rig.add("chip", label(14, 6, (c) => {
    c.fillStyle = "#3b3f44";
    c.font = `600 2.1px ${MONO}`;
    c.fillText("ESP32-S3", 0.4, 2.4);
    c.font = `500 1.5px ${MONO}`;
    c.fillText("N16R8", 0.4, 5);
  }), -3, 0, 4.14);
  rig.block("board", metal, [7.4, 9, 3.2], [-board.w / 2 + 3, 0, 2.3], 1.4);
  const ring = new THREE.RingGeometry(0.5, 0.9, 20);
  const front = gold.clone();
  front.side = THREE.DoubleSide;
  const pins = Math.floor((board.w - 8) / 2.54);
  for (let i = 0; i < pins; i++) {
    const x = (i - (pins - 1) / 2) * 2.54;
    const y = board.h / 2 - 1.7;
    rig.add("board", new THREE.Mesh(ring, front), x, y, -0.83);
    rig.add("board", new THREE.Mesh(ring, front), x, y, 0.83);
    rig.block("board", black, [0.2, 0.2, 0.2], [x, y, 0], 0.05);
  }
  return rig.device(screen);
}
