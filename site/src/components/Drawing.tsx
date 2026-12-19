import DotText from "./DotText";

/** Front views in mm, after the same CAD files as the 3D models. Amber marks what you press. */
export default function Drawing({ board, name }: { board: string; name: string }) {
  const title = `Front of the ${name}, with the controls marked`;
  if (board === "t-display-s3") {
    return (
      <svg className="drawing" viewBox="-35 -15 68 30" role="img" aria-label={title}>
        <rect x="-31.2" y="-12.75" width="62" height="25.5" rx="1.6" />
        <rect x="-33" y="-4.5" width="8" height="9" rx="1.6" />
        <rect x="-23.3" y="-12" width="49.8" height="24" rx="0.8" />
        <rect x="-18.3" y="-11.4" width="43" height="22.8" className="screen" />
        <svg x="-12.8" y="-3" width="32" height="6" className="print">
          <DotText text="T-FLIPPER" />
        </svg>
        <rect x="-29.6" y="-10.9" width="3.6" height="4.6" rx="0.6" className="key" />
        <rect x="-29.6" y="6.3" width="3.6" height="4.6" rx="0.6" className="key" />
      </svg>
    );
  }
  return (
    <svg className="drawing" viewBox="-52 -21 101 45" role="img" aria-label={title}>
      <rect x="-39.3" y="18" width="8.4" height="4.3" rx="1.2" className="key" />
      <rect x="21.8" y="18" width="8.4" height="4.3" rx="1.2" className="key" />
      <rect x="-50.5" y="-19.5" width="98" height="39" rx="19.5" className="body" />
      <rect x="-33.4" y="-11.8" width="43.6" height="23.6" rx="1" className="screen" />
      <svg x="-27.6" y="-3" width="32" height="6" className="print">
        <DotText text="T-FLIPPER" />
      </svg>
      {Array.from({ length: 8 }, (_, i) => (
        <circle key={i} cx={28 + 13.9 * Math.cos((i * Math.PI) / 4)} cy={13.9 * Math.sin((i * Math.PI) / 4)} r="0.5" />
      ))}
      <circle cx="28" cy="0" r="11.8" className="key" />
      <circle cx="28" cy="0" r="5.2" className="key" />
    </svg>
  );
}
