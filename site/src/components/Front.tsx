import { useEffect, useRef, type ReactNode } from "react";
import { FRONTS } from "../device/fronts";
import { lcdConsole } from "../flipper/console";
import { COLORS, world } from "../flipper/demo";
import { present } from "../flipper/lcd";

/** The picture of the demo, or of the real device, drawn only while it can be seen. */
export function LiveScreen({ width, height }: { width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let request = 0;
    let last = 0;
    const draw = (now: number) => {
      request = requestAnimationFrame(draw);
      if (now - last < 50) return;
      last = now;
      present(ctx, lcdConsole.frame(now, still), COLORS[world.color][1]);
    };
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      if (entry.isIntersecting) request = requestAnimationFrame(draw);
    });
    watch.observe(ref.current!);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(request);
    };
  }, []);
  return <canvas ref={ref} width={width} height={height} aria-hidden="true" />;
}

/** The device from the front with something on its display. `active` is the group of keys to light up. */
export default function Front({ board, name, active, children }: { board: string; name: string; active?: string; children: ReactNode }) {
  const { half, screen, keys } = FRONTS[board];
  const [w, h] = [half[0] * 2, half[1] * 2];
  const percent = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div className="front" style={{ aspectRatio: `${w} / ${h}` }}>
      <img src={`${import.meta.env.BASE_URL}fronts/${board}.webp`} alt={`Front of the ${name}`} loading="lazy" />
      <div
        className="display"
        style={{
          left: percent(screen[0] - screen[2] / 2 + half[0], w),
          top: percent(screen[1] - screen[3] / 2 + half[1], h),
          width: percent(screen[2], w),
          height: percent(screen[3], h),
        }}
      >
        {children}
      </div>
      {active !== undefined && (
        <svg viewBox={`${-half[0]} ${-half[1]} ${w} ${h}`} aria-hidden="true">
          {keys.map(([part, [x, y, a, b]], i) => {
            const className = active === part || active === "Both" ? "on" : "";
            return b === undefined ? (
              <circle key={i} className={className} cx={x} cy={y} r={a} />
            ) : (
              <rect key={i} className={className} x={x - a / 2} y={y - b / 2} width={a} height={b} rx={Math.min(a, b, 2.4) / 2} />
            );
          })}
        </svg>
      )}
    </div>
  );
}
