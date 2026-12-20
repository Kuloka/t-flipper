// The Christmas look of the page: by itself from 1 December to 10 January, and
// whenever the snowflake in the header is pressed.
import { useSyncExternalStore } from "react";

const KEY = "xmas";
const now = new Date();
const season = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 10);
const listeners = new Set<() => void>();

let chosen: string | null = null;
try {
  chosen = localStorage.getItem(KEY);
} catch {
  /* storage is blocked: the season decides */
}

export const xmas = {
  on: chosen === "on" || (season && chosen !== "off"),
  set(on: boolean) {
    xmas.on = on;
    try {
      // The choice of the season is not kept, so the snow comes back next year and melts in January.
      if (on === season) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
      /* lasts until the page is closed */
    }
    listeners.forEach((f) => f());
  },
};

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const useXmas = () => useSyncExternalStore(subscribe, () => xmas.on);
