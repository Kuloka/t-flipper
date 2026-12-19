import { useEffect, useMemo, useState } from "react";
import items from "../assets/store.json";
import { serialSupported } from "../services/flasher";
import { device } from "../services/device";
import { RemoteZip } from "../services/zip";
import { useDevice } from "./useDevice";

type Item = (typeof items)[number];
const GROUPS = [...new Set(items.map((i) => i.group))];
const size = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
const folder = (path: string) => path.replace(/\/?[^/]+\/?$/, "");
const XTENSA = 94;
const ARM = 40;

/** The icon of an app: ten rows of two bytes, the lowest bit on the left. */
function Icon({ bits }: { bits: string }) {
  let d = "";
  for (let y = 0; y < 10; y++) {
    const row = parseInt(bits.slice(y * 4, y * 4 + 2) || "0", 16) | (parseInt(bits.slice(y * 4 + 2, y * 4 + 4) || "0", 16) << 8);
    for (let x = 0; x < 10; x++) if ((row >> x) & 1) d += `M${x} ${y}h1v1h-1z`;
  }
  return (
    <svg viewBox="0 0 10 10" aria-hidden="true" shapeRendering="crispEdges">
      <path d={d || "M2 1h5l1 1v7h-6z"} />
    </svg>
  );
}

/** Apps and themes, put on the card through the cable. */
export default function Store({ zipUrl, busy, onWork }: { zipUrl: string; busy: boolean; onWork: (working: boolean) => void }) {
  const { state, connect } = useDevice();
  const zip = useMemo(() => new RemoteZip(zipUrl), [zipUrl]);
  const [group, setGroup] = useState(GROUPS[0]);
  /** Path and size of what the card has; null = not read yet. */
  const [present, setPresent] = useState<Map<string, number> | null>(null);
  const [free, setFree] = useState(0);
  const [work, setWork] = useState<{ path: string; fraction: number } | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const on = state === "on";

  const refresh = async () => {
    const found = new Map<string, number>();
    for (const dir of new Set(items.map((i) => folder(i.path)))) {
      for (const f of (await device.list(`/ext/${dir}`)) ?? []) found.set(`${dir}/${f.name}${f.dir ? "/" : ""}`, f.size);
    }
    setPresent(found);
    setFree(await device.freeSpace());
  };

  useEffect(() => {
    if (!on) return setPresent(null);
    refresh().catch((e) => setMessage({ text: e.message, bad: true }));
  }, [on]);

  const run = async (path: string, task: () => Promise<string>) => {
    setMessage(null);
    try {
      if (!on) await connect();
      setWork({ path, fraction: 0 });
      onWork(true);
      setMessage({ text: await task() });
      await refresh();
    } catch (e) {
      // NotFoundError: the list of ports was closed
      if ((e as Error).name !== "NotFoundError") setMessage({ text: (e as Error).message, bad: true });
    } finally {
      setWork(null);
      onWork(false);
    }
  };
  const progress = (path: string) => (fraction: number) => setWork({ path, fraction });

  const install = (item: Item) =>
    run(item.path, async () => {
      const files = await zip.read([...item.extra, item.path]);
      // The app itself goes last: what is listed as installed has all it needs.
      files.sort((a, b) => Number(a.path === item.path) - Number(b.path === item.path));
      await device.writeAll(files.map((f) => ({ path: `/ext/${f.path}`, data: f.data })), progress(item.path));
      return item.group === "Themes"
        ? `${item.name} is on the device. Turn it on in Momentum > Interface > Graphics > Asset Pack.`
        : `${item.name} is installed. It is in Apps > ${item.path.split("/").length > 2 ? item.path.split("/")[1] : "the first page"}.`;
    });
  const remove = (item: Item) =>
    run(item.path, async () => {
      await device.remove(`/ext/${item.path.replace(/\/$/, "")}`);
      return `${item.name} is removed. Its saved files stay.`;
    });

  const installFile = (file: File) =>
    run("file", async () => {
      const data = new Uint8Array(await file.arrayBuffer());
      const machine = data[18] | (data[19] << 8);
      if (data.length < 52 || String.fromCharCode(...data.subarray(1, 4)) !== "ELF") throw new Error(`${file.name} is not an app.`);
      if (machine === ARM) throw new Error(`${file.name} is made for the original Flipper Zero. It needs a build for the ESP32-S3.`);
      if (machine !== XTENSA) throw new Error(`${file.name} is made for another chip.`);
      const name = file.name.replace(/[^A-Za-z0-9._-]+/g, "_");
      await device.writeAll([{ path: `/ext/apps/Misc/${name}`, data }], progress("file"));
      return `${name} is installed. It is in Apps > Misc.`;
    });

  if (!serialSupported()) return <p className="bad">This browser cannot talk to USB devices. Open the page in Chrome or Edge on a computer.</p>;

  const blocked = busy || Boolean(work) || state === "starting";
  return (
    <>
      <div className="groups-row" role="group" aria-label="Kind">
        {GROUPS.map((g) => (
          <button key={g} aria-pressed={g === group} onClick={() => setGroup(g)}>
            {g}
          </button>
        ))}
      </div>
      <ul className="store" tabIndex={0} aria-label={group}>
        {items
          .filter((i) => i.group === group)
          .map((item) => {
            const has = present?.has(item.path);
            const old = has && item.file > 0 && present!.get(item.path) !== item.file;
            const now = work?.path === item.path;
            return (
              <li key={item.path}>
                <Icon bits={item.icon} />
                <div>
                  <h2>{item.name}</h2>
                  <p>
                    {item.text}, {size(item.size)}
                  </p>
                </div>
                {now ? (
                  <span role="status">{Math.floor(work.fraction * 100)}%</span>
                ) : (
                  <span>
                    {(!has || old) && (
                      <button className="link" disabled={blocked} aria-label={`${old ? "Update" : "Install"} ${item.name}`} onClick={() => install(item)}>
                        {old ? "Update" : "Install"}
                      </button>
                    )}
                    {has && (
                      <button className="link quiet" disabled={blocked} aria-label={`Remove ${item.name}`} onClick={() => remove(item)}>
                        Remove
                      </button>
                    )}
                  </span>
                )}
              </li>
            );
          })}
      </ul>
      {work && (
        <div className="bar">
          <div style={{ transform: `scaleX(${work.fraction})` }} />
        </div>
      )}
      <p className={message?.bad ? "note bad" : "note dim"} role="status">
        {work
          ? "Copying to the device. Keep the cable plugged in."
          : message
            ? message.text
            : on
              ? present
                ? `Connected, ${size(free)} free.`
                : "Reading what is on the device."
              : "Apps go straight to the SD card through the USB cable. The device must run T-FLIPPER."}
      </p>
      <div className="row">
        {!on && (
          <button className="button primary" disabled={blocked} onClick={() => connect().catch((e) => e.name !== "NotFoundError" && setMessage({ text: e.message, bad: true }))}>
            {state === "starting" ? "Connecting" : "Connect the device"}
          </button>
        )}
        <label className={`button ${blocked ? "off" : ""}`}>
          Install a .fap file
          <input
            type="file"
            accept=".fap"
            className="sr-only"
            disabled={blocked}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) installFile(file);
            }}
          />
        </label>
      </div>
    </>
  );
}
