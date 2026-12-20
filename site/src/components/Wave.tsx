import { dots } from "../splash/render";

/** The name across the whole page, with a wave running through its dots. */
export default function Wave({ text }: { text: string }) {
  const columns = new Map<number, number[]>();
  for (const { x, y } of dots(text)) columns.set(x, [...(columns.get(x) ?? []), y]);
  return (
    <svg className="wave" viewBox={`0 -0.8 ${text.length * 6 - 1} 8.6`} role="img" aria-label={text} fill="currentColor">
      {[...columns].map(([x, rows]) => (
        <g key={x} style={{ animationDelay: `${x * 0.07 - 10}s` }}>
          {rows.map((y) => (
            <circle key={y} cx={x + 0.5} cy={y + 0.5} r="0.42" />
          ))}
        </g>
      ))}
    </svg>
  );
}
