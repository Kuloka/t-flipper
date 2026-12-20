import { useEffect, useRef } from "react";
import { lcdConsole } from "../flipper/console";
import { COLORS, world } from "../flipper/demo";
import { present } from "../flipper/lcd";
import { landscape, PANELS } from "../services/boardConfig";

/** Every supported panel at its real proportions, all showing the same thing. */
export default function Screens({ chosen, onChoose }: { chosen: number | null; onChoose: (panel: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvases = [...ref.current!.querySelectorAll("canvas")].map((c) => c.getContext("2d")!);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let visible = false;
    let request = 0;
    let last = 0;
    const draw = (now: number) => {
      request = visible ? requestAnimationFrame(draw) : 0;
      if (now - last < 50) return;
      last = now;
      const px = lcdConsole.frame(now, still);
      for (const ctx of canvases) present(ctx, px, COLORS[world.color][1]);
    };
    const watch = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !request) request = requestAnimationFrame(draw);
    });
    watch.observe(ref.current!);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(request);
    };
  }, []);

  return (
    <div className="screens" ref={ref}>
      {PANELS.map((panel, i) => {
        const { width, height } = landscape(panel);
        const [chip, size] = panel.name.split(", ");
        return (
          <button key={panel.name} aria-pressed={i === chosen} onClick={() => onChoose(i)} style={{ flexGrow: panel.mm, flexBasis: `calc(${panel.mm} * min(5.4px, 0.9vw))` }}>
            <canvas width={width} height={height} aria-hidden="true" />
            <span>
              {size.split(" x ").reverse().join(" x ")} <i>{chip}</i>
            </span>
          </button>
        );
      })}
    </div>
  );
}
