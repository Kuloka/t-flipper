import { useState } from "react";
import { device } from "../services/device";

/** `wait` is neither good nor bad: still to come, or not there. */
type Result = "ok" | "bad" | "wait";
interface Row {
  name: string;
  result: Result;
  text: string;
}

const PROBE = "/ext/.t-flipper-check";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Looks again and again until it is true. */
const until = async (done: () => boolean, ms: number) => {
  for (const end = performance.now() + ms; performance.now() < end; await wait(100)) if (done()) return true;
  return done();
};

/** Asks the device itself whether it works: after an install, or at any time. */
export default function Check({ board, name, version, inFlash, busy, onWork }: {
  board: string;
  name: string;
  /** The version just installed; without one any will do. */
  version?: string;
  inFlash: boolean;
  busy: boolean;
  onWork: (busy: boolean) => void;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);

  const run = async () => {
    setRows([]);
    setError("");
    setRunning(true);
    onWork(true);
    const row = (name: string, result: Result, text: string) => setRows((all) => [...all.filter((r) => r.name !== name), { name, result, text }]);
    const attempt = async (name: string, test: () => Promise<[boolean | Result, string]>) => {
      try {
        const [ok, text] = await test();
        row(name, typeof ok === "string" ? ok : ok ? "ok" : "bad", text);
      } catch (e) {
        row(name, "bad", (e as Error).message);
      }
    };
    try {
      await device.connect();
      const info = await device.info();
      const runs = info.firmware_esp32_version ?? "";
      const on = info.firmware_esp32_board ?? "";
      const ours = on === "t-embed" ? "t-embed-cc1101" : on; // the firmware's own short name
      row(
        "Firmware",
        runs && (!version || runs === version) ? "ok" : "bad",
        !runs ? "This is not T-FLIPPER" : version && runs !== version ? `${runs} runs, ${version} was installed` : runs,
      );
      if (on) row("Board", ours === board ? "ok" : "bad", ours === board ? name : `The firmware is for ${on}`);
      await attempt("Screen", async () => [await until(() => device.px !== null, 3000), device.px ? "Its picture is on the model above" : "No picture came"]);
      await attempt(inFlash ? "Files" : "SD card", async () => {
        if (!(await device.list("/ext"))) return [false, "The device cannot read it"];
        await device.write(PROBE, new TextEncoder().encode("ok"));
        const there = (await device.list("/ext"))?.some((f) => PROBE.endsWith(f.name));
        await device.remove(PROBE);
        if (!there) return [false, "A file could not be saved"];
        const themes = await device.list("/ext/asset_packs");
        const bytes = await device.freeSpace();
        const free = bytes > 1e9 ? `${(bytes / 1e9).toFixed(1)} GB free` : `${(bytes / 1e6).toFixed(1)} MB free`;
        return [Boolean(themes), themes ? `Reads and writes, ${free}` : `Works, but the files of sdcard.zip are missing`];
      });
      await attempt("Battery", async () => {
        const power = await device.info(true);
        const volts = Number(power.battery_voltage) / 1000;
        const state = power.charge_state === "charging" ? ", charging" : "";
        return [volts > 3 ? "ok" : "wait", volts > 3 ? `${power.charge_level}%, ${volts.toFixed(2)} V${state}` : "No battery found, it runs from USB"];
      });
      row("Buttons", "wait", "Press any button on the device");
      const before = device.px;
      const pressed = await until(() => device.state !== "on" || Boolean(before && device.px && before.some((p, i) => p !== device.px![i])), 20000);
      row("Buttons", pressed && device.state === "on" ? "ok" : "bad", pressed && device.state === "on" ? "The screen answered" : "Nothing changed on the screen in 20 seconds");
    } catch (e) {
      if ((e as Error).name !== "NotFoundError") setError((e as Error).message);
    } finally {
      setRunning(false);
      onWork(false);
    }
  };

  return (
    <div className="check-device">
      <button className={version && !rows.length ? "button" : "link"} onClick={run} disabled={busy || running}>
        {running ? "Checking" : rows.length ? "Check again" : "Check that everything works"}
      </button>
      {!running && !rows.length && version && <p className="dim">Wait until the device has started, then pick Flipper in the list.</p>}
      {error && <p className="bad" role="status">{error}</p>}
      {rows.length > 0 && (
        <ul aria-live="polite">
          {rows.map((r) => (
            <li key={r.name} className={r.result}>
              <span>{r.name}</span>
              <span>{r.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
