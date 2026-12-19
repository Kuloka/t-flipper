import { useEffect, useRef } from "react";
import { drawPcDeck } from "../flipper/demo";
import { H, Lcd, W } from "../flipper/lcd";

/** The screen of the PC Deck app with made-up numbers. */
export default function PcDeck() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    const lcd = new Lcd();
    const image = ctx.createImageData(W, H);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = () => {
      lcd.clear();
      drawPcDeck(lcd, still ? 0 : performance.now());
      lcd.px.forEach((dark, i) => image.data.set(dark ? [0, 0, 0, 255] : [255, 255, 255, 255], i * 4));
      ctx.putImageData(image, 0, 0);
    };
    draw();
    const timer = still ? 0 : setInterval(draw, 80);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="lcd">
      <canvas ref={ref} width={W} height={H} role="img" aria-label="PC Deck: the track that plays, load of the processor, graphics card and memory" />
    </div>
  );
}
