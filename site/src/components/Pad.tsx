import { useState } from "react";
import { lcdConsole } from "../flipper/console";
import { device } from "../services/device";
import type { Key } from "../flipper/demo";
import { serialSupported } from "../services/flasher";
import { useDevice } from "./useDevice";

const BUTTONS: [Key, string, string][] = [
  ["left", "←", "Left"],
  ["up", "↑", "Up"],
  ["down", "↓", "Down"],
  ["right", "→", "Right"],
  ["ok", "OK", "OK"],
  ["back", "Back", "Back"],
];

/** Buttons under the device, and the switch between the demo and a real one. */
export default function Pad({ busy }: { busy: boolean }) {
  const { state, connect } = useDevice();
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    setError(null);
    if (state === "on") return void device.disconnect();
    try {
      await connect();
    } catch (e) {
      // NotFoundError: the list of ports was closed
      if ((e as Error).name !== "NotFoundError") setError((e as Error).message);
    }
  };

  return (
    <div className="pad">
      <div role="group" aria-label="Buttons of the device on the screen">
        {BUTTONS.map(([key, sign, name]) => (
          <button key={key} aria-label={name} onClick={() => lcdConsole.press(key)}>
            {sign}
          </button>
        ))}
      </div>
      {serialSupported() && (
        <button className="link" onClick={toggle} disabled={busy || state === "starting"}>
          {state === "on" ? "Back to the demo" : "Show my device here"}
        </button>
      )}
      {error && <p className="bad" role="status">{error}</p>}
    </div>
  );
}
