import * as THREE from "three";
import { dots } from "../splash/render";

const RINGS = 6;
const DARK = new THREE.Color("#0a0a0a");
const INK = new THREE.Color("#0a0a0a");
const GREY = new THREE.Color("#4a4a4a");
/** Font pixels of space between two copies of the running text. */
const GAP = 9;

/** The text as a texture, one texel for each pixel of the font. */
function ticker(text: string) {
  const lit = dots(text);
  const width = text.length * 6 + GAP;
  const data = new Uint8Array(width * 7);
  for (const { x, y } of lit) data[Math.round(y) * width + Math.round(x)] = 255;
  const map = new THREE.DataTexture(data, width, 7, THREE.RedFormat);
  map.wrapS = THREE.RepeatWrapping;
  map.needsUpdate = true;
  return { map, width };
}

/**
 * A display of dots as big as the window, behind the device: the name runs over it,
 * the dots grow under the pointer and every key sends a ring. It is opaque, so the
 * clear case of the device bends it. `lit` 1 is black on the colour, 0 is switched off.
 */
export class Wall {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private next = 0;

  constructor(private still: boolean) {
    const { map, width } = ticker("T-FLIPPER");
    this.material = new THREE.ShaderMaterial({
      depthWrite: false,
      uniforms: {
        map: { value: map },
        columns: { value: width },
        size: { value: new THREE.Vector2(1, 1) }, // of the window, in dots
        rows: { value: new THREE.Vector2(0, 1) }, // top of the text and the height of its pixel, in dots
        origin: { value: new THREE.Vector2() },
        pointer: { value: new THREE.Vector3(-99, -99, 0) },
        header: { value: 0 }, // its height, in dots
        shift: { value: 0 },
        time: { value: 0 },
        lit: { value: 1 },
        color: { value: new THREE.Color() },
        dark: { value: DARK },
        ink: { value: INK },
        grey: { value: GREY },
        rings: { value: Array(RINGS).fill(-100) },
      },
      vertexShader: `
        varying vec2 at;
        void main() {
          at = vec2(position.x + 1.0, 1.0 - position.y) * 0.5;
          gl_Position = vec4(position.xy, 0.9999, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D map;
        uniform vec2 size, rows, origin;
        uniform vec3 pointer, color, dark, ink, grey;
        uniform float columns, header, shift, time, lit;
        uniform float rings[${RINGS}];
        varying vec2 at;
        float text(vec2 cell) {
          vec2 p = vec2(cell.x, cell.y - rows.x) / rows.y;
          if (p.y < 0.0 || p.y >= 7.0) return 0.0;
          return texture2D(map, vec2((floor(p.x) + 0.5) / columns, (floor(p.y) + 0.5) / 7.0)).r;
        }
        void main() {
          vec2 p = at * size;
          vec2 cell = floor(p);
          // a dot does not move, it grows as the text comes over it
          float on = mix(text(cell + vec2(floor(shift), 0.0)), text(cell + vec2(floor(shift) + 1.0, 0.0)), fract(shift)) * lit;
          float d = length(cell + 0.5 - origin);
          float light = exp(-pow(length(cell + 0.5 - pointer.xy) * 0.16, 2.0)) * pointer.z;
          for (int i = 0; i < ${RINGS}; i++) {
            float age = time - rings[i];
            light += exp(-pow((d - age * 46.0) * 0.28, 2.0)) * exp(-age * 1.1) * step(0.0, age);
          }
          light = min(light, 1.0);
          float quiet = smoothstep(header, header + 2.0, cell.y); // none behind the header
          float radius = (0.07 + 0.025 * lit) * quiet + on * 0.37 + light * mix(0.24, 0.16, on);
          float edge = fwidth(p.x) * 0.75;
          float dot = step(0.01, radius) * (1.0 - smoothstep(radius - edge, radius + edge, length(fract(p) - 0.5)));
          vec3 back = mix(dark, color, lit);
          vec3 spot = mix(mix(grey, color, light), ink, lit);
          gl_FragColor = vec4(mix(back, spot, dot), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  ring(seconds: number) {
    this.material.uniforms.rings.value[this.next] = seconds;
    this.next = (this.next + 1) % RINGS;
  }

  /** In CSS pixels: the window, where the text goes, and the middle of the device. */
  resize(w: number, h: number, top: number, height: number, x: number, y: number) {
    const u = this.material.uniforms;
    const fold = Math.max(2, Math.min(4, Math.round(height / 7 / 15)));
    const dot = Math.max(5, height / 7 / fold);
    u.size.value.set(w / dot, h / dot);
    u.rows.value.set(Math.round(top / dot), fold);
    u.header.value = 52 / dot;
    u.origin.value.set(x / dot, y / dot);
  }

  /** `x`, `y` is the pointer, 0 to 1 over the window. */
  update(seconds: number, lit: number, color: string, x: number, y: number, power: number) {
    const u = this.material.uniforms;
    u.time.value = seconds;
    u.lit.value = lit;
    u.color.value.set(color);
    u.shift.value = this.still ? 0 : (seconds * 7) % (u.columns.value * u.rows.value.y);
    u.pointer.value.set(x * u.size.value.x, y * u.size.value.y, power);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.uniforms.map.value.dispose();
    this.material.dispose();
  }
}
