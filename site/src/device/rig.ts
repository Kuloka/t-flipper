import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Key } from "../flipper/demo";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/*
 * What the device models share. Models are in mm: the front looks to -z and y
 * points down when the device is held.
 */
export const AMBER = new THREE.Color("#ff8200");
export const RED = new THREE.Color("#f0554a");
export const MONO = '"JetBrains Mono", "Cascadia Mono", Consolas, monospace';

export interface Device {
  /** Add this to the scene. The origin is the centre of the device. */
  root: THREE.Group;
  layerCount: number;
  /** `removed` says for each layer, front to back, how far it has left the picture. */
  explode(amount: number, removed: (layer: number) => number): void;
  /** Position of a named point in the coordinates of `root`. */
  anchor(name: string, out: THREE.Vector3): THREE.Vector3;
  /** The key under the pointer, if it points at one. */
  pick(ray: THREE.Raycaster): Key | null;
  turnWheel?(angle: number): void;
  /** Brightness 0..1 of each of the 8 LEDs, and how much the glow faces the viewer. */
  leds?(level: (i: number) => number, failed: boolean, facing: number): void;
  dispose(): void;
}

export const solid = (color: string, roughness: number, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

export const clear = (roughness: number, thickness: number) =>
  new THREE.MeshPhysicalMaterial({
    color: "#eef2f5",
    roughness,
    transmission: 0.9, // the rest scatters, real clear ABS is slightly milky
    thickness,
    ior: 1.42,
    attenuationColor: new THREE.Color("#c9d2da"),
    attenuationDistance: 14,
    specularIntensity: 1,
    envMapIntensity: 1.25,
  });

interface Options<L extends string> {
  center: THREE.Vector3;
  /** Layers of the exploded view, front to back, and how far each one travels along z. */
  layers: Record<L, number>;
  /** Centre of the exploded stack. */
  middle: number;
  /** Points the captions refer to. */
  anchors: Record<string, { layer: NoInfer<L>; at: [number, number, number] }>;
}

/** A device made of layers that can be pulled apart along z. */
export class Rig<L extends string> {
  readonly root = new THREE.Group();
  readonly layers = {} as Record<L, THREE.Group>;
  /** What can be pressed. A function chooses by the point that was hit, in model coordinates. */
  readonly touch: [THREE.Object3D, Key | ((at: THREE.Vector3) => Key)][] = [];
  private names: L[];
  private amount = 0;

  constructor(private o: Options<L>) {
    const frame = new THREE.Group();
    frame.rotation.x = Math.PI; // front to +z, up to +y
    frame.position.set(-o.center.x, o.center.y, o.center.z);
    this.root.add(frame);
    this.names = Object.keys(o.layers) as L[];
    for (const name of this.names) frame.add((this.layers[name] = new THREE.Group()));
  }

  add<T extends THREE.Object3D>(layer: L, object: T, x = 0, y = 0, z = 0): T {
    object.position.set(x, y, z);
    this.layers[layer].add(object);
    return object;
  }

  block(layer: L, material: THREE.Material, size: number[], at: number[], radius = 0.2) {
    const r = Math.min(radius, Math.min(...size) / 2.01);
    return this.add(layer, new THREE.Mesh(new RoundedBoxGeometry(size[0], size[1], size[2], 3, r), material), at[0], at[1], at[2]);
  }

  /** Puts the named meshes of a model file into layers; returns the meshes by name. */
  async load(url: string, parts: Record<string, [L, THREE.Material]>) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const meshes: Record<string, THREE.Mesh> = {};
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && parts[o.name]) meshes[o.name] = o as THREE.Mesh;
    });
    for (const [name, mesh] of Object.entries(meshes)) {
      (mesh.material as THREE.Material).dispose();
      mesh.material = parts[name][1];
      this.add(parts[name][0], mesh);
    }
    return meshes;
  }

  device(screen: THREE.Texture, extra: Partial<Device> = {}): Device {
    const { layers, middle, anchors, center } = this.o;
    return {
      root: this.root,
      layerCount: this.names.length,
      explode: (amount, removed) => {
        this.amount = amount;
        this.names.forEach((name, i) => {
          const gone = removed(i);
          this.layers[name].position.z = (layers[name] - middle) * amount + 420 * gone * gone;
          this.layers[name].visible = gone < 0.97;
        });
      },
      anchor: (name, out) => {
        const point = anchors[name];
        if (!point) return out.set(0, 0, 0); // the middle of the device
        const { layer, at } = point;
        const z = at[2] + (layers[layer] - middle) * this.amount;
        return out.set(at[0] - center.x, center.y - at[1], center.z - z);
      },
      pick: (ray) => {
        let best: [number, Key] | null = null;
        for (const [object, key] of this.touch) {
          const hit = ray.intersectObject(object, true)[0];
          if (!hit || (best && best[0] <= hit.distance)) continue;
          best = [hit.distance, typeof key === "string" ? key : key(object.worldToLocal(hit.point.clone()))];
        }
        return best && best[1];
      },
      dispose: () => {
        this.root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          mesh.geometry?.dispose();
          const material = mesh.material as THREE.MeshStandardMaterial | undefined;
          if (material && material.map !== screen) material.map?.dispose();
          material?.dispose();
        });
      },
      ...extra,
    };
  }
}

/** The picture of the display, seen from the front. */
export function picture(screen: THREE.Texture, width: number) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, width * (170 / 320)),
    new THREE.MeshBasicMaterial({ map: screen, toneMapped: false }),
  );
  mesh.rotation.x = Math.PI;
  return mesh;
}

/** Print on a part, seen from behind. */
export function label(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const scale = 16;
  const canvas = document.createElement("canvas");
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  draw(ctx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.7 }),
  );
  mesh.rotation.z = Math.PI; // y points down, text does not
  return mesh;
}

/** Soft round light. */
export function glow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.18, "rgba(255,255,255,.42)");
  g.addColorStop(0.5, "rgba(255,255,255,.09)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/** A dark studio with strip lights: clear plastic is only visible by what it reflects. */
export function studio(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x24272a);
  const lamp = (w: number, h: number, power: number, x: number, y: number, z: number, tint = 0xffffff) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    scene.add(mesh);
  };
  lamp(9, 3, 9, 0, 9, 1);
  lamp(1, 10, 10, -9, 1, 3);
  lamp(1, 10, 8, 9, 2, -2);
  lamp(7, 0.6, 7, 2, 4, 9);
  lamp(13, 7, 0.85, 3, 3, 10); // big and dim, behind the viewer: lifts the metal parts
  lamp(6, 2, 5, -2, 5, -9);
  lamp(10, 2, 1.2, 0, -9, 0, 0xffd9b0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.015).texture;
  pmrem.dispose();
  return texture;
}
