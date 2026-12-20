import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import * as THREE from "three";
import type { Board, Pose } from "../devices";
import { lcdConsole } from "../flipper/console";
import { COLORS, world, type Key } from "../flipper/demo";
import { present } from "../flipper/lcd";
import { drawProgress, drawSplash, SCREEN_H, SCREEN_W, SPLASH_MS } from "../splash/render";
import { xmas } from "../xmas";
import { studio, type Device } from "./rig";
import { Sea } from "./sea";
import { Wall } from "./wall";

/** What the device display shows. */
export interface ScreenState {
  mode: "splash" | "progress" | "failed";
  version: string;
  value: string;
  label: string;
  fraction: number;
}

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const nearest = (from: number, to: number) => to + Math.round((from - to) / (2 * Math.PI)) * 2 * Math.PI;

const FOV = 22;
const SPLASH_HOLD_MS = 900;
/** The device comes apart and snaps together when it appears. */
const ASSEMBLE_MS = 1500;
/** The poster shows this much more than the pose asks for. */
export const POSTER_MARGIN = 1.2;
const KEYS: Record<string, Key> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "ok",
  " ": "ok",
  Backspace: "back",
};

interface Props {
  board: Board;
  screen: ScreenState;
  /** The first words under the device. */
  panel: RefObject<HTMLElement | null>;
  /** One child per part of the board: the device opens up as they scroll by. */
  steps: RefObject<HTMLElement | null>;
}

