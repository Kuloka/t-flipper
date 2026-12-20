import { useEffect, useRef, useState } from "react";
import { PACKS, type Pack } from "../themes";

const W = 128;
const H = 64;

/** The animations of a pack, as they look on the device. Give it the pack as key too. */
export default function ThemePreview({ pack }: { pack: Pack }) {
  const { sheet: sheetUrl, scenes } = PACKS[pack];
  const ref = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState(0);

  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    const sheet = new Image();
    const { frames, rate } = scenes[scene];
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let n = 0;
    const draw = () => ctx.drawImage(sheet, (n % frames) * W, scene * H, W, H, 0, 0, W, H);
    sheet.onload = draw;
    sheet.src = sheetUrl;
    const timer = setInterval(() => {
      n++;
      if (still || !sheet.complete) return;
      draw();
      if (n >= Math.max(frames * 2, rate * 6)) setScene((scene + 1) % scenes.length);
    }, 1000 / rate);
    return () => clearInterval(timer);
  }, [scene, scenes, sheetUrl]);

  return (
    <div className="theme">
      <div className="lcd">
        <canvas ref={ref} width={W} height={H} role="img" aria-label={`Desktop animation: ${scenes[scene].name}`} />
      </div>
      <div className="scenes" role="group" aria-label="Animations of the theme">
        {scenes.map((s, i) => (
          <button key={s.name} aria-pressed={i === scene} onClick={() => setScene(i)}>
            {s.name}
          </button>
        ))}
      </div>
    </div>
  );
}
