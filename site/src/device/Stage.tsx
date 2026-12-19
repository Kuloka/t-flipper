import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import type { Board, Pose } from "../devices";
import { drawProgress, drawSplash, SCREEN_H, SCREEN_W, SPLASH_MS } from "../splash/render";
import { studio, type Device } from "./rig";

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
const REPLAY_AFTER_MS = 5000;

interface Props {
  board: Board;
  screen: ScreenState;
  /** The install panel: the device keeps clear of it. */
  panel: RefObject<HTMLElement | null>;
}

/** The device behind the install panel. Picking a part takes it apart. */
export default function Stage({ board, screen, panel }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<SVGPolylineElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const captionRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const part = active === null ? null : board.parts[active];

  // The render loop reads these without being restarted.
  const live = useRef({ screen, board, part });
  live.current = { screen, board, part };

  useEffect(() => setActive(null), [board]);
  useEffect(() => {
    if (screen.mode !== "splash") setActive(null); // progress is shown on the display
  }, [screen.mode]);

  useEffect(() => {
    const stage = stageRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch {
      return; // no WebGL: the installer still works
    }
    const el = renderer.domElement;
    const small = window.matchMedia("(max-width: 900px)").matches;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    stage.prepend(el);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0a0a0a");
    const environment = studio(renderer);
    scene.environment = environment;
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(-60, 90, 120);
    scene.add(key);
    const camera = new THREE.PerspectiveCamera(FOV, 1, 20, 2000);

    const canvas = document.createElement("canvas");
    canvas.width = SCREEN_W;
    canvas.height = SCREEN_H;
    const ctx = canvas.getContext("2d")!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;

    const pivot = new THREE.Group();
    const holder = new THREE.Group();
    pivot.add(holder);
    scene.add(pivot);

    let disposed = false;
    let device: Device | null = null;
    let shown: Board | null = null;
    let born = 0;
    let pose: Pose = { ...board.pose };
    let gone: number[] = [];
    const look = new THREE.Vector3();
    const target = new THREE.Vector3();
    const point = new THREE.Vector3();

    const load = (next: Board) => {
      shown = next;
      setReady(false);
      next.load(texture, small).then(
        (d) => {
          if (disposed || shown !== next) return d.dispose();
          if (device) {
            holder.remove(device.root);
            device.dispose();
          }
          device = d;
          holder.add(d.root);
          pose = { ...next.pose };
          gone = Array(d.layerCount).fill(0);
          look.set(0, 0, 0);
          born = 0;
          setReady(true);
        },
        (e) => console.error("Cannot load the device model", e),
      );
    };

    // Where the device goes: the part of the stage not covered by text.
    const size = { w: 1, h: 1, x: 0, y: 0, freeW: 1, freeH: 1 };
    const resize = () => {
      const s = stage.getBoundingClientRect();
      const p = panel.current?.getBoundingClientRect();
      const bottom = captionRef.current!.getBoundingClientRect().top - s.top;
      const left = p && p.left - s.left < s.width / 3 && p.top < s.bottom && p.width < s.width / 2 ? p.right - s.left : 0;
      const top = 56;
      size.w = s.width || 1;
      size.h = s.height || 1;
      size.freeW = size.w - left;
      size.freeH = Math.max(80, bottom - top);
      size.x = (left + size.w) / 2 - size.w / 2;
      size.y = (top + bottom) / 2 - size.h / 2;
      renderer.setSize(size.w, size.h, false);
      camera.aspect = size.w / size.h;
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
    const onDown = (e: PointerEvent) => {
      dragging = true;
      el.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && !still) {
        tiltX = e.clientX / window.innerWidth - 0.5;
        tiltY = e.clientY / window.innerHeight - 0.5;
      }
      if (!dragging) return;
      velocity = e.movementX * 0.006;
      dragYaw += velocity;
      dragPitch = clamp(dragPitch + e.movementY * 0.004, -0.7, 0.7);
    };
    const onUp = () => (dragging = false);
    el.addEventListener("pointerdown", onDown);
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

    const render = (now: number) => {
      const dt = Math.min(0.25, (now - previous) / 1000);
      previous = now;
      const { screen: s, board: wanted, part: open } = live.current;
      if (shown !== wanted) load(wanted);
      // Slow graphics card: draw fewer pixels. Long gaps are a page in the background.
      if (device && dt > 0.001 && dt < 0.2) {
        pace = mix(pace, dt, 0.04);
        if (++frames > 60 && pace > 0.026 && renderer.getPixelRatio() > 0.75) {
          renderer.setPixelRatio(Math.max(0.75, renderer.getPixelRatio() * 0.8));
          frames = 0;
          pace = 0.016;
        }
      }
      if (!device || stage.getBoundingClientRect().bottom < 0) return;
      if (!born) {
        born = now;
        splashStart = -1;
      }

      if (now - lastDraw >= 33) {
        lastDraw = now;
        if (s.mode === "splash") {
          if (splashStart < 0 || now - splashStart > SPLASH_MS + REPLAY_AFTER_MS) splashStart = now;
          splashAge = still ? SPLASH_MS : now - splashStart;
          drawSplash(ctx, splashAge, s.version);
        } else {
          splashStart = -1; // replay the boot animation once the install is over
          drawProgress(ctx, still ? 0 : now, s.value, s.label, s.fraction, s.mode === "failed");
        }
        texture.needsUpdate = true;
      }

      // Glide to the pose of the chosen part.
      const goal = shown === wanted ? (open?.pose ?? wanted.pose) : pose;
      const step = still ? 1 : 1 - Math.exp(-dt * 4.2);
      for (const k of ["pitch", "width", "height", "explode"] as const) pose[k] = mix(pose[k], goal[k], step);
      pose.yaw = mix(pose.yaw, nearest(pose.yaw, goal.yaw), step);
      gone = gone.map((v, i) => mix(v, i < goal.keep[0] || i > goal.keep[1] ? 1 : 0, step));
      device.explode(pose.explode, (layer) => gone[layer]);
      device.turnWheel?.((still ? 0 : now * 0.00012) + pose.explode * 2.4);
      if (goal.look) device.anchor(goal.look, target);
      else target.set(0, 0, 0);
      look.lerp(target, step);
      holder.position.copy(look).multiplyScalar(-1);

      const enter = still ? 1 : 1 - (1 - clamp((now - born) / 1300)) ** 4;
      if (!dragging) {
        velocity *= Math.exp(-dt * 4);
        dragYaw = (dragYaw + velocity) * Math.exp(-dt * 0.9);
        dragPitch *= Math.exp(-dt * 1.4);
      }
      tilt.x = mix(tilt.x, tiltX, Math.min(1, dt * 4));
      tilt.y = mix(tilt.y, tiltY, Math.min(1, dt * 4));
      const sway = still || open ? 0 : Math.sin(now * 0.00045) * 0.1;
      const yaw = pose.yaw + dragYaw + tilt.x * 0.16 + sway + (1 - enter) * 0.9;
      pivot.rotation.set(pose.pitch + dragPitch + tilt.y * 0.1, yaw, 0, "XYZ");

      // LEDs: a light runs round during the boot animation, then they breathe.
      const breathe = 0.5 + (still ? 0 : 0.14 * Math.sin(now * 0.0016));
      const run = splashAge / 950;
      device.leds?.(
        (n) => {
          if (s.mode === "failed") return 0.9;
          if (s.mode === "progress") return clamp(s.fraction * 8 - n, 0.06, 1);
          if (run >= 1.4) return breathe;
          const behind = run * 8 - n;
          return behind < 0 ? 0.04 : mix(1, breathe, clamp(behind / 3));
        },
        s.mode === "failed",
        clamp(Math.cos(yaw) * 2.5),
      );

      const perMm = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
      const zoom = mix(1.25, 1, enter);
      const { w, h, freeW, freeH } = size;
      const distance = Math.max((pose.height * h) / freeH, (pose.width * h) / freeW) / perMm;
      camera.position.set(0, 0, distance * zoom);
      camera.setViewOffset(w, h, -size.x, -size.y, w, h);
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);

      // Line from the caption to the part.
      const line = lineRef.current;
      if (line && open && shown === wanted) {
        device.anchor(open.anchor, point).applyMatrix4(device.root.matrixWorld).project(camera);
        const px = ((point.x + 1) / 2) * w;
        const py = ((1 - point.y) / 2) * h;
        const from = captionRef.current!.getBoundingClientRect();
        const box = stage.getBoundingClientRect();
        const x = from.left - box.left;
        const y = from.top - box.top;
        const bend = clamp(px - (y - py) * 0.4, x, w);
        line.setAttribute("points", `${x},${y} ${bend},${y} ${px},${py}`);
        dotRef.current?.setAttribute("cx", String(px));
        dotRef.current?.setAttribute("cy", String(py));
      }
    };
    renderer.setAnimationLoop(render);

    return () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      ro.disconnect();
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

  return (
    <div className={`stage ${ready ? "ready" : ""} ${part ? "open" : ""}`} ref={stageRef}>
      <svg aria-hidden="true">
        <polyline ref={lineRef} />
        <circle ref={dotRef} r="3.5" />
      </svg>
      <div className="parts">
        <div className="caption" ref={captionRef} aria-live="polite">
          {part ? (
            <>
              <p>
                <strong>{part.title}</strong> <span>{part.chip}</span>
              </p>
              <p className="dim">{part.text}</p>
            </>
          ) : (
            <p className="dim">Pick a part to look inside, drag to turn.</p>
          )}
        </div>
        <div className="chips" role="group" aria-label={`Parts of the ${board.name}`}>
          {board.parts.map((p, i) => (
            <button key={p.title} aria-pressed={i === active} onClick={() => setActive(i === active ? null : i)}>
              {p.title}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
