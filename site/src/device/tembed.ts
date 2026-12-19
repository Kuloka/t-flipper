import * as THREE from "three";
import modelUrl from "../assets/tembed.glb?url";
import { AMBER, clear, glow, label, MONO, picture, RED, Rig, solid, type Device } from "./rig";

/*
 * LilyGO T-Embed CC1101 Plus with the transparent case; the wheel is at x = 28.
 *
 * Case, wheel, keys and main board are LilyGO's CAD files. The display, battery,
 * NFC antenna, CC1101 and nRF24 boards are not in them and are built here after
 * photos of the device.
 */
const WHEEL_X = 28;

export async function loadTEmbed(screen: THREE.Texture, small: boolean): Promise<Device> {
  const rig = new Rig({
    center: new THREE.Vector3(-1.5, 0, 11.4),
    layers: { wheel: -64, cover: -44, display: -27, board: -10, cc1101: 8, battery: 23, nrf24: 38, body: 54, lid: 76, plate: 88 },
    middle: 12,
    anchors: {
      board: { layer: "board", at: [2, 0, 3] },
      case: { layer: "body", at: [-1.5, 0, 10] },
      wheel: { layer: "wheel", at: [28, 0, -5] },
      esp32: { layer: "board", at: [-20.8, 3.6, 6.6] },
      cc1101: { layer: "cc1101", at: [-27, -8.5, 14] },
      nfc: { layer: "body", at: [-43, 11, 10] },
      nrf24: { layer: "nrf24", at: [-1, 0, 18.5] },
    },
  });

  const metal = solid("#c3c7cc", 0.3, 1);
  const gold = solid("#e0b25c", 0.28, 1);
  const chip = solid("#15161a", 0.42);
  const pcb = solid("#16211c", 0.5);
  const passive = solid("#a58f72", 0.5);

  const meshes = await rig.load(modelUrl, {
    body: ["body", clear(0.09, 1.2)],
    cover: ["cover", clear(0.06, 0.8)],
    lid: ["lid", clear(0.1, 1)],
    plate: ["plate", solid("#141517", 0.62)],
    insert: ["body", gold],
    wheel: ["wheel", clear(0.05, 1)],
    knob: ["wheel", clear(0.05, 1)],
    wheelbase: ["cover", clear(0.08, 0.8)],
    keys: ["body", solid("#ff6a00", 0.4)],
    pcb_board: ["board", pcb],
    pcb_passive: ["board", passive],
    pcb_metal: ["board", metal],
    pcb_chip: ["board", chip],
    pcb_led: ["board", solid("#8a7a62", 0.45)],
    pcb_gold: ["board", gold],
    pcb_connector: ["board", solid("#d9d4c7", 0.55)],
  });
  const picked = (mesh: THREE.Object3D, key: "ok" | "back") => rig.touch.push([mesh, key]);
  const spinner = rig.add("wheel", new THREE.Group(), WHEEL_X);
  for (const mesh of [meshes.wheel, meshes.knob]) {
    mesh.position.x = -WHEEL_X;
    spinner.add(mesh);
  }

  picked(spinner, "ok");
  picked(meshes.keys, "back");

  // Display: the glass fills the window of the cover, the module lies behind it.
  const glass = solid("#050506", 0.12);
  rig.block("display", glass, [43.6, 23.6, 1.6], [-11.6, 0, -0.9], 0.4);
  rig.block("display", solid("#0d0e10", 0.35), [50, 27, 1.5], [-12.4, 0, 0.7], 0.3);
  rig.block("display", solid("#dfe9ee", 0.4), [3, 26, 0.9], [-38.6, 0, 0.8], 0.1);
  rig.block("display", solid("#57a7d8", 0.4), [0.8, 26, 1], [-39.4, 0, 0.75], 0.1);
  picked(rig.add("display", picture(screen, 43), -11.6, 0, -1.72), "ok");

  // CC1101 board on the 8-pin header of the main board.
  rig.block("cc1101", pcb, [30, 15, 1], [-23, -8.6, 12.7], 0.2);
  rig.block("cc1101", chip, [4.2, 4.2, 0.9], [-27, -8.5, 13.6], 0.1);
  rig.block("cc1101", metal, [5, 3.2, 1.1], [-19.5, -5, 13.7], 0.4);
  rig.block("cc1101", gold, [2.6, 2.6, 1.2], [-35.2, -12.6, 13.7], 0.2);
  for (let i = 0; i < 12; i++) {
    rig.block("cc1101", passive, [1.1, 0.6, 0.5], [-34 + (i % 6) * 1.9, i < 6 ? -4.2 : -14, 13.4], 0.08);
  }
  rig.add("cc1101", label(9, 2, (c) => {
    c.fillStyle = "#d8dcd8";
    c.font = `600 1.7px ${MONO}`;
    c.fillText("CC1101", 0.2, 1.6);
  }), -16, -13, 13.22);

  rig.add("board", label(16, 9, (c) => {
    c.fillStyle = "#3b3f44";
    c.font = `600 2.5px ${MONO}`;
    c.fillText("ESP32-S3", 0.4, 3);
    c.font = `500 1.5px ${MONO}`;
    c.fillText("WROOM-1U N16R8", 0.4, 5.8);
  }), -20.8, 3.6, 6.64);

  rig.block("battery", solid("#c9ccd0", 0.34, 0.75), [45, 28, 5.8], [14.5, 0, 12.4], 1.8);
  rig.block("battery", solid("#d9a441", 0.5), [3, 25, 1.2], [-8.9, 0, 12.4], 0.2);
  rig.add("battery", label(26, 8, (c) => {
    c.fillStyle = "#33363a";
    c.font = `600 2.6px ${MONO}`;
    c.fillText("3.7V 1300mAh", 1, 3.4);
    c.font = `500 1.7px ${MONO}`;
    c.fillText("Li-Po  + -", 1, 6.2);
  }), 20, 0, 15.36);

  // Rear board with the nRF24 module.
  rig.block("nrf24", solid("#0c0d0f", 0.45), [36, 28, 0.8], [-1, 0, 16.6], 0.3);
  rig.block("nrf24", pcb, [22, 15, 0.9], [-1, 0, 17.5], 0.2);
  rig.block("nrf24", chip, [4, 4, 0.8], [-3, 0.5, 18.3], 0.1);
  rig.block("nrf24", chip, [3, 3, 0.8], [3.4, 1, 18.3], 0.1);
  rig.block("nrf24", metal, [3.4, 2.4, 0.9], [-4, -5, 18.3], 0.3);
  rig.block("nrf24", gold, [2.6, 2.6, 1.3], [7.6, -4.6, 18.4], 0.2);
  for (let i = 0; i < 8; i++) rig.block("nrf24", gold, [1.6, 0.9, 0.2], [-10.6, -5.6 + i * 1.6, 18], 0.05);
  for (let i = 0; i < 9; i++) {
    rig.block("nrf24", passive, [1, 0.6, 0.5], [-7 + (i % 5) * 2.6, i < 5 ? 5.4 : -2.6, 18.1], 0.08);
  }
  for (const y of [-11.6, 11.6]) {
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.9, 32), metal);
    screw.rotation.x = Math.PI / 2;
    rig.add("nrf24", screw, -1, y, 17.4);
  }
  rig.add("nrf24", label(18, 3, (c) => {
    c.fillStyle = "#c9cdd2";
    c.font = `500 1.9px ${MONO}`;
    c.fillText("T-Embed-FPC", 0.5, 2);
  }), 8, 10.6, 17.03);
  const lead = new THREE.CatmullRomCurve3(
    [[7.6, -4.6, 19.2], [11, -9, 19.4], [4, -13, 18.8], [-12, -12.4, 18.4]].map((p) => new THREE.Vector3(...(p as [number, number, number]))),
  );
  rig.add("nrf24", new THREE.Mesh(new THREE.TubeGeometry(lead, 40, 0.45, 10), solid("#0a0a0b", 0.5)), 0, 0, 0);

  // NFC antenna: a copper loop on a flexible strip around the display end.
  const around = (t: number, r: number) => {
    const straight = 20;
    const arc = Math.PI * r;
    const d = t * (2 * straight + arc);
    if (d < straight) return [-31 + straight - d, r];
    if (d > straight + arc) return [-31 + d - straight - arc, -r];
    const a = Math.PI / 2 + (d - straight) / r;
    return [-31 + Math.cos(a) * r, Math.sin(a) * r];
  };
  const strip = new THREE.BufferGeometry();
  const N = 96;
  const pos: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= N; i++) {
    const [x, y] = around(i / N, 17.1);
    pos.push(x, y, 5.2, x, y, 15);
    if (i < N) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  strip.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  strip.setIndex(index);
  strip.computeVertexNormals();
  rig.add("body", new THREE.Mesh(strip, new THREE.MeshStandardMaterial({ color: "#2a1509", roughness: 0.4, side: THREE.DoubleSide })), 0, 0, 0);
  const copper = solid("#e07a3c", 0.3, 0.9);
  for (let turn = 0; turn < 4; turn++) {
    const inset = turn * 0.018;
    const low = 5.9 + turn * 1.05;
    const high = 14.3 - turn * 1.05;
    const path: THREE.Vector3[] = [];
    const steps = 80;
    for (let i = 0; i <= steps; i++) {
      const [x, y] = around(0.02 + inset + (i / steps) * (0.96 - 2 * inset), 17.22);
      path.push(new THREE.Vector3(x, y, low));
    }
    for (let i = steps; i >= 0; i--) {
      const [x, y] = around(0.02 + inset + (i / steps) * (0.96 - 2 * inset), 17.22);
      path.push(new THREE.Vector3(x, y, high));
    }
    const curve = new THREE.CatmullRomCurve3(path, true, "catmullrom", 0.05);
    rig.add("body", new THREE.Mesh(new THREE.TubeGeometry(curve, small ? 260 : 420, 0.2, 6, true), copper), 0, 0, 0);
  }

  // Magnets that hold the lid.
  const magnet = new THREE.CylinderGeometry(3, 3, 1.6, 40);
  for (const [x, y] of [[-34, -11], [-34, 11], [31, -11], [31, 11]]) {
    const mesh = new THREE.Mesh(magnet, metal);
    mesh.rotation.x = Math.PI / 2;
    rig.add("body", mesh, x, y, 18.6);
  }

  // The 8 LEDs around the encoder.
  const halo = glow();
  const lamps = Array.from({ length: 8 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 4;
    const x = WHEEL_X + Math.cos(a) * 13.2;
    const y = Math.sin(a) * 13.2;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.85, 20), new THREE.MeshBasicMaterial());
    dot.rotation.x = Math.PI;
    rig.add("board", dot, x, y, 1.12);
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true }),
    );
    sprite.scale.setScalar(15);
    rig.add("board", sprite, x, y, 0.6);
    return { dot: dot.material as THREE.MeshBasicMaterial, halo: sprite.material };
  });
  const spill = new THREE.PointLight(AMBER, 0, 60, 1.6);
  rig.add("board", spill, WHEEL_X, 0, -1);

  const off = new THREE.Color("#3a3733");
  return rig.device(screen, {
    turnWheel(angle) {
      spinner.rotation.z = angle;
    },
    leds(level, failed, facing) {
      const color = failed ? RED : AMBER;
      let sum = 0;
      lamps.forEach((lamp, i) => {
        const v = level(i);
        sum += v;
        lamp.dot.color.copy(off).lerp(color, v).multiplyScalar(1 + 1.6 * v);
        lamp.halo.color.copy(color);
        lamp.halo.opacity = v * facing * 0.85;
      });
      spill.color.copy(color);
      spill.intensity = sum * 26;
    },
  });
}
