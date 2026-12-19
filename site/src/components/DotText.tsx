import { dots } from "../splash/render";

/** Text in the dot-matrix font of the boot screen. */
export default function DotText({ text, className }: { text: string; className?: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${text.length * 6 - 1.2} 6.8`} role="img" aria-label={text} fill="currentColor">
      {dots(text).map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width="0.8" height="0.8" />
      ))}
    </svg>
  );
}
