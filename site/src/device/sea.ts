import * as THREE from "three";
import { FUR, HAT, HAT_FUR, HAT_RED } from "../splash/hat";

/*
 * The boot picture of the firmware as a place: a sea of dots at night, a sun that
 * is the lit display, and the dolphin of the logo made of dots. It has a camera of
 * its own inside the shaders, so it stays put while the device turns, and it is
 * opaque, so the clear case bends it.
 */
const RINGS = 8;
const JUMP_S = 2.6;
const PAUSE_S = 5.5;
/** The dolphin of src/components/Logo.tsx. */
const DOLPHIN =
  "M4 12C7 12 10 13 12 15C18 11 24 9 29 9C30 5 33 2 38 1C37 4 37 7 39 10C46 12 51 15 54 19C57 20 60 21 62 23C62 25 60 26 57 26C52 27 46 27 41 26C33 24 24 22 16 22C15 25 13 28 9 30C9 27 9 24 8 21C5 19 3 16 4 12Z";

const COMMON = `
  uniform vec2 view;        // aspect, pixels of the window height
  uniform vec3 sun;         // x, y of its middle and its radius, in heights of the window / 2
  uniform float time, lit, horizon;
  uniform vec3 color;
  uniform vec3 rings[${RINGS}];  // x, z, when
  const float F = 1.7;
  vec3 place(vec3 p) { return vec3(F * p.x / p.z, horizon + F * (p.y - 1.0) / p.z, p.z); }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float swell(vec2 p) {
    float h = 0.075 * sin(p.x * 1.1 + time * 0.9) + 0.06 * sin(p.y * 1.7 - time * 1.2 + p.x * 0.5)
      + 0.035 * sin(p.x * 3.1 - p.y * 2.3 + time * 1.9);
    for (int i = 0; i < ${RINGS}; i++) {
      float age = time - rings[i].z;
      if (age < 0.0 || age > 6.0) continue;
      float d = distance(p, rings[i].xy) - age * 2.2;
      h += 0.3 * exp(-d * d * 5.0) * exp(-age * 0.8) * cos(d * 7.0);
    }
    return h;
  }`;

const DOT = `
  varying vec3 tint;
  void main() {
    if (length(gl_PointCoord - 0.5) > 0.5) discard;
    gl_FragColor = vec4(tint, 1.0);
    #include <colorspace_fragment>
  }`;

/** Dots spread over a shape of the logo, with how deep inside it they are. */
function dotsIn(shapePath: string, count: number) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.setTransform(4, 0, 0, 4, 0, 0);
  const path = new Path2D(shapePath);
  ctx.fillStyle = "#fff";
  ctx.fill(path);
  const shape = ctx.getImageData(0, 0, size, size).data;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && shape[((y | 0) * size + (x | 0)) * 4 + 3] > 128;
  const at: number[] = [];
  while (at.length < count * 3) {
    const x = Math.random() * size;
    const y = Math.random() * 130;
    if (!inside(x, y)) continue;
    let depth = 0;
    while (depth < 26 && inside(x + depth, y) && inside(x - depth, y) && inside(x, y + depth) && inside(x, y - depth)) depth += 2;
    at.push((x - 132) / 232, (66 - y) / 232, depth / 26);
  }
  return new Float32Array(at);
}

export class Sea {
  readonly group = new THREE.Group();
  private uniforms = {
    view: { value: new THREE.Vector2(1.6, 900) },
    sun: { value: new THREE.Vector3(0, 0.2, 0.6) },
    horizon: { value: -0.2 },
    time: { value: 0 },
    lit: { value: 1 },
    fill: { value: 1 },
    color: { value: new THREE.Color("#ff8200") },
    pointer: { value: new THREE.Vector3(0, 5, 0) },
    rings: { value: Array.from({ length: RINGS }, () => new THREE.Vector3(0, 0, -100)) },
    jump: { value: new THREE.Vector4(0, -5, 0, 1) }, // x, y, angle, scale
    splash: { value: Array.from({ length: 2 }, () => new THREE.Vector2(0, -100)) },
    ratio: { value: 1 },
  };
  private next = 0;
  private leapAt = 1.2;
  private landed = true;
  private festive: THREE.Object3D[] = [];
  /** Snow, and a hat on the dolphin. */
  christmas = false;

