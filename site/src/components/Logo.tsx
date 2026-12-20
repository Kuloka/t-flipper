import { FUR, HAT, HAT_FUR, HAT_RED } from "../splash/hat";
import { useXmas } from "../xmas";

/**
 * T-FLIPPER mark: a dolphin leaps over the stem and the two make a T.
 * The same drawing is in public/logo.svg; keep the two in step.
 */
export default function Logo({ className }: { className?: string }) {
  const hat = useXmas();
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true" fill="currentColor">
      <path d="M4 12C7 12 10 13 12 15C18 11 24 9 29 9C30 5 33 2 38 1C37 4 37 7 39 10C46 12 51 15 54 19C57 20 60 21 62 23C62 25 60 26 57 26C52 27 46 27 41 26C33 24 24 22 16 22C15 25 13 28 9 30C9 27 9 24 8 21C5 19 3 16 4 12Z" />
      <path d="M26 29C30 29 34 30 38 31V62H26Z" />
      {hat && <path d={HAT} fill={HAT_RED} />}
      {hat && <path d={FUR} fill={HAT_FUR} />}
    </svg>
  );
}