/** The device on the sea of its boot picture. Its display works, scrolling takes it apart. */
export default function Stage({ board, screen, panel, steps }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<SVGPolylineElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const [ready, setReady] = useState(false);
  const [seen, setSeen] = useState(false); // a model has been there, the poster is not needed any more
  const [open, setOpen] = useState(false);
  const posterRef = useRef<HTMLImageElement>(null);

  // The render loop reads these without being restarted.
  const live = useRef({ screen, board });
  live.current = { screen, board };

  useEffect(() => {
    const stage = stageRef.current!;
    // The sun goes down as the page scrolls to the parts.
    let lit = 1;
    const onScroll = () => {
      const below = steps.current?.getBoundingClientRect().top ?? 1e9;
      lit = clamp((below / window.innerHeight - 0.6) / 0.3);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch {
      return () => window.removeEventListener("scroll", onScroll); // no WebGL: the installer still works
    }
    const el = renderer.domElement;
    const small = window.matchMedia("(max-width: 900px)").matches;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    stage.prepend(el);

    const scene = new THREE.Scene();
    const environment = studio(renderer);
    scene.environment = environment;
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(-60, 90, 120);
    scene.add(key);
    const camera = new THREE.PerspectiveCamera(FOV, 1, 20, 2000);

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;

    const wall = new Wall();
    const sea = new Sea(small, still);
    scene.add(wall.mesh, sea.group);

    const pivot = new THREE.Group();
    const holder = new THREE.Group();
    pivot.add(holder);
    scene.add(pivot);

    let disposed = false;
    let device: Device | null = null;
    let shown: Board | null = null;
    let born = 0;
    let first = true; // it takes the place of its picture
    let snapped = false;
    let pose: Pose = { ...board.pose };
    let gone: number[] = [];
    const look = new THREE.Vector3();
    const target = new THREE.Vector3();
    const point = new THREE.Vector3();

    const load = (next: Board) => {
      shown = next;
      if (!next.custom) setReady(false);
      if (device) first = false;
      next.load(texture, small).then(
        (d) => {
          if (disposed || shown !== next) return d.dispose();
          if (device) {
            holder.remove(device.root);
            device.dispose();
          }
          device = d;
          canvas.width = next.screen.width;
          canvas.height = next.screen.height;
          texture.dispose(); // the size has changed
          holder.add(d.root);
          pose = { ...next.pose };
          gone = Array(d.layerCount).fill(0);
          look.set(0, 0, 0);
          if (!next.custom || !born) born = 0;
          setReady(true);
          setSeen(true);
        },
        (e) => console.error("Cannot load the device model", e),
      );
    };

    // Where the device goes: the part of the stage not covered by text.
    const area = () => ({ x: 0, y: 0, w: 1, h: 1 });
    const size = { w: 1, h: 1, hero: area(), part: area() };
    const place = area(); // moves between the two
    const resize = () => {
      const s = stage.getBoundingClientRect();
      const p = panel.current?.getBoundingClientRect();
      const wide = s.width > 900;
      const fit = (left: number, top: number, bottom: number) => ({
        x: (left + s.width) / 2 - s.width / 2,
        y: (top + bottom) / 2 - s.height / 2,
        w: s.width - left,
        h: Math.max(80, bottom - top),
      });
      const floor = p ? Math.min(s.height, p.top + window.scrollY) : s.height * 0.8;
      size.w = s.width || 1;
      size.h = s.height || 1;
      const top = 64 + (floor - 64) * 0.3; // the dolphin needs the sky
      size.hero = fit(0, top, floor);
      size.part = wide ? fit(Math.min(460, s.width * 0.4), 56, s.height - 40) : fit(0, 56, s.height * 0.56);
      Object.assign(posterRef.current!.style, { top: `${top}px`, height: `${size.hero.h}px` });
      wall.resize(size.w, size.h, size.w / 2, size.h / 2);
      sea.resize(size.w, size.h, size.h / 2 + size.hero.y, renderer.getPixelRatio());
      renderer.setSize(size.w, size.h, false);
      camera.aspect = size.w / size.h;
      if (!born) Object.assign(place, size.hero);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    if (panel.current) ro.observe(panel.current);
    resize();

    // Dragging turns the device, the pointer tilts it a little.
    let dragging = false;
    let dragYaw = 0;
    let dragPitch = 0;
    let velocity = 0;
    let tiltX = 0;
    let tiltY = 0;
    let moved = 0;
    const ray = new THREE.Raycaster();
    const keyAt = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width) * 2 - 1;
      const y = 1 - ((e.clientY - box.top) / box.height) * 2;
      ray.setFromCamera(new THREE.Vector2(x, y), camera);
      return pose.explode < 0.2 ? (device?.pick(ray) ?? null) : null;
    };
    const onDown = (e: PointerEvent) => {
      dragging = true;
      moved = 0;
      el.setPointerCapture(e.pointerId);
    };
    const onHover = (e: PointerEvent) => {
      if (!dragging) el.style.cursor = keyAt(e) ? "pointer" : "";
    };
    const onClick = (e: PointerEvent) => {
      const key = moved < 6 ? keyAt(e) : null;
      if (key) lcdConsole.press(key);
    };
    let signal = 0;
    let pointerX = 0.5;
    let pointerY = 0.5;
    const onMove = (e: PointerEvent) => {
      signal = Math.min(1, signal + Math.hypot(e.movementX, e.movementY) * 0.006);
      const box = stage.getBoundingClientRect();
      pointerX = (e.clientX - box.left) / box.width;
      pointerY = (e.clientY - box.top) / box.height;
      if (e.pointerType === "mouse" && !still) {
        tiltX = e.clientX / window.innerWidth - 0.5;
        tiltY = e.clientY / window.innerHeight - 0.5;
      }
      if (!dragging) return;
      moved += Math.abs(e.movementX) + Math.abs(e.movementY);
      velocity = e.movementX * 0.006;
      dragYaw += velocity;
      dragPitch = clamp(dragPitch + e.movementY * 0.004, -0.7, 0.7);
    };
    const onUp = () => (dragging = false);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onHover);
    el.addEventListener("pointerup", onClick);

    // Keys turn the wheel, push the device a little and send a ring over the sea.
    let wheel = 0;
    let wheelGoal = 0;
    let push = 0;
    let flash = -1e9;
    const offKey = lcdConsole.onKey((key) => {
      if (key === "down" || key === "right") wheelGoal += Math.PI / 8;
      else if (key === "up" || key === "left") wheelGoal -= Math.PI / 8;
      else push = key === "ok" ? 1 : -0.6;
      flash = performance.now();
      wall.ring(flash / 1000);
      sea.ring(flash / 1000);
      if (key === "ok") sea.leap(flash / 1000);
    });
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);

    const tilt = { x: 0, y: 0 };
    let lastDraw = -1000;
    let splashStart = -1;
    let splashAge = 0;
    let previous = 0;
    let frames = 0;
    let pace = 0.016;
    let slow: { pace: number; ratio: number } | null = null; // before the last step down
    let settled = false;

    // The boot pictures are made for 320 x 170, like in the firmware they are scaled to the display.
    const scaled = (draw: () => void) => {
      ctx.setTransform(canvas.width / SCREEN_W, 0, 0, canvas.height / SCREEN_H, 0, 0);
      draw();
      ctx.resetTransform();
    };

    const render = (now: number) => {
      const dt = Math.min(0.25, (now - previous) / 1000);
      previous = now;
      const { screen: s, board: wanted } = live.current;
      if (shown !== wanted) load(wanted);
      // Slow graphics card: draw fewer pixels. Long gaps are a page in the background.
      if (device && dt > 0.001 && dt < 0.2) {
        pace = mix(pace, dt, 0.04);
        if (++frames > 60 && !settled) {
          const ratio = renderer.getPixelRatio();
          if (slow && pace > slow.pace * 0.9) {
            // Fewer pixels were no faster: the display or the browser sets the pace.
            renderer.setPixelRatio(slow.ratio);
            settled = true;
            resize();
          } else if (pace > 0.026 && ratio > 0.75) {
            slow = { pace, ratio };
            renderer.setPixelRatio(Math.max(0.75, ratio * 0.8));
            resize();
          }
          frames = 0;
        }
      }
      const stageBox = stage.getBoundingClientRect();
      if (!device || stageBox.bottom < 0) return;

      // Which part has scrolled into view.
      let part: (typeof wanted.parts)[number] | null = null;
      let caption: DOMRect | null = null;
      const rows = steps.current?.children;
      for (let i = 0; rows && i < rows.length; i++) {
        const box = rows[i].getBoundingClientRect();
        if (box.top > stageBox.top + size.h * 0.5 || box.bottom < stageBox.top + size.h * 0.5) continue;
        part = wanted.parts[i] ?? null;
        caption = rows[i].firstElementChild!.getBoundingClientRect();
      }
      setOpen(Boolean(part));
      if (!born) {
        born = now;
        snapped = false;
        splashStart = -1;
      }

      signal *= Math.exp(-dt * 2.2);
      world.signal = signal;
      const color = COLORS[world.color][1];
      if (now - lastDraw >= 33) {
        lastDraw = now;
        if (s.mode === "splash") {
          if (splashStart < 0) splashStart = now;
          splashAge = now - splashStart;
          if (splashAge < SPLASH_MS + SPLASH_HOLD_MS && !still && !shown?.custom && !lcdConsole.guest) scaled(() => drawSplash(ctx, splashAge, s.version, xmas.on));
          else present(ctx, lcdConsole.frame(now, still), color);
        } else if (shown?.custom) {
          present(ctx, lcdConsole.frame(now, still), color);
        } else {
          splashStart = -1; // replay the boot animation once the install is over
          scaled(() => drawProgress(ctx, still ? 0 : now, s.value, s.label, s.fraction, s.mode === "failed"));
        }
        texture.needsUpdate = true;
      }

      // Glide to the pose of the chosen part.
      const goal = shown === wanted ? (part?.pose ?? wanted.pose) : pose;
      const step = still ? 1 : 1 - Math.exp(-dt * 4.2);
      for (const k of ["pitch", "width", "height", "explode"] as const) pose[k] = mix(pose[k], goal[k], step);
      pose.yaw = mix(pose.yaw, nearest(pose.yaw, goal.yaw), step);
      gone = gone.map((v, i) => mix(v, i < goal.keep[0] || i > goal.keep[1] ? 1 : 0, step));
      const age = still ? 1 : clamp((now - born) / ASSEMBLE_MS);
      const apart = part ? 0 : first ? Math.sin(Math.PI * Math.min(1, age ** 0.8)) ** 2 * 0.8 : (1 - age) ** 3;
      if (!snapped && age > 0.82) {
        snapped = true;
        if (!still) {
          push = 0.7;
          sea.ring(now / 1000);
        }
      }
      device.explode(Math.max(pose.explode, apart), (layer) => gone[layer]);
      wheel = mix(wheel, wheelGoal, Math.min(1, dt * 16));
      push *= Math.exp(-dt * 9);
      device.turnWheel?.(wheel + pose.explode * 2.4);
      if (goal.look) device.anchor(goal.look, target);
      else target.set(0, 0, 0);
      look.lerp(target, step);
      holder.position.copy(look).multiplyScalar(-1);

      const enter = still || first ? 1 : 1 - (1 - clamp((now - born) / 1300)) ** 4;
      if (!dragging) {
        velocity *= Math.exp(-dt * 4);
        dragYaw = (dragYaw + velocity) * Math.exp(-dt * 0.9);
        dragPitch *= Math.exp(-dt * 1.4);
      }
      tilt.x = mix(tilt.x, tiltX, Math.min(1, dt * 4));
      tilt.y = mix(tilt.y, tiltY, Math.min(1, dt * 4));
      const sway = still || part ? 0 : Math.sin((now - born) * 0.00045) * 0.1;
      const afloat = still || part ? 0 : 1;
      const yaw = pose.yaw + dragYaw + tilt.x * 0.16 + sway + (1 - enter) * 0.9;
      pivot.position.z = -push * 3;
      pivot.rotation.set(pose.pitch + dragPitch + tilt.y * 0.1 + afloat * Math.sin(now * 0.0011) * 0.035, yaw, afloat * Math.sin(now * 0.0008) * 0.03, "XYZ");
      pivot.position.y = afloat * Math.sin(now * 0.0013) * 1.2;

      // LEDs: a light runs round during the boot animation, then they breathe.
      const breathe = 0.5 + (still ? 0 : 0.14 * Math.sin(now * 0.0016));
      const run = splashAge / 950;
      device.leds?.(
        (n) => {
          if (s.mode === "failed") return 0.9;
          if (s.mode === "progress") return clamp(s.fraction * 8 - n, 0.06, 1);
          if (run >= 1.4) {
            const lit = Math.exp(-(now - flash) * 0.004);
            const turn = ((wheel / (2 * Math.PI)) * 8 + 800) % 8; // a light follows the wheel
            const near = Math.min(Math.abs(turn - n), 8 - Math.abs(turn - n));
            return clamp(breathe + lit * clamp(1.6 - near) * 0.9);
          }
          const behind = run * 8 - n;
          return behind < 0 ? 0.04 : mix(1, breathe, clamp(behind / 3));
        },
        s.mode === "failed",
        clamp(Math.cos(yaw) * 2.5),
      );

      const perMm = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
      const zoom = mix(1.25, 1, enter) + apart * 0.35;
      const { w, h } = size;
      const aim = part ? size.part : size.hero;
      for (const k of ["x", "y", "w", "h"] as const) place[k] = mix(place[k], aim[k], step);
      const distance = Math.max((pose.height * h) / place.h, (pose.width * h) / place.w) / perMm;
      camera.position.set(0, 0, distance * zoom);
      camera.setViewOffset(w, h, -place.x, -place.y, w, h);
      camera.updateProjectionMatrix();
      const power = still ? 0 : signal;
      wall.update(now / 1000, 1 - lit, color, pointerX, pointerY, power);
      sea.christmas = xmas.on;
      sea.update(now / 1000, lit, color, pointerX, pointerY, power, s.mode === "splash" ? 1 : s.fraction);
      renderer.render(scene, camera);

      // Line from the caption to the part.
      const line = lineRef.current;
      if (line && part && caption && shown === wanted) {
        device.anchor(part.anchor, point).applyMatrix4(device.root.matrixWorld).project(camera);
        const px = ((point.x + 1) / 2) * w;
        const py = ((1 - point.y) / 2) * h;
        const y = caption.top - stageBox.top;
        const x = caption.left - stageBox.left;
        const end = caption.right - stageBox.left;
        const bend = clamp(px - Math.abs(y - py) * 0.5, end, w);
        line.setAttribute("points", w > 900 ? `${x},${y} ${bend},${y} ${px},${py}` : `${px},${y} ${px},${py}`);
        dotRef.current?.setAttribute("cx", String(px));
        dotRef.current?.setAttribute("cy", String(py));
      }
    };
    renderer.setAnimationLoop(render);

    // For tools/posters.py: the device alone, as it stands when the page opens or, with `half`, from the front.
    if (import.meta.env.DEV)
      Object.assign(window, {
        sea,
        poster: (width: number, half?: [number, number], exposure = 1.1) => {
          const goal = half ? { pitch: 0, yaw: 0, width: half[0] * 2, height: half[1] * 2 } : live.current.board.pose;
          const fov = half ? 3 : FOV; // nearly no perspective, so that keys and screen can be laid over it
          const perMm = 2 * Math.tan(THREE.MathUtils.degToRad(fov / 2));
          camera.fov = fov;
          const height = Math.round((width * goal.height) / goal.width);
          renderer.setPixelRatio(1);
          renderer.setSize(width, height, false);
          wall.mesh.visible = sea.group.visible = false;
          pivot.position.y = 0;
          renderer.toneMappingExposure = exposure;
          device?.leds?.(() => 0.25, false, 1);
          pivot.rotation.set(goal.pitch, goal.yaw, 0, "XYZ");
          pivot.position.z = 0;
          holder.position.set(0, 0, 0);
          device?.explode(0, () => 0);
          camera.aspect = width / height;
          camera.clearViewOffset();
          camera.position.set(0, 0, (goal.height * (half ? 1 : POSTER_MARGIN)) / perMm);
          camera.updateProjectionMatrix();
          scaled(() => drawSplash(ctx, 0, ""));
          texture.needsUpdate = true;
          const copy = document.createElement("canvas");
          copy.width = width;
          copy.height = height;
          const paper = copy.getContext("2d", { willReadFrequently: true })!;
          const shot = (ground: string) => {
            scene.background = new THREE.Color(ground);
            renderer.render(scene, camera);
            paper.drawImage(el, 0, 0);
            return paper.getImageData(0, 0, width, height);
          };
          const black = shot("#000000");
          if (half) shot("#0a0a0a");
          else {
            // What differs between a black and a white ground is how much shows through.
            const white = shot("#ffffff").data;
            for (let i = 0; i < white.length; i += 4) {
              const alpha = 1 - Math.max(0, white[i + 1] - black.data[i + 1]) / 255;
              for (let c = 0; c < 3; c++) black.data[i + c] = alpha > 0.01 ? Math.min(255, black.data[i + c] / alpha) : 0;
              black.data[i + 3] = alpha * 255;
            }
            paper.putImageData(black, 0, 0);
          }
          scene.background = null;
          camera.fov = FOV;
          renderer.toneMappingExposure = 1.1;
          wall.mesh.visible = true;
          resize();
          return copy;
        },
      });

    return () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      ro.disconnect();
      offKey();
      wall.dispose();
      sea.dispose();
      window.removeEventListener("scroll", onScroll);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      device?.dispose();
      texture.dispose();
      environment.dispose();
      renderer.dispose();
      el.remove();
    };
    // The loop follows board, screen and part through `live`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKey = (e: KeyboardEvent) => {
    const key = KEYS[e.key];
    if (!key || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    lcdConsole.press(key);
  };

  return (
    <div
      className={`stage ${ready ? "ready" : ""} ${seen ? "seen" : ""} ${open ? "open" : ""}`}
      ref={stageRef}
      tabIndex={0}
      onKeyDown={onKey}
      role="application"
      aria-label={`${board.name} with a working demo screen. Arrow keys, Enter and Backspace are its buttons.`}
    >
      <img
        ref={posterRef}
        className="poster"
        src={`${import.meta.env.BASE_URL}posters/${board.id}.webp`}
        style={{ scale: POSTER_MARGIN }}
        alt=""
        hidden={board.custom}
      />
      <svg aria-hidden="true">
        <polyline ref={lineRef} />
        <circle ref={dotRef} r="3.5" />
      </svg>
    </div>
  );
}
