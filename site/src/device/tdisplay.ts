import * as THREE from "three";
import modelUrl from "../assets/tdisplay.glb?url";
import { label, MONO, picture, Rig, solid, type Device } from "./rig";

/*
 * LilyGO T-Display S3 with its plastic frame; the USB socket is on the left, as
 * the firmware turns the picture. Board, frame and glass are LilyGO's CAD file,
 * the picture, the LCD module behind the glass and the prints are added here.
 */
export async function loadTDisplay(screen: THREE.Texture): Promise<Device> {
  const rig = new Rig({
    center: new THREE.Vector3(0, 0, -2),
    layers: { display: -30, shell: -12, board: 12 },
    middle: -6,
    anchors: {
      screen: { layer: "display", at: [2, -6, -6.5] },
      buttons: { layer: "board", at: [-27.8, -8.8, -3.6] },
      esp32: { layer: "board", at: [12, 0, 0.8] },
      flash: { layer: "board", at: [-4.2, 0, 2] },
      board: { layer: "board", at: [0, 0, 0] },
      pins: { layer: "board", at: [8, -11.4, 0] },
    },
  });
  const pcb = solid("#1f2825", 0.5);
  const chip = solid("#0f1013", 0.35);
  const meshes = await rig.load(modelUrl, {
    glass: ["display", solid("#050506", 0.1)],
    shell: ["shell", solid("#26292d", 0.5)],
    pcb_board: ["board", pcb],
    pcb_metal: ["board", solid("#c3c7cc", 0.3, 1)],
    pcb_chip: ["board", chip],
    pcb_passive: ["board", solid("#a58f72", 0.5)],
    pcb_button: ["board", solid("#d5d8db", 0.4, 0.4)],
    pcb_connector: ["board", solid("#d9d4c7", 0.55)],
  });
  rig.touch.push(
    [rig.add("display", picture(screen, 43), 3.2, 0, -6.46), "ok"],
    [meshes.pcb_button, (at) => (at.y < 0 ? "up" : "down")], // BOOT on top, KEY below
  );
  rig.block("display", solid("#b9c0c5", 0.35, 0.6), [47, 24.4, 1.4], [1.6, 0, -4.1], 0.3);

  // Gold rings of the two pin rows, on both sides of the board.
  const gold = solid("#e0b25c", 0.28, 1);
  const ring = new THREE.RingGeometry(0.8, 1.15, 28);
  const behind = gold.clone();
  behind.side = THREE.BackSide;
  for (let i = 0; i < 12; i++) {
    for (const y of [-11.43, 11.43]) {
      rig.add("board", new THREE.Mesh(ring, gold), -5.95 + i * 2.54, y, 0.02);
      rig.add("board", new THREE.Mesh(ring, behind), -5.95 + i * 2.54, y, -1.22);
    }
  }
  rig.add("board", label(6.6, 2.4, (c) => {
    c.fillStyle = "#8b8f94";
    c.font = `600 1.25px ${MONO}`;
    c.fillText("ESP32-S3", 0.35, 1.6);
  }), 12, 0, 0.84);
  return rig.device(screen);
}
