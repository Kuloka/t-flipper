const SPAN = 220;
const SAG = 30;
const COLORS = ["#e6281e", "#ff8200", "#35b558", "#f2c230", "#3d8bef"];
const LAMPS = 5;

/** A string of lamps across the window. */
export default function Lights() {
  return (
    <svg className="lights" aria-hidden="true">
      <defs>
        <pattern id="lamps" width={SPAN} height="64" patternUnits="userSpaceOnUse">
          <path d={`M0 2Q${SPAN / 2} ${2 + SAG * 2} ${SPAN} 2`} fill="none" stroke="#4a4a4a" strokeWidth="1.5" />
          {COLORS.map((color, i) => {
            const t = (i + 0.5) / LAMPS;
            const x = t * SPAN;
            const y = 2 + SAG * 4 * t * (1 - t);
            const lean = (0.5 - t) * -36;
            return (
              <g key={color} transform={`translate(${x} ${y}) rotate(${lean})`} className={`lamp l${i % 3}`}>
                <circle cy="11" r="13" fill={color} opacity="0.16" />
                <rect x="-2.5" y="-1" width="5" height="5" fill="#4a4a4a" />
                <path d="M-3 4C-6.5 9 -5 17 0 19C5 17 6.5 9 3 4Z" fill={color} />
              </g>
            );
          })}
        </pattern>
      </defs>
      <rect width="100%" height="64" fill="url(#lamps)" />
    </svg>
  );
}
