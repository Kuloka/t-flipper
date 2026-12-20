import * as THREE from "three";

const RINGS = 6;

/**
 * A grid of dots behind the parts of the device: they grow under the pointer and
 * every key sends a ring. `on` 0 leaves it black, for the sea in front of it.
 */
export class Wall {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private next = 0;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      depthWrite: false,
      uniforms: {
        size: { value: new THREE.Vector2(1, 1) }, // of the window, in dots
        origin: { value: new THREE.Vector2() },
        pointer: { value: new THREE.Vector3(-99, -99, 0) },
        header: { value: 0 }, // its height, in dots
        time: { value: 0 },
        on: { value: 0 },
        color: { value: new THREE.Color() },
        dark: { value: new THREE.Color("#0a0a0a") },
        grey: { value: new THREE.Color("#4a4a4a") },
        rings: { value: Array(RINGS).fill(-100) },
      },
      vertexShader: `
        varying vec2 at;
        void main() {
          at = vec2(position.x + 1.0, 1.0 - position.y) * 0.5;
          gl_Position = vec4(position.xy, 0.9999, 1.0);
        }`,
      fragmentShader: `
        uniform vec2 size, origin;
        uniform vec3 pointer, color, dark, grey;
        uniform float header, time, on;
        uniform float rings[${RINGS}];
        varying vec2 at;
        void main() {
          vec2 p = at * size;
          vec2 cell = floor(p);
          float d = length(cell + 0.5 - origin);
          float light = exp(-pow(length(cell + 0.5 - pointer.xy) * 0.16, 2.0)) * pointer.z;
          for (int i = 0; i < ${RINGS}; i++) {
            float age = time - rings[i];
            light += exp(-pow((d - age * 46.0) * 0.28, 2.0)) * exp(-age * 1.1) * step(0.0, age);
          }
          light = min(light, 1.0);
          float quiet = smoothstep(header, header + 2.0, cell.y); // none behind the header
          float radius = (0.07 * quiet + light * 0.24) * on;
          float edge = fwidth(p.x) * 0.75;
          float dot = step(0.01, radius) * (1.0 - smoothstep(radius - edge, radius + edge, length(fract(p) - 0.5)));
          gl_FragColor = vec4(mix(dark, mix(grey, color, light), dot), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  ring(seconds: number) {
    this.material.uniforms.rings.value[this.next] = seconds;
    this.next = (this.next + 1) % RINGS;
  }

  /** In CSS pixels: the window and the middle of the device. */
  resize(w: number, h: number, x: number, y: number) {
    const u = this.material.uniforms;
    const dot = Math.max(9, h / 65);
    u.size.value.set(w / dot, h / dot);
    u.header.value = 52 / dot;
    u.origin.value.set(x / dot, y / dot);
  }

  /** `x`, `y` is the pointer, 0 to 1 over the window. */
  update(seconds: number, on: number, color: string, x: number, y: number, power: number) {
    const u = this.material.uniforms;
    u.time.value = seconds;
    u.on.value = on;
    u.color.value.set(color);
    u.pointer.value.set(x * u.size.value.x, y * u.size.value.y, power);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