  constructor(small: boolean, private still: boolean) {
    const { uniforms } = this;
    const add = (object: THREE.Mesh | THREE.Points, order: number) => {
      object.frustumCulled = false;
      object.renderOrder = order;
      this.group.add(object);
    };

    // The sun: dots that run together towards the top. While something is installed it fills up.
    add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.ShaderMaterial({
          uniforms,
          depthWrite: false,
          vertexShader: `varying vec2 at; uniform vec2 view;
            void main() { at = position.xy * vec2(view.x, 1.0); gl_Position = vec4(position.xy, 0.9998, 1.0); }`,
          fragmentShader: `varying vec2 at; uniform float fill; ${COMMON}
            void main() {
              if (at.y < horizon - 0.075) discard;
              float grid = 84.0;
              vec2 q = mat2(0.7071, -0.7071, 0.7071, 0.7071) * at * grid;
              vec2 cell = (floor(q) + 0.5) / grid;
              vec2 middle = mat2(0.7071, 0.7071, -0.7071, 0.7071) * cell;
              float d = distance(middle, sun.xy);
              float up = clamp((middle.y - horizon) / (sun.y + sun.z - horizon), 0.0, 1.0);
              float radius = mix(0.12, 0.95, smoothstep(0.0, 0.75, up));
              radius *= 1.0 - smoothstep(sun.z - 0.012, sun.z + 0.004, d);
              float away = exp(-max(0.0, d - sun.z) * 4.5);
              radius = max(radius, 0.17 * step(sun.z, d)) * lit;
              float edge = fwidth(q.x);
              float dotted = 1.0 - smoothstep(radius - edge, radius + edge, length(fract(q) - 0.5));
              if (dotted < 0.02 || radius < 0.03) discard;
              float on = step(up, fill);
              gl_FragColor = vec4(mix(vec3(0.00304), color * mix(0.10, 1.0, on) * (d > sun.z ? 0.6 * away : 1.0), dotted), 1.0);
              #include <colorspace_fragment>
            }`,
        }),
      ),
      -9,
    );

    // The sea, dense towards the horizon.
    const columns = small ? 130 : 250;
    const rows = small ? 80 : 120;
    const grid = new Float32Array(columns * rows * 3);
    for (let r = 0, i = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        grid[i++] = (c + (r % 2) * 0.5) / (columns - 1) - 0.5;
        grid[i++] = r / (rows - 1);
        grid[i++] = Math.random();
      }
    }
    const points = (data: Float32Array, vertexShader: string, order: number, extra = {}) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(data, 3));
      add(new THREE.Points(geometry, new THREE.ShaderMaterial({ uniforms: { ...uniforms, ...extra }, vertexShader, fragmentShader: DOT })), order);
      return this.group.children.at(-1)!;
    };
    points(
      grid,
      `varying vec3 tint; uniform vec3 pointer; uniform float ratio; ${COMMON}
      void main() {
        float z = 1.25 + 24.0 * pow(position.y, 2.4);
        float x = position.x * (2.0 * view.x * z / F + 1.5);
        float h = swell(vec2(x, z));
        float near = distance(vec2(x, z), pointer.xy);
        h += 0.22 * pointer.z * exp(-near * near * 1.4);
        vec3 p = place(vec3(x, h, z));
        // what the sun lays on the water
        float path = exp(-pow((p.x - sun.x) / (sun.z * (0.55 + 0.5 * hash(vec2(floor(z * 9.0), 1.0)))), 2.0) * 1.6);
        float spark = step(0.55, hash(vec2(position.z, floor(time * 3.0 + position.z * 9.0))));
        float crest = smoothstep(-0.02, 0.26, h);
        float light = 0.10 + 0.55 * crest + path * (0.28 + 0.6 * spark);
        light *= mix(1.0, 0.45, smoothstep(6.0, 24.0, z) * (1.0 - path));
        tint = color * light * light * 1.5;
        float size = view.y * (0.0135 / z + 0.0011) * (0.75 + 1.1 * crest + 0.4 * path);
        gl_PointSize = max(1.2, size * ratio) * step(0.02, lit);
        gl_Position = vec4(p.x / view.x, p.y - (1.0 - lit) * 1.2, z < 2.1 ? -0.5 : 0.9990 + min(z, 25.0) * 0.00002, 1.0);
      }`,
      -8,
    );

    // The dolphin, black in front of the sun and lit everywhere else.
    points(
      dotsIn(DOLPHIN, small ? 6000 : 16000),
      `varying vec3 tint; uniform vec4 jump; uniform float ratio; ${COMMON}
      void main() {
        vec2 q = position.xy;
        q.y += 0.035 * sin(time * 9.0) * smoothstep(0.0, -0.5, q.x); // the tail beats
        float c = cos(jump.z), s = sin(jump.z);
        vec3 world = vec3(jump.xy + mat2(c, s, -s, c) * q * 3.9 * jump.w, 6.5);
        vec3 p = place(world);
        bool dark = distance(p.xy, sun.xy) < sun.z;
        float back = smoothstep(-0.12, 0.2, position.y);
        float rim = 1.0 - position.z;
        tint = dark ? vec3(0.002) + color * 0.10 * rim * back : color * (0.10 + 0.75 * rim * back + 0.16 * back);
        gl_PointSize = view.y * 0.0054 * ratio * jump.w * (world.y < swell(world.xz) ? 0.0 : 1.0) * step(0.02, lit);
        gl_Position = vec4(p.x / view.x, p.y, 0.9985, 1.0);
      }`,
      -7,
    );

    // Christmas: its hat, and snow in front of the sun.
    for (const [path, count, color, order] of [
      [HAT, 2400, HAT_RED, -6.9],
      [FUR, 1500, HAT_FUR, -6.8],
    ] as const) {
      this.festive.push(
        points(
          dotsIn(path, small ? count / 2 : count),
          `varying vec3 tint; uniform vec3 cloth; uniform vec4 jump; uniform float ratio; ${COMMON}
          void main() {
            float c = cos(jump.z), s = sin(jump.z);
            vec3 world = vec3(jump.xy + mat2(c, s, -s, c) * position.xy * 3.9 * jump.w, 6.5);
            vec3 p = place(world);
            tint = cloth * (0.55 + 0.45 * smoothstep(0.1, 0.25, position.y) + 0.15 * position.z);
            gl_PointSize = view.y * 0.0054 * ratio * jump.w * (world.y < swell(world.xz) ? 0.0 : 1.0) * step(0.02, lit);
            gl_Position = vec4(p.x / view.x, p.y, 0.9985, 1.0);
          }`,
          order,
          { cloth: { value: new THREE.Color(color) } },
        ),
      );
    }
    this.festive.push(
      points(
        new Float32Array((small ? 260 : 700) * 3).map(() => Math.random()),
        `varying vec3 tint; uniform float ratio; ${COMMON}
        void main() {
          float near = position.z * position.z; // few are close
          float fall = fract(position.y + time * (0.025 + 0.06 * near));
          float turn = position.x * 40.0 + time * (0.5 + near);
          vec2 p = vec2((position.x * 2.2 - 1.1) * view.x + 0.05 * sin(turn), 1.05 - 2.1 * fall);
          tint = vec3(0.92, 0.95, 1.0) * (0.28 + 0.72 * near);
          gl_PointSize = view.y * (0.0028 + 0.0085 * near) * ratio * lit;
          gl_Position = vec4(p.x / view.x, p.y, 0.9983, 1.0);
        }`,
        -5,
      ),
    );

    // Spray where it leaves the water and where it comes down.
    const drops = new Float32Array(900 * 3).map(() => Math.random());
    points(
      drops,
      `varying vec3 tint; uniform vec2 splash[2]; uniform vec4 jump; uniform float ratio; ${COMMON}
      void main() {
        vec2 from = position.x < 0.5 ? splash[0] : splash[1];
        float age = time - from.y;
        float turn = fract(position.x * 7919.0) * 6.2832;
        float power = 0.35 + position.y;
        float y = (3.4 * power * age - 4.2 * age * age) * jump.w;
        float out_ = (0.25 + position.z) * age * 1.5 * jump.w;
        vec3 p = place(vec3(from.x + cos(turn) * out_, y, 6.4 + sin(turn) * out_));
        tint = distance(p.xy, sun.xy) < sun.z ? vec3(0.003) : color * 0.8;
        gl_PointSize = view.y * 0.0052 * ratio * jump.w * (y < 0.0 || age < 0.0 ? 0.0 : 1.0) * (0.5 + position.z) * step(0.02, lit);
        gl_Position = vec4(p.x / view.x, p.y, 0.9984, 1.0);
      }`,
      -6,
    );
  }

  private ripple(x: number, z: number, seconds: number) {
    this.uniforms.rings.value[this.next].set(x, z, seconds);
    this.next = (this.next + 1) % RINGS;
  }

  /** Waves go out from the device. */
  ring(seconds: number) {
    this.ripple(0, 3.2, seconds);
  }

  /** Where the dolphin is, for tools that take its picture. */
  get dolphin() {
    return this.uniforms.jump.value;
  }

  /** The next leap begins now, unless one is under way. */
  leap(seconds: number) {
    if (seconds < this.leapAt) this.leapAt = seconds;
  }

  /** In CSS pixels: the window and the middle of the device. */
  resize(w: number, h: number, y: number, ratio: number) {
    const u = this.uniforms;
    const aspect = w / h;
    u.view.value.set(aspect, h);
    u.ratio.value = ratio;
    const middle = 1 - (2 * y) / h;
    const radius = Math.min(0.66, aspect * 0.78);
    u.horizon.value = middle - 0.2;
    u.sun.value.set(0, middle + 0.2, radius);
    u.jump.value.w = Math.min(1, Math.max(0.42, aspect / 1.5));
  }

  /** `x`, `y` is the pointer, 0 to 1 over the window; `fill` is how much of the sun is lit. */
  update(seconds: number, lit: number, color: string, x: number, y: number, power: number, fill: number) {
    const u = this.uniforms;
    this.group.visible = lit > 0.01;
    if (!this.group.visible) return;
    for (const object of this.festive) object.visible = this.christmas;
    u.time.value = this.still ? 3 : seconds;
    u.lit.value = lit;
    u.fill.value = fill;
    u.color.value.set(color);
    // where the pointer touches the water
    const below = u.horizon.value - (1 - 2 * y);
    const z = below > 0.06 ? Math.min(20, 1.7 / below) : 50;
    u.pointer.value.set((((x * 2 - 1) * u.view.value.x) / 1.7) * z, z, power);

    const { jump, splash } = u;
    const scale = jump.value.w;
    const half = 3.6 * scale;
    if (this.still) {
      jump.value.set(-1.9 * scale, 2.4 + 1.5 * scale, 0.25, scale);
      return;
    }
    if (this.leapAt < 2 && seconds > 4) this.leapAt = seconds + 1.6; // the page has just opened
    const t = (seconds - this.leapAt) / JUMP_S;
    if (t < 0) return void (jump.value.y = -9);
    if (this.landed) {
      this.landed = false;
      splash.value[0].set(-half, seconds + 0.1);
      this.ripple(-half, 6.5, seconds);
    }
    const way = t * 2 - 1;
    const top = 3 + 1.7 * scale; // clear of the device on a narrow window too
    jump.value.set(way * half * 1.12, top * (1 - way * way) - 0.5, Math.atan2(-2 * way * top, half * 1.12) * 0.72 + 0.04, scale);
    if (t < 1) return;
    this.landed = true;
    splash.value[1].set(half, seconds);
    this.ripple(half, 6.5, seconds);
    this.leapAt = seconds + PAUSE_S;
  }

  dispose() {
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      (mesh.material as THREE.Material | undefined)?.dispose();
    });
  }
}
