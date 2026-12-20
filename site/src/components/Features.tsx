import { useEffect, useRef } from "react";
import { lcdConsole } from "../flipper/console";
import { COLORS, world } from "../flipper/demo";
import { FEATURES, type Feature } from "../flipper/features";
import { H, Lcd, W } from "../flipper/lcd";

/** A wall of screens, each running its own app. A click starts it on the device at the top. */
export default function Features({ board, onStart }: { board: string; onStart: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tiles = [...ref.current!.querySelectorAll("button")].map((button, i) => {
      const ctx = button.querySelector("canvas")!.getContext("2d")!;
      return { button, ctx, image: ctx.createImageData(W, H), lcd: new Lcd(), screen: FEATURES[i].make(), play: FEATURES[i].play };
    });
    let request = 0;
    let last = 0;
    const draw = (now: number) => {
      request = still ? 0 : requestAnimationFrame(draw);
      if (now - last < 50) return;
      last = now;
      const hex = parseInt(COLORS[world.color][1].slice(1), 16);
      const light = [hex >> 16, (hex >> 8) & 255, hex & 255];
      for (const { button, ctx, image, lcd, screen, play } of tiles) {
        play?.(screen, now);
        lcd.clear();
        screen.draw(lcd, now);
        // The tile under the pointer is the other way round: lit dots on black.
        const [r, g, b] = button.matches(":hover, :focus-visible") ? light : [10, 10, 10];
        lcd.px.forEach((dark, i) => {
          image.data[i * 4] = r;
          image.data[i * 4 + 1] = g;
          image.data[i * 4 + 2] = b;
          image.data[i * 4 + 3] = dark ? 255 : 0;
        });
        ctx.putImageData(image, 0, 0);
      }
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

  const start = (feature: Feature) => {
    lcdConsole.open(feature.make());
    onStart();
  };

  return (
    <div className="features" ref={ref}>
      {FEATURES.map((feature) => (
        <button key={feature.name} onClick={() => start(feature)}>
          <canvas width={W} height={H} aria-hidden="true" />
          <h3>{feature.name}</h3>
          <p>{feature.text}</p>
          {feature.needs?.[board] && <p className="needs">{feature.needs[board]}</p>}
        </button>
      ))}
    </div>
  );
}
