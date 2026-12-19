import { BUTTONS, checkConfig, PANELS, PINS, type BoardConfig } from "../services/boardConfig";

/** Screen and pins of a home-made board. */
export default function Wiring({ config, onChange }: { config: BoardConfig; onChange: (c: BoardConfig) => void }) {
  const problem = checkConfig(config);
  const number = (text: string) => (text.trim() === "" ? -1 : Number(text));
  const pin = (name: string, value: number, set: (v: number) => void) => (
    <label key={name}>
      <span>{name}</span>
      <input inputMode="numeric" value={value < 0 ? "" : value} placeholder="none" onChange={(e) => set(number(e.target.value.replace(/\D/g, "").slice(0, 2)))} />
    </label>
  );
  const toggles: [keyof BoardConfig & ("flip" | "invert" | "bgr" | "backlightLow"), string][] = [
    ["flip", "Upside down"],
    ["invert", "Invert colours"],
    ["bgr", "Swap red and blue"],
    ["backlightLow", "Backlight is on when its pin is low"],
  ];
  return (
    <div className="wiring">
      <label className="panel-type">
        <span>Screen</span>
        <select
          value={config.panel}
          onChange={(e) => {
            const panel = Number(e.target.value);
            onChange({ ...config, panel, invert: PANELS[panel].invert, bgr: PANELS[panel].bgr });
          }}
        >
          {PANELS.map((p, i) => (
            <option key={p.name} value={i}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>GPIO of the screen</legend>
        <div className="pins">
          {PINS.map((p) => pin(p.toUpperCase(), config.pins[p], (v) => onChange({ ...config, pins: { ...config.pins, [p]: v } })))}
        </div>
      </fieldset>
      <fieldset>
        <legend>GPIO of the buttons, to ground</legend>
        <div className="pins">
          {BUTTONS.map((b) =>
            pin(b[0].toUpperCase() + b.slice(1), config.buttons[b], (v) => onChange({ ...config, buttons: { ...config.buttons, [b]: v } })),
          )}
        </div>
      </fieldset>
      <details>
        <summary>The picture is wrong</summary>
        {toggles.map(([key, text]) => (
          <label className="check" key={key}>
            <input type="checkbox" checked={config[key]} onChange={(e) => onChange({ ...config, [key]: e.target.checked })} />
            <span>{text}</span>
          </label>
        ))}
      </details>
      <p className={problem ? "bad" : "dim"} role="status">
        {problem ?? "Needs an ESP32-S3 with 16 MB flash and 8 MB octal PSRAM (N16R8)."}
      </p>
    </div>
  );
}
